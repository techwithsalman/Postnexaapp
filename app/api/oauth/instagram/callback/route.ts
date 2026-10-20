import { createOAuthCallbackResponse } from '@/lib/oauth-callback';
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';
import {
  consumeInstagramOAuthState,
  exchangeInstagramCode,
  saveInstagramAccount,
  InstagramOAuthError,
} from '@/lib/instagram-oauth';
import { getBaseUrl } from '@/lib/url';

function redirectToAccounts(req: NextRequest, code: string, errorDesc?: string) {
  return createOAuthCallbackResponse('INSTAGRAM', false, code, getBaseUrl(req), errorDesc);
}

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      const url = new URL('/login', getBaseUrl(req));
      url.searchParams.set('redirect', '/accounts');
      return NextResponse.redirect(url);
    }

    const { searchParams } = new URL(req.url);
    const oauthError = searchParams.get('error');
    const errorDescription = searchParams.get('error_description');

    if (oauthError) {
      console.error('[Instagram OAuth Error]:', oauthError, errorDescription);
      return redirectToAccounts(
        req,
        oauthError === 'access_denied' ? 'authorization_cancelled' : 'instagram_oauth_failed',
        errorDescription || undefined
      );
    }

    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const mode = state?.startsWith('reconnect:') ? 'reconnect' : 'add';

    if (!code || !state) {
      return redirectToAccounts(req, 'instagram_oauth_failed', 'Missing authorization code or state');
    }

    // Preserve valid code without alteration (basic trim only)
    const cleanCode = code.trim();

    // Validate state securely
    const oauthState = await consumeInstagramOAuthState(state, session);
    
    // Exchange token and fetch profile
    const profile = await exchangeInstagramCode(cleanCode, oauthState.redirectUri);
    
    // Save isolated to the workspace
    await saveInstagramAccount(profile, session, mode as any);

    // Redirect to Connected Accounts successfully
    return createOAuthCallbackResponse('INSTAGRAM', true, undefined, getBaseUrl(req));
  } catch (error) {
    if (error instanceof InstagramOAuthError) {
      console.error('[Instagram Callback Error]:', error.code, error.message);
      return redirectToAccounts(req, error.code.toLowerCase(), error.message);
    }

    console.error('[Instagram Callback Exception]:', error);
    return redirectToAccounts(req, 'instagram_oauth_failed', error instanceof Error ? error.message : undefined);
  }
}
