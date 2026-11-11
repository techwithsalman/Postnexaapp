import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { refreshTikTokToken } from '@/lib/tiktok-oauth';
import { TikTokAdapter } from '@/integrations/tiktok';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session || !session.workspaceId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const accountId = req.nextUrl.searchParams.get('accountId');
    if (!accountId) {
      return NextResponse.json({ error: 'TikTok accountId is required' }, { status: 400 });
    }

    const account = await prisma.socialAccount.findFirst({
      where: {
        id: accountId,
        workspaceId: session.workspaceId,
        platform: 'TIKTOK',
      },
      include: {
        token: true,
      },
    });

    if (!account) {
      return NextResponse.json({ error: 'Connected TikTok account not found' }, { status: 404 });
    }

    const adapter = new TikTokAdapter();

    if (account.isMock) {
      const mockInfo = await adapter.queryCreatorInfoDetailed('mock_tiktok_token');
      return NextResponse.json(
        {
          success: true,
          accountId: account.id,
          creatorInfo: {
            ...mockInfo,
            creatorUsername: account.username || mockInfo.creatorUsername,
            creatorNickname: account.name || mockInfo.creatorNickname,
            creatorAvatarUrl: account.profileImageUrl || mockInfo.creatorAvatarUrl,
          },
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (!account.token || !account.token.accessToken) {
      return NextResponse.json(
        {
          success: false,
          accountId: account.id,
          creatorInfo: {
            canPost: false,
            privacyLevelOptions: [],
            commentDisabled: true,
            duetDisabled: true,
            stitchDisabled: true,
            errorCode: 'MISSING_TOKEN',
            errorMessage: 'TikTok OAuth token missing. Please reconnect this TikTok account.',
          },
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    let accessToken = decryptToken(account.token.accessToken);
    let refreshToken = account.token.refreshToken ? decryptToken(account.token.refreshToken) : null;
    const isNearExpiry = account.token.expiresAt
      ? new Date(account.token.expiresAt).getTime() <= Date.now() + 5 * 60 * 1000
      : false;

    let refreshedAlready = false;
    const tryRefresh = async () => {
      if (!refreshToken || refreshedAlready) return false;
      refreshedAlready = true;
      try {
        const refreshed = await refreshTikTokToken(refreshToken);
        accessToken = refreshed.accessToken;
        if (refreshed.refreshToken) {
          refreshToken = refreshed.refreshToken;
        }
        await prisma.oAuthToken.update({
          where: { id: account.token!.id },
          data: {
            accessToken: encryptToken(accessToken),
            refreshToken: refreshToken ? encryptToken(refreshToken) : account.token!.refreshToken,
            expiresAt: new Date(Date.now() + refreshed.expiresIn * 1000),
          },
        });
        return true;
      } catch (err: any) {
        console.warn('[TikTok Creator Info Route] Token refresh failed:', err?.message || err);
        return false;
      }
    };

    if (isNearExpiry) {
      await tryRefresh();
    }

    let creatorInfo = await adapter.queryCreatorInfoDetailed(accessToken);

    if (
      !creatorInfo.canPost &&
      (creatorInfo.errorCode === 'access_token_invalid' || creatorInfo.errorCode === 'HTTP_401') &&
      refreshToken &&
      !refreshedAlready
    ) {
      const ok = await tryRefresh();
      if (ok) {
        creatorInfo = await adapter.queryCreatorInfoDetailed(accessToken);
      }
    }

    // Preserve connected profile fallbacks when TikTok returns minimal fields on creator_info
    const enrichedCreatorInfo = {
      ...creatorInfo,
      creatorUsername: creatorInfo.creatorUsername || account.username,
      creatorNickname: creatorInfo.creatorNickname || account.name,
      creatorAvatarUrl: creatorInfo.creatorAvatarUrl || account.profileImageUrl || undefined,
    };

    return NextResponse.json(
      {
        success: true,
        accountId: account.id,
        creatorInfo: enrichedCreatorInfo,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    console.error('[TikTok Creator Info Route Error]:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch TikTok creator info' },
      { status: 500 }
    );
  }
}
