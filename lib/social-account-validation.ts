import prisma from './prisma';
import { refreshAndValidateTikTokAccount } from './tiktok-oauth';

export async function validateWorkspacePostTargets(
  workspaceId: string,
  platformSettings: any[]
) {
  const accountIds = platformSettings
    .map((setting) => setting?.socialAccountId)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  if (accountIds.length === 0) {
    return [];
  }

  const requestedAccounts = await prisma.socialAccount.findMany({
    where: {
      workspaceId,
      id: { in: accountIds },
    },
    include: {
      token: true,
    },
  });

  const foundIds = new Set(requestedAccounts.map((account) => account.id));
  const missingIds = accountIds.filter((id) => !foundIds.has(id));
  if (missingIds.length > 0) {
    throw new Error('One or more selected accounts could not be found. Please refresh the page and select active accounts.');
  }

  // Attempt on-demand auto-refresh for any disconnected TikTok accounts with a refresh token
  for (const account of requestedAccounts) {
    if (account.platform === 'TIKTOK' && account.status !== 'CONNECTED' && account.token?.refreshToken) {
      const refreshed = await refreshAndValidateTikTokAccount(account);
      if (refreshed) {
        account.status = 'CONNECTED';
      }
    }
  }

  const unavailableAccounts = requestedAccounts.filter((account) => account.status !== 'CONNECTED');
  if (unavailableAccounts.length > 0) {
    const errorDetails = unavailableAccounts
      .map((acc) => `${acc.platform} (@${acc.username || acc.name})`)
      .join(', ');
    throw new Error(
      `The following account(s) require reconnection before publishing: ${errorDetails}. Please reconnect them in Social Accounts.`
    );
  }

  const accountsById = new Map(requestedAccounts.map((account) => [account.id, account]));

  return platformSettings.map((setting) => {
    const account = accountsById.get(setting.socialAccountId);
    return {
      ...setting,
      platform: account?.platform || setting.platform,
    };
  });
}
