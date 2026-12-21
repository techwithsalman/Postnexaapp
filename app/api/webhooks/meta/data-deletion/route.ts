import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getBaseUrl } from '@/lib/url';
import { getEnv } from '@/lib/env';
import { parseMetaTokenMetadata } from '@/lib/meta-token-service';
import { parseAndVerifyMetaSignedRequest } from '@/lib/meta-webhook-security';

function getCandidateMetaAppSecrets(): string[] {
  const candidates = [
    getEnv('META_APP_SECRET'),
    getEnv('FACEBOOK_APP_SECRET'),
    getEnv('INSTAGRAM_APP_SECRET'),
    getEnv('AUTO_DM_INSTAGRAM_APP_SECRET'),
  ].filter(Boolean);

  return Array.from(new Set(candidates));
}

/**
 * Meta Data Deletion Callback Endpoint
 * Specification: https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback
 */
export async function POST(req: NextRequest) {
  try {
    const secrets = getCandidateMetaAppSecrets();
    if (secrets.length === 0) {
      return NextResponse.json(
        { error: 'Meta app secret is not configured' },
        { status: 500 }
      );
    }

    const contentType = req.headers.get('content-type') || '';
    let signedRequest = '';

    if (contentType.includes('application/x-www-form-urlencoded')) {
      const formText = await req.text();
      signedRequest = new URLSearchParams(formText).get('signed_request') || '';
    } else if (contentType.includes('application/json')) {
      const body = await req.json().catch(() => ({}));
      signedRequest = typeof body?.signed_request === 'string' ? body.signed_request : '';
    } else {
      const rawText = await req.text();
      signedRequest = new URLSearchParams(rawText).get('signed_request') || '';
    }

    if (!signedRequest) {
      return NextResponse.json({ error: 'Missing signed_request' }, { status: 400 });
    }

    let verifiedPayload: ReturnType<typeof parseAndVerifyMetaSignedRequest> = null;
    let matchedSecret = '';
    for (const secret of secrets) {
      const parsed = parseAndVerifyMetaSignedRequest(signedRequest, secret);
      if (parsed) {
        verifiedPayload = parsed;
        matchedSecret = secret;
        break;
      }
    }

    if (!verifiedPayload) {
      return NextResponse.json({ error: 'Invalid signed_request' }, { status: 401 });
    }

    const metaUserId = verifiedPayload.user_id;

    // 1. Match Instagram accounts directly by platformAccountId
    const igAccounts = await prisma.socialAccount.findMany({
      where: {
        platform: 'INSTAGRAM',
        platformAccountId: metaUserId,
      },
      select: { id: true },
    });

    // 2. Match Facebook accounts by stored metaUserId in OAuthToken.scope JSON metadata (or direct platformAccountId)
    const fbCandidates = await prisma.socialAccount.findMany({
      where: {
        platform: 'FACEBOOK',
      },
      select: {
        id: true,
        platformAccountId: true,
        token: { select: { scope: true } },
      },
    });

    const matchedFbIds = fbCandidates
      .filter((acc) => {
        if (acc.platformAccountId === metaUserId) return true;
        const meta = parseMetaTokenMetadata(acc.token?.scope);
        return meta?.metaUserId === metaUserId;
      })
      .map((acc) => acc.id);

    const targetIds = Array.from(new Set([...igAccounts.map((a) => a.id), ...matchedFbIds]));

    let deletedCount = 0;
    if (targetIds.length > 0) {
      const deleted = await prisma.socialAccount.deleteMany({
        where: { id: { in: targetIds } },
      });
      deletedCount = deleted.count;
    }

    const confirmationCode = `del_${crypto
      .createHmac('sha256', matchedSecret)
      .update(`${metaUserId}:${Date.now()}`)
      .digest('hex')
      .slice(0, 16)}`;

    // Persist deletion confirmation record without storing raw user PII
    await prisma.activityLog.create({
      data: {
        action: 'META_DATA_DELETION',
        details: confirmationCode,
        metadata: JSON.stringify({
          confirmationCode,
          status: 'COMPLETED',
          deletedAccountsCount: deletedCount,
          requestedAt: new Date().toISOString(),
        }),
      },
    });

    const baseUrl = (getBaseUrl(req) || 'https://app.postnexa.world').replace(/\/$/, '');
    const statusUrl = `${baseUrl}/data-deletion?code=${encodeURIComponent(confirmationCode)}`;

    return NextResponse.json({
      url: statusUrl,
      confirmation_code: confirmationCode,
    });
  } catch (error) {
    console.error('[Meta Data Deletion Callback Error]:', error);
    return NextResponse.json({ error: 'Failed to process data deletion request' }, { status: 500 });
  }
}
