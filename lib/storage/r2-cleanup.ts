import prisma from '../prisma';
import * as r2Storage from './r2';
import { deleteR2Object, verifyR2ObjectWorkspaceOwnership } from './r2';

export interface CleanupResult {
  mediaAssetId: string;
  success: boolean;
  action: 'DELETED' | 'SKIPPED' | 'FAILED';
  reason?: string;
}

const TERMINAL_PLATFORM_STATUSES = ['PUBLISHED', 'INBOX_DRAFT', 'CANCELLED'];
const ACTIVE_POST_STATUSES = ['SCHEDULED', 'QUEUED', 'PROCESSING', 'UPLOADING', 'RETRYING', 'DRAFT'];

export const DEFAULT_FAILED_RETENTION_HOURS = 48; // Give creators 48h to retry failed posts before cleanup
export const DEFAULT_ABANDONED_RETENTION_HOURS = 24; // Clean unattached uploads after 24h

/**
 * Extract R2 object key from media URL or key string
 */
export function extractObjectKey(mediaUrl: string): string {
  if (!mediaUrl) return '';
  if (
    mediaUrl.startsWith('archived://') ||
    mediaUrl.startsWith('archived_pending://') ||
    mediaUrl.startsWith('archived_retry://')
  ) {
    return mediaUrl.replace(/^archived(_pending|_retry)?:\/\//, '');
  }
  if (mediaUrl.startsWith('/uploads/') || mediaUrl.startsWith('http://localhost') || mediaUrl.startsWith('http://127.0.0.1')) {
    return ''; // Local file - skip R2 deletion
  }

  let objectKey = mediaUrl;
  if (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://')) {
    try {
      objectKey = new URL(mediaUrl).pathname.replace(/^\//, '');
    } catch {
      // ignore
    }
  }
  return objectKey;
}

/**
 * Evaluate whether a MediaAsset is safe to delete without breaking active, scheduled, or retryable posts
 */
export async function canDeleteMediaAsset(
  mediaAssetId: string,
  options?: { failedRetentionHours?: number }
): Promise<{ canDelete: boolean; reason: string }> {
  const mediaAsset = await prisma.mediaAsset.findUnique({
    where: { id: mediaAssetId },
    include: {
      posts: {
        include: {
          platformPosts: true,
        },
      },
    },
  });

  if (!mediaAsset) {
    return { canDelete: false, reason: 'MediaAsset record not found in database.' };
  }

  if (!mediaAsset.url || mediaAsset.url.startsWith('archived://')) {
    return { canDelete: false, reason: 'MediaAsset is already cleaned up and archived.' };
  }

  const failedRetentionMs = (options?.failedRetentionHours ?? DEFAULT_FAILED_RETENTION_HOURS) * 3600 * 1000;
  const now = Date.now();

  // If media asset has no associated ContentPosts (unattached upload)
  if (!mediaAsset.posts || mediaAsset.posts.length === 0) {
    const assetAgeMs = now - new Date(mediaAsset.createdAt).getTime();
    const abandonedRetentionMs = DEFAULT_ABANDONED_RETENTION_HOURS * 3600 * 1000;
    if (assetAgeMs >= abandonedRetentionMs) {
      return { canDelete: true, reason: 'Abandoned unattached media asset past retention window.' };
    }
    return { canDelete: false, reason: 'Unattached upload within 24h retention grace period.' };
  }

  for (const post of mediaAsset.posts) {
    // 1. Active Post Guard: Block deletion if post or platform posts are active/scheduled/processing
    if (ACTIVE_POST_STATUSES.includes(post.status)) {
      return { canDelete: false, reason: `Associated ContentPost ${post.id} is in active state: ${post.status}.` };
    }

    if (!post.platformPosts || post.platformPosts.length === 0) {
      return { canDelete: false, reason: `Associated ContentPost ${post.id} has no platform posts configured.` };
    }

    for (const pPost of post.platformPosts) {
      if (ACTIVE_POST_STATUSES.includes(pPost.status)) {
        return {
          canDelete: false,
          reason: `Associated PlatformPost ${pPost.id} (${pPost.platform}) is in active state: ${pPost.status}.`,
        };
      }

      // Resumable upload check: if metadata contains active chunked upload session URLs, do not delete media
      if (
        pPost.metadata &&
        (pPost.metadata.includes('youtubeUploadUrl') || pPost.metadata.includes('uploadUrl')) &&
        pPost.status !== 'PUBLISHED'
      ) {
        return {
          canDelete: false,
          reason: `Associated PlatformPost ${pPost.id} (${pPost.platform}) has an active resumable upload session in progress.`,
        };
      }

      // If a platform post failed, check retention window to allow creator retries
      if (pPost.status === 'FAILED') {
        const postAgeMs = now - new Date(post.updatedAt).getTime();
        if (postAgeMs < failedRetentionMs) {
          return {
            canDelete: false,
            reason: `Associated PlatformPost ${pPost.id} failed recently (${pPost.errorMessage || 'FAILED'}). Within ${options?.failedRetentionHours || DEFAULT_FAILED_RETENTION_HOURS}h retry retention window.`,
          };
        }
      }
    }
  }

  return { canDelete: true, reason: 'All associated platform target posts have confirmed terminal completion and passed retention.' };
}

/**
 * Safely clean up an R2 media asset file after verifying eligibility and workspace tenant boundary
 */
export async function safeCleanupMediaAsset(
  mediaAssetId: string,
  workspaceId: string,
  options?: {
    failedRetentionHours?: number;
    deleteR2Fn?: (objectKey: string, workspaceId: string) => Promise<{ success: boolean; error?: string }>;
  }
): Promise<CleanupResult> {
  const mediaAsset = await prisma.mediaAsset.findUnique({
    where: { id: mediaAssetId },
  });

  if (!mediaAsset) {
    return { mediaAssetId, success: false, action: 'SKIPPED', reason: 'MediaAsset not found' };
  }

  // Enforce tenant workspace ownership on database record
  if (mediaAsset.workspaceId !== workspaceId) {
    const err = `Security Error: Workspace mismatch. Asset belongs to ${mediaAsset.workspaceId}, requested by ${workspaceId}`;
    console.error(`[R2 Cleanup Guard] ${err}`);
    return { mediaAssetId, success: false, action: 'SKIPPED', reason: err };
  }

  if (!mediaAsset.url || mediaAsset.url.startsWith('archived://') || mediaAsset.url.startsWith('archived_pending://')) {
    return { mediaAssetId, success: true, action: 'SKIPPED', reason: 'MediaAsset already cleaned up or pending claim.' };
  }

  const check = await canDeleteMediaAsset(mediaAssetId, options);
  if (!check.canDelete) {
    return { mediaAssetId, success: true, action: 'SKIPPED', reason: check.reason };
  }

  const objectKey = extractObjectKey(mediaAsset.url);
  if (!objectKey) {
    return { mediaAssetId, success: true, action: 'SKIPPED', reason: 'Local file or non-R2 URL' };
  }

  // Idempotent atomic claim to prevent concurrent worker duplicate execution:
  // Transition URL to archived_pending://${objectKey} in the database
  const claimResult = await prisma.mediaAsset.updateMany({
    where: {
      id: mediaAssetId,
      workspaceId,
      NOT: [
        { url: { startsWith: 'archived://' } },
        { url: { startsWith: 'archived_pending://' } },
      ],
    },
    data: {
      url: `archived_pending://${objectKey}`,
    },
  });

  if (claimResult.count === 0) {
    return { mediaAssetId, success: true, action: 'SKIPPED', reason: 'MediaAsset already cleaned up or claimed by concurrent worker' };
  }

  // Anti-Race Verification: Re-verify that NO active post was committed right before or during claim
  const postClaimCheck = await canDeleteMediaAsset(mediaAssetId, options);
  if (!postClaimCheck.canDelete) {
    // A new post was committed! Rollback URL to original active objectKey
    await prisma.mediaAsset
      .update({
        where: { id: mediaAssetId },
        data: { url: objectKey },
      })
      .catch(() => {});

    return {
      mediaAssetId,
      success: true,
      action: 'SKIPPED',
      reason: `Race prevented: Active post committed during claim (${postClaimCheck.reason})`,
    };
  }

  const deleteFn = options?.deleteR2Fn || r2Storage.deleteR2Object;
  const deleteResult = await deleteFn(objectKey, workspaceId);

  if (deleteResult.success) {
    // Permanently mark as archived://${objectKey}
    try {
      await prisma.mediaAsset.update({
        where: { id: mediaAssetId },
        data: { url: `archived://${objectKey}` },
      });

      // Record activity audit log in database
      await prisma.activityLog.create({
        data: {
          workspaceId,
          action: 'R2_MEDIA_AUTO_CLEANUP',
          details: `Automatically cleaned up private R2 video object key: ${objectKey}`,
          metadata: JSON.stringify({ mediaAssetId, objectKey }),
        },
      });
    } catch (dbErr) {
      console.error(
        `[R2 Cleanup Guard] Failed to record archived status or activity log for asset ${mediaAssetId}:`,
        dbErr
      );
    }

    return { mediaAssetId, success: true, action: 'DELETED', reason: check.reason };
  } else {
    // R2 deletion failed: mark as archived_retry://${objectKey}
    // This blocks user reuse while allowing scheduled cleanup worker to retry deletion
    await prisma.mediaAsset
      .update({
        where: { id: mediaAssetId },
        data: { url: `archived_retry://${objectKey}` },
      })
      .catch(() => {});

    console.error(`[R2 Cleanup Guard] R2 deletion failed for asset ${mediaAssetId} (key: ${objectKey}):`, deleteResult.error);
    return { mediaAssetId, success: false, action: 'FAILED', reason: deleteResult.error || 'R2 delete operation failed' };
  }
}

/**
 * Scheduled maintenance worker that processes media asset cleanup for completed, abandoned, or expired posts.
 * Employs targeted candidate pre-filtering and a bounded scanning window to guarantee progress
 * even if some assets are permanently blocked (e.g. drafts or active posts).
 */
export async function processScheduledMediaCleanup(options?: {
  failedRetentionHours?: number;
  abandonedRetentionHours?: number;
  batchSize?: number;
  scanLimit?: number;
  deleteR2Fn?: (objectKey: string, workspaceId: string) => Promise<{ success: boolean; error?: string }>;
}) {
  const batchLimit = Math.min(options?.batchSize ?? 3, 5); // Target deletions per batch (capped to 5)
  const scanLimit = Math.min(options?.scanLimit ?? Math.max(batchLimit * 4, 15), 25); // Max candidate records to inspect
  const abandonedRetentionHours = options?.abandonedRetentionHours ?? DEFAULT_ABANDONED_RETENTION_HOURS;
  const unattachedCutoff = new Date(Date.now() - abandonedRetentionHours * 3600 * 1000);

  // High-precision candidate query: pre-filter for assets that are either:
  // 1. Unattached uploads older than the retention cutoff (24h)
  // 2. Assets where all associated posts have non-active statuses AND configured non-active platform posts
  const candidateWhere = {
    NOT: [
      { url: { startsWith: 'archived://' } },
      { url: { startsWith: 'archived_pending://' } },
    ],
    OR: [
      {
        posts: { none: {} },
        createdAt: { lte: unattachedCutoff },
      },
      {
        posts: {
          some: {},
          every: {
            status: { notIn: ACTIVE_POST_STATUSES },
            platformPosts: {
              some: {},
              every: {
                status: { notIn: ACTIVE_POST_STATUSES },
              },
            },
          },
        },
      },
    ],
  };

  let assets = await prisma.mediaAsset.findMany({
    where: candidateWhere,
    take: scanLimit,
    orderBy: { createdAt: 'asc' },
  });

  // Resilient fallback: if the targeted filter returns 0 candidates, scan a bounded window
  // of general unarchived assets to ensure no edge-case candidate is ever left behind
  if (assets.length === 0) {
    assets = await prisma.mediaAsset.findMany({
      where: {
        NOT: [
          { url: { startsWith: 'archived://' } },
          { url: { startsWith: 'archived_pending://' } },
        ],
      },
      take: scanLimit,
      orderBy: { createdAt: 'asc' },
    });
  }

  const results: CleanupResult[] = [];
  let deletedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const asset of assets) {
    // Break early once target deletion quota is reached to conserve subrequests
    if (deletedCount >= batchLimit) {
      break;
    }

    const result = await safeCleanupMediaAsset(asset.id, asset.workspaceId, options);
    results.push(result);

    if (result.action === 'DELETED') {
      deletedCount++;
    } else if (result.action === 'SKIPPED') {
      skippedCount++;
    } else if (result.action === 'FAILED') {
      failedCount++;
    }
  }

  return {
    scannedCount: results.length,
    candidatesFound: assets.length,
    deletedCount,
    skippedCount,
    failedCount,
    results,
  };
}
