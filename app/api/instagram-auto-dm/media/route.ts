import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { buildInstagramMediaFetchRequest } from '@/lib/instagram-auto-dm-identity';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const accountId = req.nextUrl.searchParams.get('accountId');
    if (!accountId) {
      return NextResponse.json({ error: 'accountId is required' }, { status: 400 });
    }

    const account = await prisma.socialAccount.findFirst({
      where: {
        id: accountId,
        workspaceId: session.workspaceId,
        platform: 'INSTAGRAM'
      },
      include: { token: true }
    });

    if (!account || !account.token || (!account.token.accessToken && !account.token.autoDmAccessToken)) {
      return NextResponse.json({ error: 'Invalid or disconnected account' }, { status: 400 });
    }

    const target = buildInstagramMediaFetchRequest({
      encryptedAutoDmToken: account.token.autoDmAccessToken,
      encryptedAccessToken: account.token.accessToken,
      platformAccountId: account.platformAccountId,
    });

    if ('error' in target) {
      return NextResponse.json({ error: target.error }, { status: target.status });
    }

    const res = await fetch(target.url, { headers: target.headers });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      return NextResponse.json({
        error: data?.error?.message || 'Failed to fetch media from Meta API',
        code: data?.error?.code
      }, { status: res.status });
    }

    return NextResponse.json({ media: data.data || [] });
  } catch (error: any) {
    console.error('[IG Media Fetch Error]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
