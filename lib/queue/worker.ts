import prisma from '../prisma';
import { PublishingEngine } from './publisher';
import { processScheduledMediaCleanup } from '../storage/r2-cleanup';

/**
 * Worker that checks for scheduled posts that are due and triggers publishing.
 * Employs atomic database job claiming so concurrent workers cannot process the same post twice.
 * Also executes periodic background R2 media asset cleanup for completed/abandoned uploads.
 */
export async function processDueScheduledPosts() {
  const now = new Date();
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
  
  console.log(`\n[SCHEDULER TRIGGER] UTC: ${now.toISOString()}`);

  // Safe Overdue-Post Policy:
  // Automatically scheduled posts are only processed if their scheduled time falls within a bounded
  // recent window (default: past 30 minutes). Posts older than 30 minutes in the past are considered
  // OVERDUE and are safely SKIPPED from automated publishing to prevent accidental burst-posting
  // after system pauses, maintenance, or delays.
  // Overdue posts can only be published via explicit user action ("Publish Now") or rescheduling.
  const overdueGraceMinutes = parseInt(process.env.SCHEDULED_GRACE_MINUTES || '30', 10);
  const allowOverdueAutoPublish = process.env.ALLOW_OVERDUE_AUTO_PUBLISH === 'true';
  const recentWindowStart = new Date(now.getTime() - overdueGraceMinutes * 60 * 1000);

  // 1. Find candidate posts:
  // - SCHEDULED posts where scheduledFor is within [recentWindowStart, now] (or <= now if explicitly enabled)
  // - RETRYING posts where retry scheduled time / updatedAt <= now
  // - Self-heal: PROCESSING posts stuck without updates for > 5 minutes
  const dueCandidates = await prisma.contentPost.findMany({
    where: {
      OR: [
        {
          status: 'SCHEDULED',
          scheduledFor: allowOverdueAutoPublish
            ? { lte: now }
            : { gte: recentWindowStart, lte: now },
        },
        {
          status: 'RETRYING',
          scheduledFor: {
            lte: now,
          },
        },
        {
          status: { in: ['PARTIALLY_FAILED', 'FAILED'] },
          platformPosts: {
            some: {
              status: { in: ['PROCESSING', 'RETRYING'] },
              // Chunked resumable uploads (e.g. YouTube chunk continuation) store uploadUrl in metadata.
              // Async container platforms (Instagram, TikTok) are reconciled via reconcileProcessingPosts()
              // and must NOT trigger whole-post candidate re-execution.
              OR: [
                { metadata: { contains: 'uploadUrl' } },
                { metadata: { contains: 'youtubeUploadUrl' } },
              ],
            },
          },
          updatedAt: {
            lte: new Date(now.getTime() - 15 * 1000),
          },
        },
        {
          status: 'PROCESSING',
          platformPosts: {
            some: {
              status: 'PROCESSING',
            },
          },
          updatedAt: {
            lte: new Date(now.getTime() - 15 * 1000),
          },
        },
        {
          status: 'PROCESSING',
          updatedAt: {
            lte: fiveMinutesAgo,
          },
        },
      ],
    },
    select: {
      id: true,
      status: true,
      scheduledFor: true,
      timezone: true,
      updatedAt: true,
    },
    take: 1,
  });

  let overdueCount = 0;
  if (!allowOverdueAutoPublish) {
    overdueCount = await prisma.contentPost.count({
      where: {
        status: 'SCHEDULED',
        scheduledFor: { lt: recentWindowStart },
      },
    });
    if (overdueCount > 0) {
      console.log(`[Queue Worker] Safely skipped ${overdueCount} overdue scheduled post(s) (scheduled > ${overdueGraceMinutes}m ago) per safe overdue-post policy.`);
    }
  }

  if (dueCandidates.length === 0) {
    console.log(`[Queue Worker] No due posts found matching status='SCHEDULED', due 'RETRYING', or stuck 'PROCESSING' as of ${now.toISOString()}`);
  }

  const results = [];
  let claimedCount = 0;

  const workerStartTime = Date.now();
  const MAX_WORKER_TIME_MS = 14000;

  for (const candidate of dueCandidates) {
    if (Date.now() - workerStartTime > MAX_WORKER_TIME_MS) {
      console.log(`[Queue Worker] Safe execution time threshold reached (${Date.now() - workerStartTime}ms). Deferring to next cron cycle.`);
      break;
    }
    console.log(`\n[SCHEDULER CANDIDATE] ID: ${candidate.id}`);
    console.log(`CURRENT STATUS: ${candidate.status}`);
    console.log(`SCHEDULED AT: ${candidate.scheduledFor ? candidate.scheduledFor.toISOString() : 'null'}`);
    console.log(`CURRENT UTC: ${now.toISOString()}`);
    console.log(`TIMEZONE: ${candidate.timezone || 'UTC'}`);

    // 2. Atomically claim the job
    let claimResult = { count: 0 };
    if (candidate.status === 'SCHEDULED') {
      claimResult = await prisma.contentPost.updateMany({
        where: { id: candidate.id, status: 'SCHEDULED' },
        data: { status: 'PROCESSING', updatedAt: now },
      });
    } else if (candidate.status === 'RETRYING') {
      claimResult = await prisma.contentPost.updateMany({
        where: { id: candidate.id, status: 'RETRYING' },
        data: { status: 'PROCESSING', updatedAt: now },
      });
    } else if (candidate.status === 'PARTIALLY_FAILED' || candidate.status === 'FAILED') {
      claimResult = await prisma.contentPost.updateMany({
        where: {
          id: candidate.id,
          status: candidate.status,
          updatedAt: { lte: new Date(now.getTime() - 15 * 1000) },
        },
        data: { status: 'PROCESSING', updatedAt: now },
      });
    } else if (candidate.status === 'PROCESSING') {
      // Re-claim post atomically (either stuck > 5m or chunk continuation > 15s)
      claimResult = await prisma.contentPost.updateMany({
        where: {
          id: candidate.id,
          status: 'PROCESSING',
          updatedAt: { lte: new Date(now.getTime() - 15 * 1000) },
        },
        data: { updatedAt: now },
      });
    }

    if (claimResult.count === 0) {
      console.log(`CLAIM RESULT: skipped (already claimed by concurrent worker)`);
      continue;
    }

    console.log(`CLAIM RESULT: claimed successfully`);
    claimedCount++;

    try {
      const result = await PublishingEngine.publishContentPost(candidate.id);
      
      const success = result && result.overallStatus && result.overallStatus !== 'FAILED';
      console.log(`PUBLISH RESULT: ${success ? 'success' : 'failure'} (${result?.overallStatus})`);
      
      if (!success) {
        console.log(`ERROR DETAILS:`, JSON.stringify(result, null, 2));
      }
      
      results.push(result);
    } catch (err: any) {
      console.log(`PUBLISH RESULT: failure (unhandled exception)`);
      console.log(`ERROR:`, err?.message || err);
      
      // Fallback transition: check if post had partial successes
      const checkPost = await prisma.contentPost.findUnique({
        where: { id: candidate.id },
        include: { platformPosts: { select: { status: true } } },
      }).catch(() => null);

      const hasPublished = checkPost?.platformPosts.some((p: any) => p.status === 'PUBLISHED');
      const fallbackStatus = hasPublished ? 'PARTIALLY_FAILED' : 'FAILED';

      await prisma.contentPost.updateMany({
        where: { id: candidate.id, status: 'PROCESSING' },
        data: { status: fallbackStatus, updatedAt: new Date() },
      }).catch(() => {});
    }
  }

  // 3. Maintenance trigger: process background reconciliation and media asset cleanup
  console.log('[RECONCILE] Starting automatic reconciliation for PROCESSING posts...');
  await PublishingEngine.reconcileProcessingPosts();

  let cleanupSummary = null;
  try {
    cleanupSummary = await processScheduledMediaCleanup({ batchSize: 3, scanLimit: 15 });
    if (cleanupSummary.deletedCount > 0) {
      console.log(`[Queue Worker] Maintenance R2 cleanup deleted ${cleanupSummary.deletedCount} asset(s) (scanned ${cleanupSummary.scannedCount}).`);
    }
  } catch (cleanupErr) {
    console.error('[Queue Worker] Non-critical error during maintenance media cleanup:', cleanupErr);
  }

  return {
    processedCount: claimedCount,
    overdueSkippedCount: overdueCount,
    results,
    cleanupSummary,
  };
}
