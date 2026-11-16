import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { signSessionToken, AUTH_COOKIE_NAME } from '@/lib/auth';
import { WORKSPACE_TIMEZONE } from '@/lib/timezone';
import { ensureDefaultPlans, getPlanByCode } from '@/lib/billing';
import { getEnv } from '@/lib/env';
import { verifyGoogleAuthState, GOOGLE_AUTH_STATE_COOKIE } from '@/lib/google-auth-state';

export const dynamic = 'force-dynamic';

function redirectWithClearedState(destUrl: string, appUrl: string): NextResponse {
  const response = NextResponse.redirect(new URL(destUrl, appUrl));
  response.cookies.set(GOOGLE_AUTH_STATE_COOKIE, '', {
    path: '/',
    maxAge: 0,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
  return response;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get('code');
  const error = searchParams.get('error');
  const state = searchParams.get('state');
  const stateCookie = req.cookies.get(GOOGLE_AUTH_STATE_COOKIE)?.value;

  const appUrl = getEnv('NODE_ENV') === "production"
    ? (getEnv('APP_URL') || getEnv('NEXT_PUBLIC_APP_URL') || "https://app.postnexa.world")
    : "http://localhost:3000";

  if (error || !code) {
    return redirectWithClearedState('/login?error=google_auth_failed', appUrl);
  }

  // Validate OAuth state parameter against the session cookie with HMAC check
  const stateVerification = verifyGoogleAuthState(state, stateCookie);
  if (!stateVerification.valid) {
    console.warn(`[Google Auth Callback] OAuth state verification failed: ${stateVerification.error}`);
    return redirectWithClearedState('/login?error=invalid_state', appUrl);
  }

  const clientId = getEnv('GOOGLE_CLIENT_ID');
  const clientSecret = getEnv('GOOGLE_CLIENT_SECRET');
  const redirectUri = `${appUrl}/api/auth/google/callback`;

  if (!clientId || !clientSecret) {
    return redirectWithClearedState('/login?error=google_config_missing', appUrl);
  }

  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok) {
      console.error('[Google OAuth Token Error]', tokenData);
      throw new Error('Failed to fetch tokens');
    }

    const userInfoResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    const userInfo = await userInfoResponse.json();
    if (!userInfoResponse.ok) {
      console.error('[Google OAuth UserInfo Error]', userInfo);
      throw new Error('Failed to fetch user info');
    }

    const email = userInfo.email.toLowerCase().trim();
    const configuredSuperAdmin = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    const isSuperAdminEmail = Boolean(configuredSuperAdmin && email === configuredSuperAdmin);

    let user = await prisma.user.findUnique({
      where: { email },
      include: { workspaces: true },
    });

    if (!user) {
      // Auto-register via Google
      await ensureDefaultPlans();
      const freePlan = await getPlanByCode('FREE');

      user = await prisma.user.create({
        data: {
          email,
          passwordHash: '', // no password for Google users
          firstName: userInfo.given_name || 'Google',
          lastName: userInfo.family_name || 'User',
          avatarUrl: userInfo.picture,
          systemRole: isSuperAdminEmail ? 'SUPER_ADMIN' : 'USER',
        },
        include: { workspaces: true }
      });

      const workspaceSlug = `${user.firstName.toLowerCase().replace(/[^a-z0-9]/g, '')}-workspace-${Math.random()
        .toString(36)
        .substring(2, 6)}`;

      const workspace = await prisma.workspace.create({
        data: {
          name: `${user.firstName}'s Workspace`,
          slug: workspaceSlug,
          timezone: WORKSPACE_TIMEZONE,
          plan: 'FREE',
          members: {
            create: {
              userId: user.id,
              role: 'OWNER',
            },
          },
        },
      });

      await prisma.notification.create({
        data: {
          workspaceId: workspace.id,
          userId: user.id,
          title: 'Welcome to PostNexa!',
          message: 'Get started by connecting your social accounts.',
          type: 'SUCCESS',
          link: '/accounts',
        },
      });

      await prisma.subscription.create({
        data: {
          workspaceId: workspace.id,
          planId: freePlan.id,
          planTier: freePlan.code,
          status: 'ACTIVE',
          source: 'MANUAL',
          startedAt: new Date(),
          currentPeriodStart: new Date(),
        },
      });

      user.workspaces = [{ workspaceId: workspace.id, userId: user.id, role: 'OWNER', joinedAt: new Date() } as any];
    } else if (isSuperAdminEmail && user.systemRole !== 'SUPER_ADMIN') {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { systemRole: 'SUPER_ADMIN' },
        include: { workspaces: true }
      });
    }

    let workspaceId: string | undefined = user.workspaces[0]?.workspaceId;

    if (!workspaceId) {
      const memberRecord = await prisma.workspaceMember.findFirst({
        where: { userId: user.id },
      });
      workspaceId = memberRecord?.workspaceId;
    }

    if (!workspaceId) {
      const defaultWsSlug = `${(user.firstName || 'user').toLowerCase().replace(/[^a-z0-9]/g, '')}-workspace-${Math.random().toString(36).substring(2, 6)}`;
      const newWs = await prisma.workspace.create({
        data: {
          name: `${user.firstName || 'My'}'s Workspace`,
          slug: defaultWsSlug,
          plan: 'FREE',
          members: {
            create: {
              userId: user.id,
              role: 'OWNER',
            },
          },
        },
      });
      workspaceId = newWs.id;
    }

    const token = signSessionToken({
      userId: user.id,
      email: user.email,
      workspaceId: workspaceId,
    });

    const response = NextResponse.redirect(new URL('/dashboard', appUrl));

    response.cookies.set(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });

    // Clear single-use state cookie upon successful authentication
    response.cookies.set(GOOGLE_AUTH_STATE_COOKIE, '', {
      path: '/',
      maxAge: 0,
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    });

    return response;
  } catch (error) {
    console.error('Google Auth Callback Error:', error);
    return redirectWithClearedState('/login?error=google_auth_error', appUrl);
  }
}
