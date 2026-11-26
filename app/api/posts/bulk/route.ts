import { NextResponse } from 'next/server';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { EntitlementError, assertCanCreateBillablePost, recordBatchPostUsage, getWorkspaceUsage } from '@/lib/billing';
import { checkPlanLimit, PlanLimitError, createPlanLimitResponse } from '@/lib/billing/plan-limits';
import { prepareAndValidatePlatformTargets } from '@/lib/tiktok-compliance';

export const dynamic = 'force-dynamic';

const MAX_CHUNK_SIZE = 10;

/**
 * Generate a deterministic primary key for a content post within a bulk batch.
 * This guarantees database-level uniqueness across concurrent retries without permanent lockouts on future batches.
 */
function generateDeterministicPostId(workspaceId: string, batchId: string, itemId: string): string {
  const hash = crypto.createHash('sha256').update(`${workspaceId}:${batchId}:${itemId}`).digest('hex');
  return `cp_${hash.slice(0, 22)}`;
}

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session || !session.workspaceId) {
      return NextResponse.json({ error: 'Workspace required' }, { status: 400 });
    }

    const body = await req.json();
    const { items, batchId } = body;

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'No items provided' }, { status: 400 });
    }

    if (items.length > MAX_CHUNK_SIZE) {
      return NextResponse.json(
        { error: `Batch chunk exceeds the safe limit of ${MAX_CHUNK_SIZE} items. Please schedule items in chunks of up to ${MAX_CHUNK_SIZE}.` },
        { status: 400 }
      );
    }

    // Validate that all accounts belong to the workspace
    const accountIds = new Set<string>(
      items.flatMap((i: any) => (i.platformSettings || []).map((p: any) => p.socialAccountId)).filter(Boolean)
    );

    if (accountIds.size > 0) {
      const accounts = await prisma.socialAccount.findMany({
        where: {
          id: { in: Array.from(accountIds) },
          workspaceId: session.workspaceId,
        },
        select: { id: true },
      });

      if (accounts.length !== accountIds.size) {
        return NextResponse.json(
          { error: 'One or more selected social accounts are invalid or do not belong to this workspace.' },
          { status: 400 }
        );
      }
    }

    // Validate that all media assets belong to the workspace
    const mediaIds = Array.from(new Set(items.map((i: any) => i.mediaAssetId).filter(Boolean))) as string[];
    let mediaList: Array<{ id: string; mimeType: string; duration: number | null }> = [];
    if (mediaIds.length > 0) {
      mediaList = await prisma.mediaAsset.findMany({
        where: {
          id: { in: mediaIds },
          workspaceId: session.workspaceId,
        },
        select: { id: true, mimeType: true, duration: true },
      });
      if (mediaList.length !== mediaIds.length) {
        return NextResponse.json(
          { error: 'One or more media assets are invalid or do not belong to this workspace.' },
          { status: 400 }
        );
      }
    }

    // --------------------------------------------------------------------------
    // RECONCILIATION: Check existing scheduled posts for this workspace
    // Reconcile already-created posts BEFORE inserting anything new.
    // Uses 4-tuple matching: workspaceId, mediaAssetId, scheduledFor, and selected platform accounts.
    // Also checks deterministic primary key (batchId + itemId) if provided.
    // --------------------------------------------------------------------------
    const existingPosts = await prisma.contentPost.findMany({
      where: {
        workspaceId: session.workspaceId,
        mediaAssetId: { in: mediaIds },
        status: { in: ['SCHEDULED', 'PUBLISHED', 'PROCESSING'] },
      },
      select: {
        id: true,
        workspaceId: true,
        mediaAssetId: true,
        scheduledFor: true,
        status: true,
        platformPosts: {
          select: {
            socialAccountId: true,
          },
        },
      },
    });

    // Helper to match an item against an existing post using 4-tuple
    const matchesExistingPost = (item: any, post: typeof existingPosts[0], deterministicId?: string): boolean => {
      // 1. Primary key idempotency match
      if (deterministicId && post.id === deterministicId) {
        return true;
      }

      // 2. workspaceId & mediaAssetId check
      if (post.workspaceId !== session.workspaceId || post.mediaAssetId !== item.mediaAssetId) {
        return false;
      }

      // 3. scheduledFor check (within 60-second window to accommodate ISO string round-tripping)
      const itemTime = item.scheduledFor ? new Date(item.scheduledFor).getTime() : 0;
      const postTime = post.scheduledFor ? new Date(post.scheduledFor).getTime() : 0;
      if (Math.abs(itemTime - postTime) > 60000) {
        return false;
      }

      // 4. Selected platform accounts check
      const itemAccounts = (item.platformSettings || [])
        .map((p: any) => p.socialAccountId)
        .filter(Boolean)
        .sort()
        .join(',');
      const postAccounts = (post.platformPosts || [])
        .map((pp: any) => pp.socialAccountId)
        .filter(Boolean)
        .sort()
        .join(',');

      return itemAccounts === postAccounts;
    };

    // Filter items that actually need to be created vs already scheduled
    const itemsToCreate: any[] = [];
    const itemResults: Array<{
      itemId?: string;
      mediaAssetId?: string;
      status: 'ALREADY_SCHEDULED' | 'CREATED';
      postId: string;
    }> = [];

    // Track reconciled post IDs within this chunk so 2 items in same chunk don't claim the same post
    const claimedPostIds = new Set<string>();

    for (const item of items) {
      const deterministicId = batchId && item.id
        ? generateDeterministicPostId(session.workspaceId, batchId, item.id)
        : undefined;

      const matchedPost = existingPosts.find((post) => {
        if (claimedPostIds.has(post.id)) return false;
        return matchesExistingPost(item, post, deterministicId);
      });

      if (matchedPost) {
        claimedPostIds.add(matchedPost.id);
        itemResults.push({
          itemId: item.id,
          mediaAssetId: item.mediaAssetId,
          status: 'ALREADY_SCHEDULED',
          postId: matchedPost.id,
        });
      } else {
        itemsToCreate.push(item);
      }
    }

    // If all items in this chunk were already scheduled, return immediately without touching usage
    if (itemsToCreate.length === 0) {
      return NextResponse.json({
        success: true,
        count: items.length,
        createdCount: 0,
        reconciledCount: itemResults.length,
        results: itemResults,
      });
    }

    // Validate TikTok Direct Post compliance before creating any bulk items
    const preparedItems: Array<{ item: any; targets: any[] }> = [];
    for (const item of itemsToCreate) {
      const mediaItem = mediaList.find((m) => m.id === item.mediaAssetId);
      const isVideo = !mediaItem?.mimeType || mediaItem.mimeType.startsWith('video/');

      // If TikTok target is assigned to a non-video media asset, safely skip TikTok for this item so other platforms succeed
      const safePlatformSettings = (item.platformSettings || []).filter((p: any) => {
        if (p.platform === 'TIKTOK' && !isVideo) {
          console.warn(`[Bulk Post] Skipping TikTok target for non-video item ${item.id} (mimeType: ${mediaItem?.mimeType})`);
          return false;
        }
        return true;
      });

      if (safePlatformSettings.length === 0 && (item.platformSettings || []).length > 0) {
        return NextResponse.json(
          {
            error: 'TikTok Direct Post requires video files. Non-video files cannot be scheduled to TikTok.',
            code: 'TIKTOK_VIDEO_REQUIRED',
          },
          { status: 400 }
        );
      }

      const prepared = prepareAndValidatePlatformTargets({
        platformSettings: safePlatformSettings,
        masterCaption: item.masterCaption,
        mediaAsset: mediaItem ? { mimeType: mediaItem.mimeType, duration: mediaItem.duration } : undefined,
        requireTikTokCompliance: true,
        initialPlatformStatus: 'SCHEDULED',
      });
      if (!prepared.valid) {
        return NextResponse.json(
          {
            error:
              prepared.error ||
              'TikTok Direct Post validation failed for bulk item. Please ensure privacy level and consent are provided.',
            code: prepared.errorCode,
          },
          { status: 400 }
        );
      }
      preparedItems.push({ item, targets: prepared.targets });
    }

    // Plan & entitlement checks for newly created items only
    const { postsThisMonth } = await getWorkspaceUsage(session.workspaceId);
    try {
      await checkPlanLimit(session.workspaceId, 'postsPerMonth', postsThisMonth + itemsToCreate.length - 1);
    } catch (error: any) {
      if (error instanceof PlanLimitError) return createPlanLimitResponse(error);
    }

    try {
      await assertCanCreateBillablePost(session.workspaceId, 'schedule');
    } catch (error) {
      if (error instanceof EntitlementError) {
        return NextResponse.json({ error: error.message }, { status: 402 });
      }
      throw error;
    }

    // Create remaining posts with deterministic idempotency keys
    const newlyCreatedPosts: any[] = [];
    for (const { item, targets } of preparedItems) {
      const {
        id: clientItemId,
        mediaAssetId,
        masterCaption,
        scheduledFor,
        timezone,
      } = item;

      // Stable deterministic ID if batchId is provided
      const deterministicId = batchId && clientItemId
        ? generateDeterministicPostId(session.workspaceId, batchId, clientItemId)
        : undefined;

      try {
        const contentPost = await prisma.contentPost.create({
          data: {
            ...(deterministicId ? { id: deterministicId } : {}),
            workspaceId: session.workspaceId,
            userId: session.userId,
            masterCaption: masterCaption || '',
            status: 'SCHEDULED',
            scheduledFor: new Date(scheduledFor),
            timezone: timezone || 'UTC',
            mediaAssetId: mediaAssetId || null,
            platformPosts: {
              create: targets,
            },
          },
        });

        newlyCreatedPosts.push(contentPost);
        itemResults.push({
          itemId: clientItemId,
          mediaAssetId,
          status: 'CREATED',
          postId: contentPost.id,
        });
      } catch (err: any) {
        // Safe concurrent retry recovery: If deterministic primary key collision occurs (P2002),
        // another concurrent request already created it. Retrieve existing post safely.
        if (err?.code === 'P2002' && deterministicId) {
          const existing = await prisma.contentPost.findUnique({
            where: { id: deterministicId },
            select: { id: true, mediaAssetId: true },
          });
          if (existing) {
            itemResults.push({
              itemId: clientItemId,
              mediaAssetId: existing.mediaAssetId || mediaAssetId,
              status: 'ALREADY_SCHEDULED',
              postId: existing.id,
            });
            continue;
          }
        }
        throw err;
      }
    }

    // Atomic usage accounting for newly created posts only (single database operation)
    if (newlyCreatedPosts.length > 0) {
      await recordBatchPostUsage(session.workspaceId, 'scheduled', newlyCreatedPosts.length);
    }

    return NextResponse.json({
      success: true,
      count: items.length,
      createdCount: newlyCreatedPosts.length,
      reconciledCount: itemResults.length - newlyCreatedPosts.length,
      results: itemResults,
    });
  } catch (error: any) {
    console.error('[BULK_POSTS] CREATE_FAILED', error instanceof Error ? error.stack : error);
    return NextResponse.json(
      { error: error.message || 'Failed to create bulk posts' },
      { status: 500 }
    );
  }
}
