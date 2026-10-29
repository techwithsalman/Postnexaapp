import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { WORKSPACE_TIMEZONE } from '@/lib/timezone';

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const now = new Date();
    const overdueCutoff = new Date(now.getTime() - 30 * 60 * 1000); // 30-minute safety threshold

    // 1. Fetch real scheduled post counts
    const totalScheduled = await prisma.contentPost.count({
      where: {
        workspaceId: session.workspaceId,
        status: 'SCHEDULED',
      },
    });

    const overdueCount = await prisma.contentPost.count({
      where: {
        workspaceId: session.workspaceId,
        status: 'SCHEDULED',
        scheduledFor: { lt: overdueCutoff },
      },
    });

    const processingCount = await prisma.contentPost.count({
      where: {
        workspaceId: session.workspaceId,
        status: 'PROCESSING',
      },
    });

    // 2. Fetch the most recent verified published post (if any exists)
    const latestPublishedPost = await prisma.contentPost.findFirst({
      where: {
        workspaceId: session.workspaceId,
        status: 'PUBLISHED',
      },
      orderBy: { publishedAt: 'desc' },
      select: {
        id: true,
        masterCaption: true,
        publishedAt: true,
        platformPosts: {
          where: { status: 'PUBLISHED', externalPostUrl: { not: null } },
          select: {
            platform: true,
            externalPostUrl: true,
            externalPostId: true,
          },
          take: 1,
        },
      },
    });

    let verifiedLiveBroadcast = null;
    if (latestPublishedPost && latestPublishedPost.platformPosts.length > 0) {
      const livePlatform = latestPublishedPost.platformPosts[0];
      verifiedLiveBroadcast = {
        postId: latestPublishedPost.id,
        platform: livePlatform.platform,
        url: livePlatform.externalPostUrl,
        publishedAt: latestPublishedPost.publishedAt,
      };
    }

    return NextResponse.json(
      {
        success: true,
        scheduler: {
          mode: 'STANDBY',
          cronTriggerStatus: 'DISABLED',
          cronTriggerLabel: 'Disabled (Controlled Mode)',
          overduePolicyWindowMinutes: 30,
          overduePolicyActive: true,
          timezone: WORKSPACE_TIMEZONE,
        },
        queue: {
          totalScheduled,
          overdueCount,
          upcomingCount: Math.max(0, totalScheduled - overdueCount),
          processingCount,
        },
        verifiedLiveBroadcast,
        serverTime: now.toISOString(),
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          Pragma: 'no-cache',
        },
      }
    );
  } catch (error: any) {
    console.error('[QUEUE STATUS API] Failed to fetch queue status:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch queue status' },
      { status: 500 }
    );
  }
}
