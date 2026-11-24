import { createOAuthCallbackResponse } from '@/lib/oauth-callback';
import { getBaseUrl } from '@/lib/url';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { 
  consumeYouTubeOAuthState, 
  exchangeYouTubeCodeForToken, 
  getYouTubeChannelInfo, 
  saveYouTubeAccount, 
  YouTubeOAuthError 
} from '@/lib/youtube-oauth';

function sanitizeErrorDescription(desc?: string): string | undefined {
  if (!desc) return undefined;
  return desc.replace(/[\r\n\t]+/g, ' ').slice(0, 250).trim();
}

function redirectToAccounts(req: NextRequest, success?: boolean, error?: string, errorDesc?: string) {
  return createOAuthCallbackResponse('YOUTUBE', !!success, error, getBaseUrl(req), errorDesc);
}

export async function GET(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session) {
      const url = new URL('/login', getBaseUrl(req));
      url.searchParams.set('redirect', '/accounts');
      return NextResponse.redirect(url);
    }

    const { searchParams } = new URL(req.url);
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const errorParam = searchParams.get('error');
    const errorDescParam = searchParams.get('error_description');

    if (errorParam === 'access_denied') {
      return redirectToAccounts(req, false, 'access_denied', errorDescParam || 'Authorization was cancelled or denied by user');
    }

    if (errorParam) {
      return redirectToAccounts(req, false, errorParam.toLowerCase(), errorDescParam || undefined);
    }

    if (!code || !state) {
      return redirectToAccounts(req, false, 'missing_params', 'Missing code or state parameter from Google OAuth callback');
    }

    // 1. Verify State
    await consumeYouTubeOAuthState(state, session);

    // 2. Exchange Code for Token
    const tokenData = await exchangeYouTubeCodeForToken(code);

    // 3. Get Channel Info
    const channelInfo = await getYouTubeChannelInfo(tokenData.accessToken);

    // 4. Save Account
    await saveYouTubeAccount(tokenData, channelInfo, session);

    return createOAuthCallbackResponse('YOUTUBE', true, undefined, getBaseUrl(req));
  } catch (error: any) {
    console.error('[YouTube Callback Error]:', error?.message || error);

    const isYouTubeError = 
      error instanceof YouTubeOAuthError || 
      error?.name === 'YouTubeOAuthError' ||
      (Boolean(error?.code) && typeof error.code === 'string' && !error.code.startsWith('P'));

    const errorCode = isYouTubeError && error.code 
      ? error.code.toLowerCase() 
      : 'callback_failed';

    const rawDesc = error?.message || (typeof error === 'string' ? error : undefined);
    const errorDesc = sanitizeErrorDescription(rawDesc);

    return redirectToAccounts(req, false, errorCode, errorDesc);
  }
}
