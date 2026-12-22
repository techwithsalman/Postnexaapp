import { getBaseUrl } from '@/lib/url';
import { getEnv } from '@/lib/env';
import { mergeMetaTokenMetadata } from '@/lib/meta-token-service';
import {
  getInstagramAutoDmCredentials,
  parseSafeOAuthJsonResponse,
  verifyInstagramAutoDmIdentity,
} from '@/lib/instagram-auto-dm-identity';
import { subscribeInstagramWebhooks } from '@/lib/meta-webhook-subscriptions';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { encryptToken } from '@/lib/crypto';
import { getSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';
import crypto from 'crypto';

function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.redirect(new URL('/login', getBaseUrl(req)));

    const code = req.nextUrl.searchParams.get('code');
    const statePayload = req.nextUrl.searchParams.get('state');

    if (!code || !statePayload) {
      return NextResponse.redirect(new URL('/instagram-auto-dm?error=missing_code_or_state', getBaseUrl(req)));
    }

    const stateHash = hashToken(statePayload);

    const oauthState = await prisma.metaOAuthState.findUnique({
      where: { stateHash },
    });

    if (!oauthState) {
      return NextResponse.redirect(new URL('/instagram-auto-dm?error=invalid_state', getBaseUrl(req)));
    }

    if (oauthState.userId !== session.userId || oauthState.workspaceId !== session.workspaceId) {
      return NextResponse.redirect(new URL('/instagram-auto-dm?error=unauthorized_state', getBaseUrl(req)));
    }

    if (oauthState.consumedAt) {
      return NextResponse.redirect(new URL('/instagram-auto-dm?error=state_already_used', getBaseUrl(req)));
    }

    if (oauthState.expiresAt.getTime() <= Date.now()) {
      return NextResponse.redirect(new URL('/instagram-auto-dm?error=state_expired', getBaseUrl(req)));
    }

    const consumeResult = await prisma.metaOAuthState.updateMany({
      where: {
        id: oauthState.id,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { consumedAt: new Date() },
    });

    if (consumeResult.count !== 1) {
      return NextResponse.redirect(new URL('/instagram-auto-dm?error=state_already_used', getBaseUrl(req)));
    }

    const parts = statePayload.split('_');
    if (parts.length < 2) {
      return NextResponse.redirect(new URL('/instagram-auto-dm?error=invalid_state_format', getBaseUrl(req)));
    }
    const targetAccountId = parts[1];

    const { appId, appSecret } = getInstagramAutoDmCredentials();
    if (!appId || !appSecret) {
      return NextResponse.redirect(new URL('/instagram-auto-dm?error=missing_auto_dm_env', getBaseUrl(req)));
    }
    const redirectUri = oauthState.redirectUri || getEnv('AUTO_DM_INSTAGRAM_REDIRECT_URI') || `${getBaseUrl(req)}/api/oauth/instagram-auto-dm/callback`;

    // Exchange short token
    const body = new URLSearchParams({
      client_id: appId as string,
      client_secret: appSecret as string,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri as string,
      code: code as string
    });

    const tokenRes = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
    });

    const parsedShort = await parseSafeOAuthJsonResponse<{
      access_token?: string;
      error_type?: string;
      error_message?: string;
    }>(tokenRes);

    if (!parsedShort.isJson || !parsedShort.data || parsedShort.data.error_message || !parsedShort.data.access_token) {
      console.error('[Instagram Auto DM Callback] Short token exchange failed:', {
        status: parsedShort.status,
        isJson: parsedShort.isJson,
        errorType: parsedShort.data?.error_type,
        errorMessage: parsedShort.data?.error_message,
      });
      return NextResponse.redirect(new URL('/instagram-auto-dm?error=token_exchange_failed', getBaseUrl(req)));
    }

    const shortToken = parsedShort.data.access_token;

    // Exchange long token (safely fall back to shortToken if HTML/non-JSON or error returned)
    const longTokenUrl = new URL('https://graph.instagram.com/access_token');
    longTokenUrl.searchParams.set('grant_type', 'ig_exchange_token');
    longTokenUrl.searchParams.set('client_secret', appSecret as string);
    longTokenUrl.searchParams.set('access_token', shortToken);

    const longTokenRes = await fetch(longTokenUrl.toString(), {
      headers: { Accept: 'application/json' },
    });
    const parsedLong = await parseSafeOAuthJsonResponse<{ access_token?: string }>(longTokenRes);
    if (!parsedLong.isJson || !parsedLong.ok || !parsedLong.data?.access_token) {
      console.warn('[Instagram Auto DM Callback] Long-lived token exchange fell back to short token:', {
        status: parsedLong.status,
        isJson: parsedLong.isJson,
      });
    }
    const finalToken = parsedLong.data?.access_token || shortToken;

    // Securely bind the token to the explicitly requested workspace account
    const existingAccount = await prisma.socialAccount.findFirst({
      where: { id: targetAccountId, workspaceId: session.workspaceId, platform: 'INSTAGRAM' },
      include: { token: true }
    });

    if (existingAccount && existingAccount.token) {
      const identity = await verifyInstagramAutoDmIdentity({
        accessToken: finalToken,
        expectedPlatformAccountId: existingAccount.platformAccountId,
        expectedUsername: existingAccount.username,
      });

      if (!identity.verified || !identity.igUserId) {
        const errParam =
          identity.errorCode === 'IDENTITY_MISMATCH'
            ? 'identity_mismatch'
            : 'identity_verification_failed';
        console.warn('[Instagram Auto DM Callback] Identity verification failed:', {
          accountId: existingAccount.id,
          errorCode: identity.errorCode,
        });
        return NextResponse.redirect(new URL(`/instagram-auto-dm?error=${errParam}`, getBaseUrl(req)));
      }

      const updatedScope = mergeMetaTokenMetadata(existingAccount.token.scope, {
        autoDmIgUserId: identity.igUserId,
        ...(identity.igBusinessId ? { autoDmIgBusinessId: identity.igBusinessId } : {}),
      });

      await prisma.oAuthToken.update({
        where: { id: existingAccount.token.id },
        data: {
          autoDmAccessToken: encryptToken(finalToken),
          scope: updatedScope,
        }
      });

      await subscribeInstagramWebhooks({ igAccessToken: finalToken }).catch(() => null);
      console.log('Successfully enabled Auto DM for SocialAccount:', existingAccount.id);
    } else {
      console.error('Target account not found in DB:', targetAccountId);
      return NextResponse.redirect(new URL('/instagram-auto-dm?error=account_not_found', getBaseUrl(req)));
    }

    return NextResponse.redirect(new URL('/instagram-auto-dm?success=enabled', getBaseUrl(req)));
  } catch (err) {
    console.error('Auto DM Callback Error', err);
    return NextResponse.redirect(new URL('/instagram-auto-dm?error=internal_error', getBaseUrl(req)));
  }
}
