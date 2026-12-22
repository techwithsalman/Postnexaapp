import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { decryptToken } from '@/lib/crypto';
import { buildMetaGraphUrl } from '@/lib/meta-token-service';
import { getEnv } from '@/lib/env';
import {
  selectVerifiedFacebookWebhookAccount,
  verifyMetaWebhookSignature,
} from '@/lib/meta-webhook-security';

export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get('hub.mode');
  const token = req.nextUrl.searchParams.get('hub.verify_token');
  const challenge = req.nextUrl.searchParams.get('hub.challenge');

  const nodeEnv = getEnv('NODE_ENV') || process.env.NODE_ENV;
  const verifyToken =
    getEnv('META_WEBHOOK_VERIFY_TOKEN') ||
    (nodeEnv !== 'production' ? 'social_media_os_verify' : '');

  if (!verifyToken) {
    return new NextResponse('Webhook verify token not configured', { status: 500 });
  }

  if (mode === 'subscribe' && token === verifyToken) {
    return new NextResponse(challenge, { status: 200 });
  }

  return new NextResponse('Forbidden', { status: 403 });
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-hub-signature-256');
    const secret = getEnv('META_APP_SECRET') || getEnv('FACEBOOK_APP_SECRET');

    const sigCheck = verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: signature,
      appSecret: secret,
      nodeEnv: getEnv('NODE_ENV') || process.env.NODE_ENV,
      allowUnverifiedDev: getEnv('ALLOW_UNVERIFIED_DEV_WEBHOOKS') === 'true',
    });
    if (!sigCheck.valid) {
      return new NextResponse(sigCheck.error || 'Invalid signature', { status: sigCheck.status });
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch (e) {
      return new NextResponse('Invalid JSON', { status: 400 });
    }

    if (payload.object !== 'page') {
      return new NextResponse('OK', { status: 200 });
    }

    // Process entries
    for (const entry of payload.entry || []) {
      const pageId = entry.id; // Facebook Page ID
      for (const change of entry.changes || []) {
        if (change.field === 'feed' && change.value?.item === 'comment' && change.value?.verb === 'add') {
          await processCommentWebhook(pageId, change.value);
        }
      }
    }

    return new NextResponse('OK', { status: 200 });
  } catch (error: any) {
    console.error('[FB Webhook Error]', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

async function processCommentWebhook(pageId: string, value: any) {
  const { comment_id: commentId, from, message, post_id: postId } = value;
  
  console.log('[FB_AUTO_DM] WEBHOOK_RECEIVED=true');
  console.log(`[FB_AUTO_DM] PAGE_ID_PRESENT=${!!pageId}`);
  console.log(`[FB_AUTO_DM] POST_ID_PRESENT=${!!postId}`);
  console.log(`[FB_AUTO_DM] COMMENT_ID_PRESENT=${!!commentId}`);
  console.log(`[FB_AUTO_DM] COMMENT_TEXT_PRESENT=${!!message}`);

  if (!commentId || !from || !message || !postId) return;
  
  const commenterId = from.id;

  // Do not reply to self
  if (commenterId === pageId) return;

  // Find all CONNECTED Facebook accounts matching pageId and fail closed if ambiguous
  const candidates = await prisma.socialAccount.findMany({
    where: {
      platformAccountId: pageId,
      platform: 'FACEBOOK',
      status: 'CONNECTED',
      token: { is: { accessToken: { not: '' } } },
    },
    select: {
      id: true,
      workspaceId: true,
      platformAccountId: true,
      token: { select: { accessToken: true } },
    },
  });

  const resolution = selectVerifiedFacebookWebhookAccount(pageId, candidates);
  if (resolution.reason === 'AMBIGUOUS_MULTI_WORKSPACE') {
    console.warn('[FB_AUTO_DM] AMBIGUOUS_PAGE_MATCH_FAIL_CLOSED', {
      matchCount: resolution.matchCount,
    });
    return;
  }

  const account = resolution.account;
  if (!account || !account.token?.accessToken) return;

  // Find active rules strictly scoped to the resolved account's workspace
  const rules = await prisma.facebookAutoDmRule.findMany({
    where: {
      workspaceId: account.workspaceId,
      socialAccountId: account.id,
      OR: [{ postId: postId }, { postId: "ANY" }],
      enabled: true
    }
  });

  if (!rules.length) return;

  for (const rule of rules) {
    let isMatch = false;
    if (rule.matchType === 'ANY_COMMENT') {
      isMatch = true;
    } else if (rule.matchType === 'EXACT') {
      isMatch = message.trim().toLowerCase() === rule.keyword.trim().toLowerCase();
    } else { // CONTAINS
      isMatch = message.toLowerCase().includes(rule.keyword.toLowerCase());
    }

    if (isMatch) {
      // Create pending execution atomically; skip on P2002 duplicate constraint
      let execution;
      try {
        execution = await prisma.facebookAutoDmExecution.create({
          data: {
            ruleId: rule.id,
            workspaceId: account.workspaceId,
            socialAccountId: account.id,
            commentId,
            commenterId,
            commentText: message,
            status: 'PENDING'
          }
        });
      } catch (err: any) {
        if (err?.code === 'P2002') {
          return;
        }
        throw err;
      }

      // Send the DM
      try {
        const accessToken = decryptToken(account.token.accessToken);
        await sendFacebookPrivateReply(account.platformAccountId, commentId, rule, accessToken);
        
        await prisma.facebookAutoDmExecution.update({
          where: { id: execution.id },
          data: { status: 'SENT', sentAt: new Date() }
        });
      } catch (err: any) {
        console.error(`[FB Auto DM Error] ${err.message}`);
        await prisma.facebookAutoDmExecution.update({
          where: { id: execution.id },
          data: { status: 'FAILED', error: err.message || 'Unknown error' }
        });
      }

      // Stop processing rules for this comment once one matches
      break; 
    }
  }
}

async function sendFacebookPrivateReply(
  pageId: string,
  commentId: string,
  rule: any,
  accessToken: string
) {
  const url = buildMetaGraphUrl(`/${pageId}/messages`);

  const payload = {
    recipient: { comment_id: commentId },
    message: { text: rule.message },
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error?.message || `Failed with status ${response.status}`);
  }
}
