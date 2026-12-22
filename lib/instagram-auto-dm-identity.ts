import { getEnv } from './env';
import { decryptToken } from './crypto';
import { buildMetaGraphUrl, parseMetaTokenMetadata } from './meta-token-service';

export function buildInstagramMediaFetchRequest(options: {
  encryptedAutoDmToken?: string | null;
  encryptedAccessToken?: string | null;
  platformAccountId: string;
}): { url: string; headers: Record<string, string> } | { error: string; status: number } {
  const { encryptedAutoDmToken, encryptedAccessToken, platformAccountId } = options;

  const rawEncrypted = encryptedAutoDmToken || encryptedAccessToken;
  if (!rawEncrypted) {
    return { error: 'No valid token found', status: 400 };
  }

  const token = decryptToken(rawEncrypted).trim();
  if (!token || /^[0-9a-f]{32}:[0-9a-f]+$/i.test(token)) {
    return { error: 'Failed to decrypt Instagram access token', status: 500 };
  }

  if (encryptedAutoDmToken || !token.startsWith('EAA')) {
    return {
      url: 'https://graph.instagram.com/v21.0/me/media?fields=id,caption,media_type,media_url,thumbnail_url,timestamp&limit=24',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    };
  }

  return {
    url: buildMetaGraphUrl(
      `/${platformAccountId}/media?fields=id,media_type,media_url,thumbnail_url,caption,timestamp&limit=24`
    ),
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  };
}

export interface SafeOAuthJsonResult<T = Record<string, any>> {
  ok: boolean;
  status: number;
  data: T | null;
  isJson: boolean;
}

/**
 * Safely parses an OAuth HTTP response as JSON without throwing SyntaxError
 * if Meta/Instagram returns an HTML error page (e.g. <!DOCTYPE ...>).
 */
export async function parseSafeOAuthJsonResponse<T = Record<string, any>>(
  res: Response
): Promise<SafeOAuthJsonResult<T>> {
  const text = await res.text().catch(() => '');
  if (!text) {
    return { ok: res.ok, status: res.status, data: null, isJson: false };
  }
  try {
    const parsed = JSON.parse(text) as T;
    return { ok: res.ok, status: res.status, data: parsed, isJson: true };
  } catch {
    return { ok: false, status: res.status, data: null, isJson: false };
  }
}

export interface InstagramAutoDmCredentials {
  appId: string;
  appSecret: string;
}

/**
 * Resolves Instagram Auto DM OAuth credentials, preferring dedicated AUTO_DM_INSTAGRAM_*
 * variables and falling back to INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET.
 */
export function getInstagramAutoDmCredentials(): InstagramAutoDmCredentials {
  return {
    appId: getEnv('AUTO_DM_INSTAGRAM_APP_ID') || getEnv('INSTAGRAM_APP_ID'),
    appSecret: getEnv('AUTO_DM_INSTAGRAM_APP_SECRET') || getEnv('INSTAGRAM_APP_SECRET'),
  };
}

export type FetchLike = typeof fetch;

export interface AutoDmIdentityVerificationResult {
  verified: boolean;
  igUserId?: string;
  igBusinessId?: string;
  igUsername?: string;
  errorCode?: 'IDENTITY_FETCH_FAILED' | 'IDENTITY_MISMATCH';
}

/**
 * Fetches the authenticated Instagram identity from graph.instagram.com/v21.0/me
 * using the Auto DM token and verifies it matches the target SocialAccount.
 */
export async function verifyInstagramAutoDmIdentity(options: {
  accessToken: string;
  expectedPlatformAccountId: string;
  expectedUsername?: string | null;
  fetchImpl?: FetchLike;
}): Promise<AutoDmIdentityVerificationResult> {
  const {
    accessToken,
    expectedPlatformAccountId,
    expectedUsername,
    fetchImpl = fetch,
  } = options;

  if (!accessToken) {
    return { verified: false, errorCode: 'IDENTITY_FETCH_FAILED' };
  }

  try {
    const res = await fetchImpl('https://graph.instagram.com/v21.0/me?fields=id,user_id,username', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      return { verified: false, errorCode: 'IDENTITY_FETCH_FAILED' };
    }

    const data: {
      id?: string | number;
      user_id?: string | number;
      username?: string;
    } = await res.json().catch(() => ({}));
    const igUserId = data.id !== undefined && data.id !== null ? String(data.id).trim() : '';
    const igBusinessId =
      data.user_id !== undefined && data.user_id !== null ? String(data.user_id).trim() : '';
    const igUsername = typeof data.username === 'string' ? data.username.trim() : '';

    if (!igUserId && !igBusinessId) {
      return { verified: false, errorCode: 'IDENTITY_FETCH_FAILED' };
    }

    const idMatches =
      (Boolean(igUserId) && igUserId === expectedPlatformAccountId) ||
      (Boolean(igBusinessId) && igBusinessId === expectedPlatformAccountId);
    const normalizedIgUsername = igUsername.toLowerCase().replace(/^@/, '');
    const normalizedExpectedUsername = (expectedUsername || '').trim().toLowerCase().replace(/^@/, '');
    const usernameMatches = Boolean(
      normalizedIgUsername &&
        normalizedExpectedUsername &&
        normalizedIgUsername === normalizedExpectedUsername
    );

    if (!idMatches && !usernameMatches) {
      return { verified: false, errorCode: 'IDENTITY_MISMATCH' };
    }

    return {
      verified: true,
      igUserId: igUserId || igBusinessId,
      igBusinessId: igBusinessId || undefined,
      igUsername: igUsername || undefined,
    };
  } catch {
    return { verified: false, errorCode: 'IDENTITY_FETCH_FAILED' };
  }
}

export interface WebhookCandidateAccount {
  id: string;
  workspaceId: string;
  platformAccountId: string;
  token: {
    autoDmAccessToken: string | null;
    scope: string | null;
  } | null;
}

export interface WebhookAccountResolutionResult<T extends WebhookCandidateAccount> {
  account: T | null;
  reason: 'MATCHED' | 'NOT_FOUND' | 'AMBIGUOUS_MULTI_WORKSPACE';
  matchCount: number;
}

/**
 * Deterministically resolves an Instagram webhook entry.id to a single verified SocialAccount
 * using exact ID equality (platformAccountId or stored autoDmIgUserId).
 * Fails closed (returns null) if zero or multiple distinct accounts match.
 */
export function selectVerifiedWebhookAccount<T extends WebhookCandidateAccount>(
  igAccountId: string,
  candidates: T[]
): WebhookAccountResolutionResult<T> {
  if (!igAccountId) {
    return { account: null, reason: 'NOT_FOUND', matchCount: 0 };
  }

  const matches = candidates.filter((acc) => {
    if (!acc.token?.autoDmAccessToken) return false;
    if (acc.platformAccountId === igAccountId) return true;
    const meta = parseMetaTokenMetadata(acc.token.scope);
    return (
      meta?.autoDmIgUserId === igAccountId ||
      meta?.autoDmIgBusinessId === igAccountId
    );
  });

  if (matches.length === 0) {
    return { account: null, reason: 'NOT_FOUND', matchCount: 0 };
  }

  if (matches.length > 1) {
    return { account: null, reason: 'AMBIGUOUS_MULTI_WORKSPACE', matchCount: matches.length };
  }

  return { account: matches[0], reason: 'MATCHED', matchCount: 1 };
}
