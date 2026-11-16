import { NextRequest, NextResponse } from 'next/server';
import { getEnv } from '@/lib/env';
import { generateGoogleAuthState, GOOGLE_AUTH_STATE_COOKIE } from '@/lib/google-auth-state';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const clientId = getEnv('GOOGLE_CLIENT_ID');
  
  const appUrl = getEnv('NODE_ENV') === "production"
    ? (getEnv('APP_URL') || getEnv('NEXT_PUBLIC_APP_URL') || "https://app.postnexa.world")
    : "http://localhost:3000";
    
  const redirectUri = `${appUrl}/api/auth/google/callback`;

  if (!clientId) {
    return NextResponse.json({ error: 'Google OAuth is not configured. Missing GOOGLE_CLIENT_ID.' }, { status: 500 });
  }

  // Generate cryptographically secure single-use state bound to login session
  const { state, maxAge } = generateGoogleAuthState();

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('state', state);

  const response = NextResponse.redirect(url);
  response.cookies.set(GOOGLE_AUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' || getEnv('NODE_ENV') === 'production',
    path: '/',
    maxAge,
  });

  return response;
}
