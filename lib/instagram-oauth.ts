import prisma from './prisma';
import { randomBytes, createHash } from 'crypto';
import { SessionPayload } from './auth';
import { getWorkspaceEntitlements } from './billing';
import { encryptToken } from './crypto';
import { getBaseUrl } from './url';
import { getEnv } from './env';

export const DEFAULT_INSTAGRAM_APP_ID = '28708830558786610';
export const DEFAULT_INSTAGRAM_REDIRECT_URI = 'https://app.postnexa.world/api/oauth/instagram/callback';

export class InstagramOAuthError extends Error {
  public code: string;
  public status: number;

  constructor(codeOrMessage: string, messageOrCode?: string, status = 400) {
    const isCodeFirst = Boolean(codeOrMessage && codeOrMessage.toUpperCase() === codeOrMessage);
    const code = isCodeFirst ? codeOrMessage : (messageOrCode || codeOrMessage);
    const message = isCodeFirst ? (messageOrCode || codeOrMessage) : codeOrMessage;
    super(message);
    this.name = 'InstagramOAuthError';
    this.code = code;
    this.status = status;
  }
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

export function normalizeInstagramRedirectUri(uri?: string | null): string {
  if (!uri) return DEFAULT_INSTAGRAM_REDIRECT_URI;
  let cleaned = uri.trim();
  // Strip all trailing slashes
  cleaned = cleaned.replace(/\/+$/, '');
  // Guard against accidental http in production for postnexa.world
  if (process.env.NODE_ENV === 'production' && cleaned.startsWith('http://app.postnexa.world')) {
    cleaned = cleaned.replace('http://', 'https://');
  }
  return cleaned;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function getInstagramConfig(requireSecret: boolean, req?: any) {
  // Keep Instagram and Facebook OAuth configurations strictly separate
  const appId =
    getEnv('INSTAGRAM_APP_ID') ||
    process.env.INSTAGRAM_APP_ID?.trim() ||
    DEFAULT_INSTAGRAM_APP_ID;

  // Instagram App Secret must be strictly isolated from Facebook (no fallback to META_APP_SECRET)
  const appSecret =
    getEnv('INSTAGRAM_APP_SECRET') ||
    process.env.INSTAGRAM_APP_SECRET?.trim();
  
  const appUrl = getBaseUrl(req);
  const rawRedirectUri =
    getEnv('INSTAGRAM_REDIRECT_URI') ||
    process.env.INSTAGRAM_REDIRECT_URI?.trim() ||
    (appUrl ? `${appUrl}/api/oauth/instagram/callback` : DEFAULT_INSTAGRAM_REDIRECT_URI);

  const redirectUri = normalizeInstagramRedirectUri(rawRedirectUri);

  if (!appId || (requireSecret && !appSecret)) {
    throw new InstagramOAuthError(
      'INSTAGRAM_CONFIG_MISSING',
      'Instagram OAuth is not configured. Missing Instagram App ID or Secret.',
      500
    );
  }

  return { appId, appSecret, redirectUri };
}

const INSTAGRAM_STATE_TTL_MS = 10 * 60 * 1000;

export async function createInstagramAuthorizationUrl(session: SessionPayload, mode: 'add' | 'reconnect' = 'add', req?: any) {
  const config = getInstagramConfig(false, req);
  const state = `${mode}:${randomToken()}`;
  const stateHash = hashToken(state);

  // We reuse MetaOAuthState to avoid schema changes
  await prisma.metaOAuthState.create({
    data: {
      stateHash,
      userId: session.userId,
      workspaceId: session.workspaceId,
      redirectUri: config.redirectUri,
      expiresAt: new Date(Date.now() + INSTAGRAM_STATE_TTL_MS),
    },
  });

  const authUrl = new URL('https://www.instagram.com/oauth/authorize');
  authUrl.searchParams.set('enable_fb_login', '0');
  if (mode === 'add') { authUrl.searchParams.set('prompt', 'select_account'); } else { authUrl.searchParams.set('force_authentication', '1'); }
  authUrl.searchParams.set('client_id', config.appId!);
  authUrl.searchParams.set('redirect_uri', config.redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  const defaultScopes = 'instagram_business_basic,instagram_business_content_publish';
  authUrl.searchParams.set('scope', process.env.INSTAGRAM_SCOPES?.trim() || defaultScopes);
  authUrl.searchParams.set('state', state);

  return authUrl.toString();
}

export async function consumeInstagramOAuthState(state: string, session: SessionPayload) {
  const stateHash = hashToken(state);
  
  const stateRecord = await prisma.metaOAuthState.findUnique({
    where: { stateHash },
  });

  if (!stateRecord) {
    throw new InstagramOAuthError('INVALID_STATE', 'Invalid or expired Instagram OAuth state.', 400);
  }

  if (stateRecord.userId !== session.userId || stateRecord.workspaceId !== session.workspaceId) {
    throw new InstagramOAuthError('UNAUTHORIZED_STATE', 'This OAuth state does not belong to your session.', 403);
  }

  if (stateRecord.consumedAt) {
    throw new InstagramOAuthError('STATE_CONSUMED', 'This authorization was already used.', 400);
  }

  if (new Date() > stateRecord.expiresAt) {
    throw new InstagramOAuthError('STATE_EXPIRED', 'Authorization session expired.', 400);
  }

  await prisma.metaOAuthState.update({
    where: { id: stateRecord.id },
    data: { consumedAt: new Date() },
  });

  return stateRecord;
}

export async function exchangeInstagramCode(code: string, redirectUri?: string) {
  const config = getInstagramConfig(true);
  
  // Clean code strictly preserving all valid characters without stripping valid codes
  const cleanCode = code ? code.trim() : '';

  // Resolve the redirectUri: prioritize canonical config.redirectUri, but reconcile with stored redirectUri
  // Trailing slashes stripped and HTTPS enforced on app.postnexa.world
  const canonicalRedirectUri = normalizeInstagramRedirectUri(config.redirectUri);
  let effectiveRedirectUri = canonicalRedirectUri;

  if (redirectUri) {
    const cleanedStored = normalizeInstagramRedirectUri(redirectUri);
    // Ignore legacy Netlify URLs or techwithsalman fallback URLs
    if (
      !cleanedStored.includes('netlify.app') &&
      !cleanedStored.includes('app.techwithsalman.online')
    ) {
      effectiveRedirectUri = cleanedStored;
    }
  }

  // Safe diagnostics (NEVER log code, secret, or token values)
  console.log('[Instagram OAuth Diagnostic] Initiating token exchange:', {
    client_id: config.appId,
    redirect_uri: effectiveRedirectUri,
    code_length: cleanCode.length,
    has_secret: Boolean(config.appSecret),
    secret_length: config.appSecret ? config.appSecret.length : 0,
    matches_canonical: effectiveRedirectUri === canonicalRedirectUri,
  });

  const params = new URLSearchParams({
    client_id: config.appId!,
    client_secret: config.appSecret!,
    grant_type: 'authorization_code',
    redirect_uri: effectiveRedirectUri,
    code: cleanCode,
  });

  // 1. Exchange Code for Short-Lived Token using x-www-form-urlencoded string body
  const shortLivedRes = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  const shortLivedData: any = await shortLivedRes.json();
  if (!shortLivedRes.ok || !shortLivedData.access_token) {
    const errorDetails = {
      status: shortLivedRes.status,
      type: shortLivedData?.error?.type || shortLivedData?.error_type || 'Unknown',
      code: shortLivedData?.error?.code || shortLivedData?.code || 'Unknown',
      error_subcode: shortLivedData?.error?.error_subcode,
      message: shortLivedData?.error?.message || shortLivedData?.error_message || 'Token exchange failed',
      fbtrace_id: shortLivedData?.error?.fbtrace_id,
      redirect_uri_used: effectiveRedirectUri,
    };
    console.error('[Instagram OAuth] Short-lived token exchange failed:', errorDetails);
    throw new InstagramOAuthError(
      'TOKEN_EXCHANGE_FAILED',
      shortLivedData?.error?.message || 'Failed to exchange Instagram authorization code.',
      shortLivedRes.status || 400
    );
  }

  const shortLivedToken = shortLivedData.access_token;

  // 2. Exchange for Long-Lived Token
  const longLivedRes = await fetch(
    `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(config.appSecret!)}&access_token=${encodeURIComponent(shortLivedToken)}`
  );
  const longLivedData: any = await longLivedRes.json();
  if (!longLivedRes.ok || !longLivedData.access_token) {
    console.error('[Instagram OAuth] Long-lived token exchange warning:', {
      status: longLivedRes.status,
      type: longLivedData?.error?.type,
      message: longLivedData?.error?.message,
    });
  }
  
  const accessToken = longLivedData.access_token || shortLivedToken;
  const expiresIn = longLivedData.expires_in || 5184000; // default 60 days
  const expiresAt = new Date(Date.now() + expiresIn * 1000);

  // 3. Fetch User Profile
  const userRes = await fetch(
    `https://graph.instagram.com/v23.0/me?fields=id,username,name,profile_picture_url&access_token=${encodeURIComponent(accessToken)}`
  );
  const userData: any = await userRes.json();

  if (!userRes.ok || !userData.id) {
    console.error('[Instagram OAuth] User profile error:', {
      status: userRes.status,
      type: userData?.error?.type,
      message: userData?.error?.message,
    });
    throw new InstagramOAuthError(
      'PROFILE_FETCH_FAILED',
      userData?.error?.message || 'Failed to retrieve Instagram profile data.',
      userRes.status || 400
    );
  }

  return {
    accessToken,
    expiresAt,
    id: userData.id,
    username: userData.username || userData.id,
    name: userData.name || userData.username || 'Instagram Professional',
    profileImageUrl: userData.profile_picture_url || null,
  };
}

export async function saveInstagramAccount(
  profile: Awaited<ReturnType<typeof exchangeInstagramCode>>,
  session: SessionPayload,
  mode: 'add' | 'reconnect' = 'add'
) {
  // Prevent duplicate Instagram accounts in the same workspace
  const existing = await prisma.socialAccount.findFirst({
    where: {
      workspaceId: session.workspaceId,
      platform: 'INSTAGRAM',
      platformAccountId: profile.id,
    },
  });

    if (mode === 'add' && existing) {
    throw new InstagramOAuthError('ACCOUNT_EXISTS', 'This Instagram account is already connected to this workspace.', 409);
  }

  if (mode === 'reconnect' && !existing) {
    throw new InstagramOAuthError('ACCOUNT_NOT_FOUND', 'Account not found. You may have logged into a different Instagram account.', 404);
  }

  if (existing) {
    await prisma.socialAccount.update({
      where: { id: existing.id },
      data: {
        name: profile.username,
        username: profile.username,
        status: 'CONNECTED',
        token: {
          update: {
            accessToken: encryptToken(profile.accessToken),
            expiresAt: profile.expiresAt ? new Date(profile.expiresAt) : null,
          }
        }
      }
    });
    return;
  }

  const entitlements = await getWorkspaceEntitlements(session.workspaceId);
  if (
    entitlements.limits.maxSocialAccounts !== null &&
    entitlements.usage.connectedAccounts >= entitlements.limits.maxSocialAccounts
  ) {
    throw new InstagramOAuthError(
      'SOCIAL_ACCOUNT_LIMIT_REACHED',
      `Your current plan allows ${entitlements.limits.maxSocialAccounts} connected social accounts.`,
      403
    );
  }

  const encryptedAccessToken = encryptToken(profile.accessToken);

  const connectedAccount = await prisma.socialAccount.create({
    data: {
      workspaceId: session.workspaceId,
      platform: 'INSTAGRAM',
      platformAccountId: profile.id,
      name: profile.name,
      username: profile.username,
      profileImageUrl: profile.profileImageUrl,
      status: 'CONNECTED',
      isMock: false,
      token: {
        create: {
          accessToken: encryptedAccessToken,
          refreshToken: null,
          scope: 'instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments,instagram_business_manage_messages',
          expiresAt: profile.expiresAt,
        },
      },
    },
  });

  await prisma.activityLog.create({
    data: {
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: 'ACCOUNT_CONNECTED',
      details: `Connected Instagram Professional account @${profile.username}.`,
    },
  });

  return connectedAccount;
}


