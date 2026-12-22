import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { decryptToken } from '@/lib/crypto';
import { getEnv } from '@/lib/env';
import { selectVerifiedWebhookAccount } from '@/lib/instagram-auto-dm-identity';
import { verifyMetaWebhookSignature } from '@/lib/meta-webhook-security';

export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get('hub.mode');
  const token = req.nextUrl.searchParams.get('hub.verify_token');
  const challenge = req.nextUrl.searchParams.get('hub.challenge');

  const nodeEnv = getEnv('NODE_ENV') || process.env.NODE_ENV;
  const verifyToken =
    getEnv('AUTO_DM_WEBHOOK_VERIFY_TOKEN') ||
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
    console.log('[IG_WEBHOOK] POST_RECEIVED');
    
    const signature = req.headers.get('x-hub-signature-256');
    const candidateSecrets = Array.from(
      new Set(
        [
          getEnv('AUTO_DM_INSTAGRAM_APP_SECRET'),
          getEnv('INSTAGRAM_APP_SECRET'),
          getEnv('META_APP_SECRET'),
        ].filter(Boolean)
      )
    );
    const nodeEnv = getEnv('NODE_ENV') || process.env.NODE_ENV;
    const allowUnverifiedDev = getEnv('ALLOW_UNVERIFIED_DEV_WEBHOOKS') === 'true';

    let sigCheck = verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: signature,
      appSecret: candidateSecrets[0],
      nodeEnv,
      allowUnverifiedDev,
    });

    if (!sigCheck.valid && candidateSecrets.length > 1) {
      for (const candidateSecret of candidateSecrets.slice(1)) {
        const nextCheck = verifyMetaWebhookSignature({
          rawBody,
          signatureHeader: signature,
          appSecret: candidateSecret,
          nodeEnv,
          allowUnverifiedDev,
        });
        if (nextCheck.valid) {
          sigCheck = nextCheck;
          break;
        }
      }
    }
    if (!sigCheck.valid) {
      return new NextResponse(sigCheck.error || 'Invalid signature', { status: sigCheck.status });
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch (e) {
      return new NextResponse('Invalid JSON', { status: 400 });
    }

    if (payload.object !== 'instagram') {
      return new NextResponse('OK', { status: 200 });
    }

    // Process entries
    for (const entry of payload.entry || []) {
      const igAccountId = entry.id; // Instagram Account ID
      console.log(`[IG_WEBHOOK] ENTRY_ID_PRESENT=${!!igAccountId}`);
      for (const change of entry.changes || []) {
        console.log('[IG_WEBHOOK] FIELD=' + change.field);
        if (change.field === 'comments') {
          await processCommentWebhook(igAccountId, change.value);
        }
      }
    }

    return new NextResponse('OK', { status: 200 });
  } catch (error: any) {
    console.error('[IG Webhook Error]', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

async function resolveAccountByEntryId(igAccountId: string) {
  const candidates = await prisma.socialAccount.findMany({
    where: {
      platform: 'INSTAGRAM',
      status: 'CONNECTED',
      token: {
        is: {
          autoDmAccessToken: { not: null },
        },
      },
    },
    select: {
      id: true,
      workspaceId: true,
      platformAccountId: true,
      token: {
        select: {
          autoDmAccessToken: true,
          scope: true,
        },
      },
    },
  });

  const resolution = selectVerifiedWebhookAccount(igAccountId, candidates);

  if (resolution.reason === 'AMBIGUOUS_MULTI_WORKSPACE') {
    console.warn('[IG_WEBHOOK] AMBIGUOUS_ACCOUNT_MATCH_FAIL_CLOSED', {
      matchCount: resolution.matchCount,
    });
    return null;
  }

  return resolution.account;
}

async function processCommentWebhook(igAccountId: string, value: any) {
  const { id: commentId, from, text, media } = value;
  
  if (!commentId || !from || !text || !media) return;
  console.log('[IG_WEBHOOK] COMMENT_RECEIVED');
  
  const commenterId = from.id;
  const mediaId = media.id;

  console.log(`[IG_WEBHOOK] ENTRY_ID=${igAccountId}`);
  console.log(`[IG_WEBHOOK] MEDIA_ID=${mediaId}`);
  console.log(`[IG_WEBHOOK] COMMENTER_ID=${commenterId}`);

  // Do not reply to self
  if (commenterId === igAccountId) return;

  const account = await resolveAccountByEntryId(igAccountId);

  if (!account) {
    console.log('[IG_WEBHOOK] ACCOUNT_MATCH_NOT_FOUND');
    return;
  }
  console.log('[IG_WEBHOOK] ACCOUNT_MATCH_FOUND');

  // BUG FIX: Do not reject an account just because it has a publishing accessToken.
  if (!account.token || !account.token.autoDmAccessToken) {
    console.log('[IG_WEBHOOK] AUTO_DM_TOKEN_PRESENT=false');
    return;
  }
  console.log('[IG_WEBHOOK] AUTO_DM_TOKEN_PRESENT=true');

  // Find active rules strictly scoped to the resolved account's workspace
  const rules = await prisma.instagramAutoDmRule.findMany({
    where: {
      workspaceId: account.workspaceId,
      socialAccountId: account.id,
      OR: [{ mediaId: mediaId }, { mediaId: "ANY" }],
      enabled: true
    }
  });

  console.log('[IG_WEBHOOK] ACTIVE_RULES_FOUND=' + rules.length);
  if (!rules.length) return;

  for (const rule of rules) {
    const isMatch = rule.matchType === 'ANY_COMMENT'
      ? true
      : rule.matchType === 'EXACT'
        ? text.trim().toLowerCase() === rule.keyword.toLowerCase()
        : text.toLowerCase().includes(rule.keyword.toLowerCase());

    console.log('[IG_WEBHOOK] TRIGGER_MODE=' + rule.matchType);
    if (rule.matchType === 'ANY_COMMENT') {
      console.log('[IG_WEBHOOK] ANY_COMMENT_MATCH=true');
    } else {
      console.log('[IG_WEBHOOK] KEYWORD_MATCH=' + isMatch);
    }

    if (isMatch) {
      console.log('[IG_WEBHOOK] DUPLICATE_CHECK');
      let execution;
      try {
        // Create pending execution. If a race condition or replay occurs, Prisma throws P2002
        // because of the @@unique([ruleId, commentId]) constraint in the schema.
        execution = await prisma.instagramAutoDmExecution.create({
          data: {
            ruleId: rule.id,
            workspaceId: account.workspaceId,
            socialAccountId: account.id,
            commentId,
            commenterId,
            commentText: text,
            status: 'PENDING'
          }
        });
      } catch (err: any) {
        if (err.code === 'P2002') {
          console.log('[IG_WEBHOOK] DUPLICATE_COMMENT_SKIPPED=true');
          // This comment was already processed for this rule.
          // Return to prevent replay-spillover to other rules.
          return;
        }
        throw err;
      }
      
      console.log('[IG_WEBHOOK] DUPLICATE_COMMENT_SKIPPED=false');

      // Send the DM
      try {
        console.log('[IG_WEBHOOK] DM_SEND_ATTEMPT');
        const accessToken = decryptToken(account.token.autoDmAccessToken);
        await sendInstagramPrivateReply(igAccountId, commentId, rule, accessToken);
        
        await prisma.instagramAutoDmExecution.update({
          where: { id: execution.id },
          data: { status: 'SENT', sentAt: new Date() }
        });
        console.log('[IG_WEBHOOK] DM_SEND_SUCCESS');
      } catch (err: any) {
        console.log('[IG_WEBHOOK] DM_SEND_FAILED code/status only: ' + (err.message || 'Unknown error'));
        await prisma.instagramAutoDmExecution.update({
          where: { id: execution.id },
          data: { status: 'FAILED', error: err.message || 'Unknown error' }
        });
      }

      // Stop processing rules for this comment once one matches
      break; 
    }
  }
}

async function sendInstagramPrivateReply(igAccountId: string, commentId: string, rule: any, accessToken: string) {
    const url = 'https://graph.instagram.com/v21.0/me/messages';

    const payload: any = {
      recipient: { comment_id: commentId },
      message: { }
    };
  
    if (rule.buttonLabel && rule.destinationUrl) {
      payload.message = {
        attachment: {
          type: 'template',
          payload: {
            template_type: 'button',
            text: rule.message,
            buttons: [
              {
                type: 'web_url',
                url: rule.destinationUrl,
                title: rule.buttonLabel
              }
            ]
          }
        }
      };
    } else {
      payload.message = { text: rule.message };
    }
  
    const res = await fetch(url, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify(payload)
    });
  
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error?.message || 'Failed to send private reply');
    }
}
