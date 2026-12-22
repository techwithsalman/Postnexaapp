import { getEnv } from './env';

export interface MetaGuardAccountInput {
  platform: string;
  platformAccountId?: string | null;
  dbAccountId?: string | null;
  username?: string | null;
  name?: string | null;
}

/**
 * Evaluates whether a Meta (FACEBOOK or INSTAGRAM) account is explicitly authorized
 * for controlled live publishing when DISABLE_REAL_PUBLISHING=true.
 *
 * When INSTAGRAM_LIVE_ACCOUNT_ID or FACEBOOK_LIVE_ACCOUNT_ID is configured,
 * matching is strictly pinned to that exact account ID (preventing name-collision bypass).
 */
export function isAuthorizedMetaLiveAccount(
  account: MetaGuardAccountInput,
  envOverride?: Record<string, string | undefined>
): boolean {
  const readEnv = (key: string) =>
    envOverride ? (envOverride[key] ?? '') : getEnv(key);

  const platform = account.platform;
  const currentUsername = (account.username || '').trim().toLowerCase().replace(/^@/, '');
  const currentAccountName = (account.name || '').trim().toLowerCase();
  const currentPlatformId = (account.platformAccountId || '').trim();
  const currentDbAccountId = (account.dbAccountId || '').trim();

  if (platform === 'INSTAGRAM') {
    const isEnabled =
      readEnv('ALLOW_INSTAGRAM_LIVE_PUBLISH') === 'true' ||
      readEnv('ALLOW_META_LIVE_PUBLISH') === 'true';
    if (!isEnabled) return false;

    const pinnedId = readEnv('INSTAGRAM_LIVE_ACCOUNT_ID').trim();
    if (pinnedId) {
      return currentPlatformId === pinnedId || currentDbAccountId === pinnedId;
    }

    const adminIgUsername = (readEnv('INSTAGRAM_LIVE_USERNAME') || 'postnexa.online')
      .trim()
      .toLowerCase()
      .replace(/^@/, '');

    return Boolean(
      !adminIgUsername ||
        currentUsername === adminIgUsername ||
        currentUsername === `@${adminIgUsername}`
    );
  }

  if (platform === 'FACEBOOK') {
    const isEnabled =
      readEnv('ALLOW_FACEBOOK_LIVE_PUBLISH') === 'true' ||
      readEnv('ALLOW_META_LIVE_PUBLISH') === 'true';
    if (!isEnabled) return false;

    const pinnedId = (
      readEnv('FACEBOOK_LIVE_ACCOUNT_ID') || readEnv('FACEBOOK_LIVE_PAGE_ID')
    ).trim();
    if (pinnedId) {
      return currentPlatformId === pinnedId || currentDbAccountId === pinnedId;
    }

    const adminFbPageName = (readEnv('FACEBOOK_LIVE_PAGE_NAME') || 'digital vibes hub')
      .trim()
      .toLowerCase();
    const adminFbUsername = readEnv('FACEBOOK_LIVE_USERNAME')
      .trim()
      .toLowerCase()
      .replace(/^@/, '');

    return Boolean(
      (!adminFbPageName && !adminFbUsername) ||
        (adminFbPageName && currentAccountName === adminFbPageName) ||
        (adminFbUsername && currentUsername === adminFbUsername)
    );
  }

  return false;
}
