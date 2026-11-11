import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { decryptToken } from '@/lib/crypto';
import { PublishingEngine, type PublishExecutionResult } from '@/lib/queue/publisher';
import { WORKSPACE_TIMEZONE, zonedDateTimeToUtcDate, parseScheduleDateInput } from '@/lib/timezone';
import { EntitlementError, assertCanCreateBillablePost, recordPostUsage, getWorkspaceUsage } from '@/lib/billing';
import { checkPlanLimit, PlanLimitError, createPlanLimitResponse } from '@/lib/billing/plan-limits';
import { validateWorkspacePostTargets } from '@/lib/social-account-validation';
import { resolveMediaAccessUrl } from '@/lib/storage/r2';
import { extractObjectKey } from '@/lib/storage/r2-cleanup';
import { isTikTokInboxDraftMode, prepareAndValidatePlatformTargets } from '@/lib/tiktok-compliance';

function parseScheduleDate(body: any, timezone: string) {
  return parseScheduleDateInput(body, timezone || WORKSPACE_TIMEZONE);
}

function dedupePlatformSettingsByAccount(platformSettings: any[]) {
  const uniqueSettings = new Map<string, any>();

  platformSettings.forEach((setting) => {
    if (setting?.socialAccountId && !uniqueSettings.has(setting.socialAccountId)) {
      uniqueSettings.set(setting.socialAccountId, setting);
    }
  });

  return Array.from(uniqueSettings.values());
}

export async function GET(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const limit = parseInt(searchParams.get('limit') || '50', 10);

    const whereClause: any = {
      workspaceId: session.workspaceId,
    };

    if (status) {
      if (status === 'SCHEDULED') {
        whereClause.status = 'SCHEDULED';
      } else if (status === 'PUBLISHED' || status === 'HISTORY') {
        whereClause.status = { in: ['PUBLISHED', 'INBOX_DRAFT', 'SIMULATED', 'PROCESSING', 'PARTIALLY_FAILED', 'FAILED'] };
      } else if (status === 'DRAFT') {
        whereClause.status = 'DRAFT';
      } else if (status === 'FAILED') {
        whereClause.status = 'FAILED';
      }
    }

    if (status === 'PUBLISHED' || status === 'HISTORY') {
      try {
        await prisma.$executeRaw`
          UPDATE "ContentPost"
          SET "publishedAt" = COALESCE("scheduledFor", "createdAt")
          WHERE "workspaceId" = ${session.workspaceId}
            AND "status" IN ('PUBLISHED', 'PARTIALLY_FAILED', 'INBOX_DRAFT', 'SIMULATED')
            AND "publishedAt" IS NULL
        `;
      } catch {
        // Non-blocking fallback if raw query cannot execute
      }
    }

    const posts = await prisma.contentPost.findMany({
      where: whereClause,
      include: {
        mediaAsset: true,
        platformPosts: {
          include: {
            socialAccount: {
              select: {
                id: true,
                platform: true,
                name: true,
                username: true,
                profileImageUrl: true,
                isMock: true,
                token: (status === 'PUBLISHED' || status === 'HISTORY') ? true : false,
              },
            },
          },
        },
      },
      orderBy: status === 'SCHEDULED' 
        ? { scheduledFor: 'asc' } 
        : (status === 'PUBLISHED' || status === 'HISTORY')
          ? [
              { publishedAt: { sort: 'desc', nulls: 'last' } },
              { createdAt: 'desc' }
            ]
          : { createdAt: 'desc' },
      take: limit,
    });

    const resolvedPosts = await Promise.all(
      posts.map(async (p) => {
        // Process media asset
        let resolvedMediaAsset = p.mediaAsset;
        if (p.mediaAsset) {
          let resolvedUrl = p.mediaAsset.url;
          if (resolvedUrl) {
            try {
              resolvedUrl = await resolveMediaAccessUrl(resolvedUrl, session.workspaceId);
            } catch (mediaErr) {
              console.warn(`[Posts API] Could not resolve media URL for post ${p.id}:`, mediaErr);
            }
          }
          let resolvedThumbnailUrl = p.mediaAsset.thumbnailUrl;
          if (resolvedThumbnailUrl) {
            try {
              resolvedThumbnailUrl = await resolveMediaAccessUrl(resolvedThumbnailUrl, session.workspaceId);
            } catch (mediaErr) {
              console.warn(`[Posts API] Could not resolve thumbnail URL for post ${p.id}:`, mediaErr);
            }
          }
          let mimeType = p.mediaAsset.mimeType;
          if (!mimeType) {
            const lower = (p.mediaAsset.url || p.mediaAsset.filename || '').toLowerCase();
            if (lower.includes('.mp4') || lower.includes('.mov') || lower.includes('.webm')) {
              mimeType = 'video/mp4';
            } else if (lower.includes('.jpg') || lower.includes('.jpeg') || lower.includes('.png') || lower.includes('.webp')) {
              mimeType = 'image/jpeg';
            }
          }
          resolvedMediaAsset = {
            ...p.mediaAsset,
            url: resolvedUrl || '',
            thumbnailUrl: resolvedThumbnailUrl || null,
            mimeType: mimeType || p.mediaAsset.mimeType,
          };
        }

        // Process platform posts for Instagram permalinks
        const resolvedPlatformPosts = await Promise.all(
          p.platformPosts.map(async (pp) => {
            let updatedPp = { ...pp };
            
            // If it's a published Instagram post with a numeric fallback URL
            if (
              pp.platform === 'INSTAGRAM' &&
              pp.status === 'PUBLISHED' &&
              pp.externalPostUrl &&
              pp.externalPostUrl.includes('instagram.com/p/') &&
              pp.externalPostId
            ) {
              const isNumericP = /\/p\/\d+$/.test(pp.externalPostUrl);
              
              if (isNumericP && (pp.socialAccount as any)?.token) {
                try {
                  const tokenData = typeof (pp.socialAccount as any).token === 'string' ? JSON.parse((pp.socialAccount as any).token) : (pp.socialAccount as any).token;
                  if (tokenData && tokenData.accessToken) {
                    const decryptedToken = decryptToken(tokenData.accessToken);
                    const metaRes = await fetch(`https://graph.instagram.com/v21.0/${pp.externalPostId}?fields=permalink&access_token=${decryptedToken}`);
                    const metaData = await metaRes.json();
                    if (metaData && metaData.permalink) {
                      updatedPp.externalPostUrl = metaData.permalink;
                    }
                  }
                } catch (err) {
                  console.error('[PUBLISHED_VIEW] Failed to resolve permalink dynamically:', err);
                }
              }
            }

            // Remove sensitive token
            if (updatedPp.socialAccount && (updatedPp.socialAccount as any).token) {
              delete (updatedPp.socialAccount as any).token;
            }

            return updatedPp;
          })
        );

        return {
          ...p,
          mediaAsset: resolvedMediaAsset,
          platformPosts: resolvedPlatformPosts,
        };
      })
    );

    // For published history or published status, sort by publication timestamp descending (newest first).
    // If publishedAt is unavailable (e.g. on partially published posts), fallback to createdAt.
    if (status === 'PUBLISHED' || status === 'HISTORY') {
      resolvedPosts.sort((a, b) => {
        const timeA = (a.publishedAt ? new Date(a.publishedAt).getTime() : 0) || (a.createdAt ? new Date(a.createdAt).getTime() : 0);
        const timeB = (b.publishedAt ? new Date(b.publishedAt).getTime() : 0) || (b.createdAt ? new Date(b.createdAt).getTime() : 0);
        return timeB - timeA;
      });
    }

    return NextResponse.json(
      { posts: resolvedPosts },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache',
        },
      }
    );
  } catch (error: any) {
    console.error('Fetch posts error:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch posts' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const {
      title,
      masterCaption,
      mediaAssetId,
      scheduledFor,
      scheduledDate,
      scheduledTime,
      timezone = WORKSPACE_TIMEZONE,
      publishNow = false,
      platformSettings = [], // Array<{ socialAccountId: string, platform: string, customCaption?: string, hashtags?: string, contentType?: string, visibility?: string, metadata?: any }>
    } = body;

    const uniquePlatformSettings = await validateWorkspacePostTargets(
      session.workspaceId,
      dedupePlatformSettingsByAccount(platformSettings || [])
    );

    // Pre-flight Media Validation: verify media exists, belongs to workspace, and is NOT archived/purged
    let validatedMediaAsset: any = null;
    if (mediaAssetId) {
      validatedMediaAsset = await prisma.mediaAsset.findUnique({
        where: { id: mediaAssetId, workspaceId: session.workspaceId },
        include: {
          posts: {
            select: { id: true, status: true },
          },
        },
      });

      if (!validatedMediaAsset) {
        return NextResponse.json(
          { error: 'The selected media file was not found. Please upload or select a valid media file.' },
          { status: 400 }
        );
      }

      const isUrlArchived = !validatedMediaAsset.url || validatedMediaAsset.url.startsWith('archived');
      const isHistoricalPurged =
        validatedMediaAsset.posts.length > 0 &&
        validatedMediaAsset.posts.every(
          (p: any) => p.status === 'PUBLISHED' || p.status === 'CANCELLED'
        );

      if (isUrlArchived || isHistoricalPurged) {
        if (!isUrlArchived) {
          const objKey = extractObjectKey(validatedMediaAsset.url);
          if (objKey) {
            await prisma.mediaAsset
              .update({
                where: { id: validatedMediaAsset.id },
                data: { url: `archived://${objKey}` },
              })
              .catch(() => {});
          }
        }
        return NextResponse.json(
          {
            error:
              'The selected media file has already been archived after publishing. Please upload a fresh media file before publishing.',
          },
          { status: 400 }
        );
      }
    }

    const hasYouTube = uniquePlatformSettings.some((p: any) => p.platform === 'YOUTUBE');
    if (hasYouTube) {
      if (!mediaAssetId) {
        return NextResponse.json({ error: 'Please upload a video before publishing to YouTube.' }, { status: 400 });
      }
      if (validatedMediaAsset && !validatedMediaAsset.mimeType.startsWith('video/')) {
        return NextResponse.json({ error: 'YouTube requires a video file. The attached media is not a valid video.' }, { status: 400 });
      }
    }

    if (!masterCaption && uniquePlatformSettings.length === 0) {
      return NextResponse.json({ error: 'Post caption or content is required.' }, { status: 400 });
    }

    if (uniquePlatformSettings.length === 0) {
      return NextResponse.json({ error: 'Please select at least one social account.' }, { status: 400 });
    }

    // Determine initial status
    let initialStatus = 'DRAFT';
    let scheduleDate: Date | null = null;

    try {
      scheduleDate = parseScheduleDate(
        { scheduledFor, scheduledDate, scheduledTime },
        timezone || WORKSPACE_TIMEZONE
      );
    } catch (error: any) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    if (publishNow) {
      initialStatus = 'PROCESSING';
    } else if (scheduleDate) {
      initialStatus = 'SCHEDULED';
    }

    const hasTikTokDirectPost = uniquePlatformSettings.some(
      (p: any) => p.platform === 'TIKTOK' && !isTikTokInboxDraftMode(p.contentType, p.metadata)
    );
    if (hasTikTokDirectPost && (publishNow || initialStatus === 'SCHEDULED')) {
      if (!mediaAssetId) {
        return NextResponse.json({ error: 'Please upload a video before publishing to TikTok.' }, { status: 400 });
      }
      if (validatedMediaAsset && !validatedMediaAsset.mimeType.startsWith('video/')) {
        return NextResponse.json({ error: 'TikTok requires a video file. The attached media is not a valid video.' }, { status: 400 });
      }
    }

    const preparedTargets = prepareAndValidatePlatformTargets({
      platformSettings: uniquePlatformSettings,
      masterCaption,
      mediaAsset: validatedMediaAsset,
      requireTikTokCompliance: publishNow || initialStatus === 'SCHEDULED',
      initialPlatformStatus: initialStatus === 'PROCESSING' ? 'QUEUED' : initialStatus,
    });

    if (!preparedTargets.valid) {
      return NextResponse.json(
        { error: preparedTargets.error || 'TikTok Direct Post validation failed.', code: preparedTargets.errorCode },
        { status: 400 }
      );
    }

    if (publishNow || initialStatus === 'SCHEDULED') {
      await assertCanCreateBillablePost(session.workspaceId, publishNow ? 'publish' : 'schedule');
    }

    // Create ContentPost and nested PlatformPost records
    const post = await prisma.contentPost.create({
      data: {
        workspaceId: session.workspaceId,
        userId: session.userId,
        title: title || masterCaption.slice(0, 50),
        masterCaption,
        status: initialStatus,
        scheduledFor: scheduleDate,
        timezone: timezone || WORKSPACE_TIMEZONE,
        mediaAssetId: mediaAssetId || null,
        platformPosts: {
          create: preparedTargets.targets,
        },
      },
      include: {
        mediaAsset: true,
        platformPosts: {
          include: {
            socialAccount: {
              include: {
                token: true,
              },
            },
          },
        },
      },
    });

    // If publishNow was requested, trigger PublishingEngine
    if (publishNow) {
      let publishResult: PublishExecutionResult;
      try {
        publishResult = await PublishingEngine.publishContentPost(post.id, post);
      } catch (pubError: any) {
        console.error('[POST_NOW] Publishing execution encountered an unhandled error:', pubError);
        // The post and platform posts were already committed to the database in PROCESSING/QUEUED state.
        // Defensive resilience: return PROCESSING status so the client knows the post is safely created
        // and queued for background completion, rather than falsely reporting post creation failure.
        publishResult = {
          contentPostId: post.id,
          overallStatus: 'PROCESSING',
          platformResults: post.platformPosts.map((pp: any) => ({
            platformPostId: pp.id,
            platform: pp.platform,
            status: 'PROCESSING',
            statusMessage: pubError?.message || 'Queued for background publishing',
          })),
        };
      }

      if (publishResult.overallStatus !== 'FAILED' && publishResult.overallStatus !== 'SIMULATED') {
        try {
          await recordPostUsage(session.workspaceId, 'published');
        } catch (usageError: any) {
          console.error('[POST_NOW] Failed to record post usage:', usageError);
        }
      }

      return NextResponse.json({
        success: true,
        post,
        publishResult,
      });
    }

    // If scheduled, log activity
    if (scheduleDate) {
      await recordPostUsage(session.workspaceId, 'scheduled');

      await prisma.activityLog.create({
        data: {
          workspaceId: session.workspaceId,
          userId: session.userId,
          action: 'POST_SCHEDULED',
          details: `Scheduled post across ${uniquePlatformSettings.length} platforms for ${scheduleDate.toISOString()}`,
        },
      });
    }

    return NextResponse.json({
      success: true,
      post,
    });
  } catch (error: any) {
    console.error('Create post error:', error);
    if (error instanceof EntitlementError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: error.message || 'Failed to create post' }, { status: 500 });
  }
}


