import prisma from '../prisma';
import { platformRegistry, SocialPlatformType } from '../../integrations';
import { decryptToken, encryptToken } from '../crypto';
import { assertWorkspaceActive } from '../billing';
import { resolveMediaAccessUrl } from '../storage/r2';
import { safeCleanupMediaAsset } from '../storage/r2-cleanup';
import { refreshTikTokToken } from '../tiktok-oauth';
import { getEnv } from '../env';
import {
  assertMetaAccountTokenUsable,
  isLikelyMetaTokenError,
  isMetaPlatform,
  markMetaAccountNeedsReconnection,
} from '../meta-token-service';

export interface PublishExecutionResult {
  contentPostId: string;
  overallStatus: 'PUBLISHED' | 'INBOX_DRAFT' | 'SIMULATED' | 'PROCESSING' | 'PARTIALLY_FAILED' | 'FAILED' | 'RETRYING';
  platformResults: Array<{
    platformPostId: string;
    platform: string;
    status: string;
    statusMessage?: string;
    externalPostUrl?: string;
    errorMessage?: string;
  }>;
}

export function isRetryablePublishError(errorCode?: string | null, errorMessage?: string | null): boolean {
  if (!errorCode && !errorMessage) return false;
  const code = (errorCode || '').toUpperCase();
  const msg = (errorMessage || '').toLowerCase();

  // Explicit transient rate limits (checked first to prevent rate-limit HTTP 400s from being misclassified as fatal)
  if (
    code.includes('RATE_LIMIT') ||
    code.includes('META_4') ||
    code.includes('META_17') ||
    code.includes('META_32') ||
    code.includes('META_341') ||
    code.includes('META_613') ||
    msg.includes('rate limit') ||
    msg.includes('request limit') ||
    msg.includes('request limit reached') ||
    msg.includes('application request limit') ||
    msg.includes('calls to this api have exceeded')
  ) {
    return true;
  }

  // Fatal non-retryable errors
  if (
    code.includes('TOKEN_EXPIRED') ||
    code.includes('UNAUTHORIZED') ||
    code.includes('PERMISSION') ||
    code.includes('INVALID_OAUTH') ||
    code.includes('IG_MEDIA_REQUIRED') ||
    code.includes('URL_OWNERSHIP') ||
    code.includes('PRIVACY_NOT_ALLOWED') ||
    code.includes('MEDIA_BUFFER') ||
    code.includes('INVALID_PARAMS') ||
    code.includes('CHUNK_SIZE') ||
    code.includes('INVALID_ARGUMENT') ||
    code.includes('BAD_REQUEST') ||
    msg.includes('expired') ||
    msg.includes('reconnect') ||
    msg.includes('permission') ||
    msg.includes('not authorized') ||
    msg.includes('does not have permission') ||
    msg.includes('ownership') ||
    msg.includes('unverified') ||
    msg.includes('privacy') ||
    msg.includes('invalid_params') ||
    msg.includes('chunk size') ||
    msg.includes('chunk_size') ||
    msg.includes('invalid parameter') ||
    msg.includes('the chunk size is invalid') ||
    msg.includes('bad request')
  ) {
    return false;
  }

  // Explicit transient retryable errors
  if (
    code.includes('RATE_LIMIT') ||
    code.includes('TIMEOUT') ||
    code.includes('SERVER_ERROR') ||
    code.includes('NETWORK') ||
    msg.includes('rate limit') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed') ||
    msg.includes('temporarily') ||
    msg.includes('please try again') ||
    msg.includes('an unexpected error') ||
    msg.includes('reduce the amount of data')
  ) {
    return true;
  }

  return true;
}

export class PublishingEngine {
  /**
   * Execute publishing for all platform targets in a ContentPost
   */
  static async reconcileProcessingPosts(): Promise<void> {
    try {
      // Find PlatformPosts stuck in PROCESSING for more than 1 minute
      const oneMinuteAgo = new Date(Date.now() - 60000);
      const stuckPlatforms = await prisma.platformPost.findMany({
        where: {
          status: 'PROCESSING',
          updatedAt: { lte: oneMinuteAgo },
          externalPostId: { not: null },
        },
        include: {
          socialAccount: { include: { token: true } },
          contentPost: {
            include: {
              platformPosts: true,
            },
          },
        },
      });

      for (const pPost of stuckPlatforms) {
        if (!pPost.externalPostId || pPost.socialAccount.isMock) continue;

        console.log(`[RECONCILE] Checking existing container: ${pPost.externalPostId}`);

        let newChildStatus = pPost.status;

        if (pPost.platform === 'INSTAGRAM') {
          try {
            const rawToken = pPost.socialAccount.token?.accessToken || '';
            const accessToken = decryptToken(rawToken);

            const apiBase = accessToken.startsWith('EAA')
              ? 'https://graph.facebook.com/v21.0'
              : 'https://graph.instagram.com/v23.0';

            const statusUrl = `${apiBase}/${pPost.externalPostId}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`;
            const statusRes = await fetch(statusUrl);
            const statusData = await statusRes.json().catch(() => ({}));

            const isStatusRateLimit =
              statusData?.error?.code === 4 ||
              statusData?.error?.code === 17 ||
              statusData?.error?.code === 32 ||
              statusData?.error?.message?.toLowerCase().includes('request limit');

            if (isStatusRateLimit) {
              console.warn(`[RECONCILE] Meta rate limit detected while polling container ${pPost.externalPostId}. Applying 15-minute cooling backoff.`);
              await prisma.platformPost.update({
                where: { id: pPost.id },
                data: {
                  updatedAt: new Date(Date.now() + 15 * 60 * 1000),
                  errorMessage: 'Meta rate limit backoff active (15m)',
                },
              });
              continue;
            }

            console.log(`[RECONCILE] Container ${pPost.externalPostId} status: ${statusData.status_code || 'UNKNOWN'}`);

            if (statusData.status_code === 'FINISHED' || statusData.status_code === 'PUBLISHED') {
              const publishUrl = `${apiBase}/${pPost.socialAccount.platformAccountId}/media_publish`;
              const pubRes = await fetch(publishUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ creation_id: pPost.externalPostId, access_token: accessToken }),
              });
              const pubData = await pubRes.json().catch(() => ({}));

              const pubErrMsg = (pubData.error?.message || '').toLowerCase();
              const isAlreadyPublished =
                pubErrMsg.includes('already been published') ||
                pubErrMsg.includes('already published') ||
                pubData.error?.error_subcode === 2207027;

              if ((pubRes.ok && pubData.id) || isAlreadyPublished) {
                const publishedMediaId = pubData.id || pPost.externalPostId;
                newChildStatus = 'PUBLISHED';
                let permalink = '';
                try {
                  const permalinkUrl = `${apiBase}/${publishedMediaId}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`;
                  const metaRes = await fetch(permalinkUrl);
                  const metaData = await metaRes.json();
                  if (metaData && metaData.permalink) {
                    permalink = metaData.permalink;
                  }
                } catch (err) {
                  console.error('[RECONCILE] Failed to fetch permalink:', err);
                }

                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: {
                    status: 'PUBLISHED',
                    externalPostId: publishedMediaId,
                    externalPostUrl: permalink || undefined,
                    errorMessage: null,
                    updatedAt: new Date(),
                  },
                });
                console.log(`[RECONCILE] Final status: PUBLISHED (Media ID: ${publishedMediaId})`);
              } else {
                const isPubRateLimit =
                  pubData?.error?.code === 4 ||
                  pubData?.error?.code === 17 ||
                  pubData?.error?.code === 32 ||
                  pubErrMsg.includes('request limit');

                if (isPubRateLimit) {
                  console.warn(`[RECONCILE] Meta rate limit on media_publish for container ${pPost.externalPostId}. Deferring with 15m backoff.`);
                  await prisma.platformPost.update({
                    where: { id: pPost.id },
                    data: {
                      updatedAt: new Date(Date.now() + 15 * 60 * 1000),
                      errorMessage: 'Meta rate limit backoff active on media_publish (15m)',
                    },
                  });
                } else {
                  newChildStatus = 'FAILED';
                  await prisma.platformPost.update({
                    where: { id: pPost.id },
                    data: { status: 'FAILED', errorMessage: pubData.error?.message || 'media_publish failed', updatedAt: new Date() },
                  });
                  console.log(`[RECONCILE] Final DB status: FAILED`);
                }
              }
            } else if (statusData.status_code === 'ERROR' || statusData.status_code === 'EXPIRED') {
              console.log(`[RECONCILE] Action taken: Marked FAILED`);
              newChildStatus = 'FAILED';
              await prisma.platformPost.update({
                where: { id: pPost.id },
                data: { status: 'FAILED', errorMessage: 'Instagram video processing failed', updatedAt: new Date() },
              });
              console.log(`[RECONCILE] Final DB status: FAILED`);
            } else {
              // Video still transcoding: advance updatedAt so reconcile does not poll again for at least 60 seconds
              await prisma.platformPost.update({
                where: { id: pPost.id },
                data: { updatedAt: new Date() },
              });
              console.log(`[RECONCILE] media_publish executed: false (container still transcoding)`);
            }
          } catch (err: any) {
            console.error(`[RECONCILE] Error querying Meta API:`, err);
          }
        } else if (pPost.platform === 'YOUTUBE') {
          try {
            console.log(`[RECONCILE] Checking YouTube Video ${pPost.externalPostId}...`);
            const rawToken = pPost.socialAccount.token?.accessToken || '';
            const accessToken = decryptToken(rawToken);
            
            const ytUrl = `https://youtube.googleapis.com/youtube/v3/videos?part=status,player&id=${pPost.externalPostId}`;
            const ytRes = await fetch(ytUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
            const ytData = await ytRes.json().catch(() => ({}));

            if (ytRes.ok && ytData.items && ytData.items.length > 0) {
              const video = ytData.items[0];
              const uploadStatus = video.status?.uploadStatus;
              
              console.log(`[RECONCILE] YouTube uploadStatus: ${uploadStatus}`);
              
              if (uploadStatus === 'processed' || uploadStatus === 'uploaded') {
                newChildStatus = 'PUBLISHED';
                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: {
                    status: 'PUBLISHED',
                    errorMessage: null,
                    externalPostUrl: `https://www.youtube.com/watch?v=${pPost.externalPostId}`
                  }
                });
                console.log(`[RECONCILE] Final status: PUBLISHED`);
              } else if (uploadStatus === 'rejected' || uploadStatus === 'failed') {
                newChildStatus = 'FAILED';
                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: {
                    status: 'FAILED',
                    errorMessage: `YouTube processing failed: ${video.status?.failureReason || uploadStatus}`
                  }
                });
                console.log(`[RECONCILE] Final status: FAILED`);
              }
            } else if (!ytRes.ok) {
               console.error('[RECONCILE] YouTube API error:', ytData);
            }
          } catch(err) {
            console.error(`[RECONCILE] Error querying YouTube API:`, err);
          }
        } else if (pPost.platform === 'TIKTOK') {
          try {
            console.log(`[RECONCILE] Checking TikTok Video ${pPost.externalPostId}...`);
            const rawToken = pPost.socialAccount.token?.accessToken || '';
            const rawRefreshToken = pPost.socialAccount.token?.refreshToken || '';
            let accessToken = decryptToken(rawToken);

            // Auto-refresh token if needed before reconciliation query
            const tokenRecord = pPost.socialAccount.token;
            if (tokenRecord && tokenRecord.expiresAt && new Date(tokenRecord.expiresAt).getTime() <= Date.now() + 5 * 60 * 1000) {
              if (rawRefreshToken) {
                try {
                  const decryptedRefresh = decryptToken(rawRefreshToken);
                  const refreshRes = await refreshTikTokToken(decryptedRefresh);
                  if (refreshRes?.accessToken) {
                    accessToken = refreshRes.accessToken;
                    const newEncryptedAccess = encryptToken(refreshRes.accessToken);
                    const newEncryptedRefresh = refreshRes.refreshToken ? encryptToken(refreshRes.refreshToken) : rawRefreshToken;
                    const newExpiresAt = new Date(Date.now() + (refreshRes.expiresIn || 86400) * 1000);
                    await prisma.oAuthToken.update({
                      where: { id: tokenRecord.id },
                      data: { accessToken: newEncryptedAccess, refreshToken: newEncryptedRefresh, expiresAt: newExpiresAt },
                    });
                    await prisma.socialAccount.update({
                      where: { id: pPost.socialAccountId },
                      data: { status: 'CONNECTED' },
                    });
                  }
                } catch (refreshErr) {
                  console.error('[RECONCILE] TikTok token refresh failed during reconciliation:', refreshErr);
                }
              }
            }

            const statusRes = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ publish_id: pPost.externalPostId }),
            });

            const statusData = await statusRes.json().catch(() => ({}));
            const pollStatus = statusData.data?.status;
            const publicPostId =
              statusData.data?.public_post_id ||
              (Array.isArray(statusData.data?.public_post_ids) ? statusData.data?.public_post_ids[0] : null) ||
              statusData.data?.video_id;

            console.log(`[RECONCILE] TikTok publish_id ${pPost.externalPostId} status: ${pollStatus || 'UNKNOWN'}`);

            if (
              pollStatus === 'PUBLISH_COMPLETE' ||
              pollStatus === 'SUCCESS' ||
              pollStatus === 'PUBLISHED'
            ) {
              newChildStatus = 'PUBLISHED';
              const username = pPost.socialAccount?.username
                ? `@${pPost.socialAccount.username.replace(/^@/, '')}`
                : '@creator';
              const postUrl = publicPostId
                ? `https://www.tiktok.com/${username}/video/${publicPostId}`
                : pPost.externalPostUrl || `https://www.tiktok.com/${username}`;
              await prisma.platformPost.update({
                where: { id: pPost.id },
                data: {
                  status: 'PUBLISHED',
                  externalPostUrl: postUrl,
                  errorMessage: null,
                },
              });
              console.log(`[RECONCILE] Final TikTok status: PUBLISHED`);
            } else if (pollStatus === 'SEND_TO_USER_INBOX') {
              newChildStatus = 'INBOX_DRAFT';
              await prisma.platformPost.update({
                where: { id: pPost.id },
                data: {
                  status: 'INBOX_DRAFT',
                  errorMessage: 'Sent to TikTok Creator Inbox (Draft upload)',
                },
              });
              console.log(`[RECONCILE] Final TikTok status: INBOX_DRAFT`);
            } else if (pollStatus === 'FAILED') {
              newChildStatus = 'FAILED';
              await prisma.platformPost.update({
                where: { id: pPost.id },
                data: {
                  status: 'FAILED',
                  errorMessage: statusData.data?.fail_reason || 'TikTok video processing failed on TikTok servers',
                },
              });
              console.log(`[RECONCILE] Final TikTok status: FAILED`);
            } else {
              console.log(`[RECONCILE] TikTok video still processing (${pollStatus || 'UNKNOWN'}). Keeping PROCESSING.`);
            }
          } catch (err: any) {
            console.error(`[RECONCILE] Error querying TikTok API:`, err);
          }
        }

        // If the child status changed, we must re-evaluate the parent ContentPost status
        if (newChildStatus !== pPost.status) {
          // Re-fetch platform posts to get latest statuses
          const updatedPlatformPosts = await prisma.platformPost.findMany({
            where: { contentPostId: pPost.contentPostId },
          });

          let publishedCount = 0;
          let inboxDraftCount = 0;
          let processingCount = 0;
          let failCount = 0;

          for (const p of updatedPlatformPosts) {
            if (p.status === 'PUBLISHED') publishedCount++;
            else if (p.status === 'INBOX_DRAFT') inboxDraftCount++;
            else if (p.status === 'PROCESSING') processingCount++;
            else if (p.status === 'FAILED') failCount++;
          }

          let finalStatus = pPost.contentPost.status;
          if (publishedCount === updatedPlatformPosts.length && publishedCount > 0) {
            finalStatus = 'PUBLISHED';
          } else if (inboxDraftCount === updatedPlatformPosts.length && inboxDraftCount > 0) {
            finalStatus = 'INBOX_DRAFT';
          } else if (
            publishedCount + inboxDraftCount === updatedPlatformPosts.length &&
            (publishedCount > 0 || inboxDraftCount > 0)
          ) {
            finalStatus = publishedCount > 0 ? 'PUBLISHED' : 'INBOX_DRAFT';
          } else if (failCount === updatedPlatformPosts.length && failCount > 0) {
            finalStatus = 'FAILED';
          } else if (processingCount > 0 && failCount === 0) {
            finalStatus = 'PROCESSING';
          } else if (failCount > 0) {
            finalStatus = 'PARTIALLY_FAILED';
          }

          if (finalStatus !== pPost.contentPost.status) {
            await prisma.contentPost.update({
              where: { id: pPost.contentPostId },
              data: {
                status: finalStatus,
                publishedAt: (finalStatus === 'PUBLISHED' || publishedCount > 0 || inboxDraftCount > 0)
                  ? (pPost.contentPost.publishedAt || new Date())
                  : pPost.contentPost.publishedAt,
              },
            });
            console.log(`[RECONCILE] Parent ContentPost ${pPost.contentPostId} updated to ${finalStatus}`);
          }
        }
      }
    } catch (error) {
      console.error('[RECONCILE] Error during reconciliation:', error);
    }
  }


  static async publishContentPost(
    contentPostId: string,
    preloadedPost?: any
  ): Promise<PublishExecutionResult> {
    const post = preloadedPost || (await prisma.contentPost.findUnique({
      where: { id: contentPostId },
      include: {
        mediaAsset: true,
        user: {
          select: {
            id: true,
            email: true,
            systemRole: true,
          },
        },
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
    }));

    if (!post) {
      throw new Error(`ContentPost not found: ${contentPostId}`);
    }

    // Skip redundant workspace assertion if already verified by caller
    if (!preloadedPost) {
      await assertWorkspaceActive(post.workspaceId);
    }

    // Mark ContentPost as PROCESSING if not already PROCESSING
    if (post.status !== 'PROCESSING') {
      await prisma.contentPost.update({
        where: { id: contentPostId },
        data: { status: 'PROCESSING' },
      });
      post.status = 'PROCESSING';
    }

    const platformResults: PublishExecutionResult['platformResults'] = [];
    let successCount = 0;
    let inboxDraftCount = 0;
    let processingCount = 0;
    let failCount = 0;
    let retryingCount = 0;
    let simulatedCount = 0;

    for (const pPost of post.platformPosts) {
      // 1. Fetch fresh record from DB to prevent concurrent worker duplicate execution
      const freshPPost = await prisma.platformPost.findUnique({
        where: { id: pPost.id },
      });
      const currentPlatformPost = freshPPost || pPost;

      // 2. Idempotency Guard: if this platform post is ALREADY published or in inbox draft, do not re-publish!
      if (currentPlatformPost.status === 'PUBLISHED' && currentPlatformPost.externalPostId) {
        console.log(`[PublishingEngine] PlatformPost ${currentPlatformPost.id} (${currentPlatformPost.platform}) is ALREADY PUBLISHED (${currentPlatformPost.externalPostId}). Skipping duplicate post.`);
        successCount++;
        platformResults.push({
          platformPostId: currentPlatformPost.id,
          platform: currentPlatformPost.platform,
          status: 'PUBLISHED',
          externalPostUrl: currentPlatformPost.externalPostUrl || undefined,
        });
        continue;
      }

      if (currentPlatformPost.status === 'INBOX_DRAFT' && currentPlatformPost.externalPostId) {
        console.log(`[PublishingEngine] PlatformPost ${currentPlatformPost.id} (${currentPlatformPost.platform}) is ALREADY INBOX_DRAFT (${currentPlatformPost.externalPostId}). Skipping duplicate post.`);
        inboxDraftCount++;
        platformResults.push({
          platformPostId: currentPlatformPost.id,
          platform: currentPlatformPost.platform,
          status: 'INBOX_DRAFT',
          externalPostUrl: currentPlatformPost.externalPostUrl || undefined,
        });
        continue;
      }

      // If already FAILED (e.g. TikTok privacy validation), preserve failure and never re-attempt automatically
      if (currentPlatformPost.status === 'FAILED') {
        console.log(`[PublishingEngine] PlatformPost ${currentPlatformPost.id} (${currentPlatformPost.platform}) is in FAILED state. Preserving failure record.`);
        failCount++;
        platformResults.push({
          platformPostId: currentPlatformPost.id,
          platform: currentPlatformPost.platform,
          status: 'FAILED',
          errorMessage: currentPlatformPost.errorMessage || undefined,
        });
        continue;
      }

      // 3. Concurrency Protection & Atomic Claim Guard
      const now = new Date();
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000); // 10-minute safe stale-lock threshold
      let hasLock = false;

      if (currentPlatformPost.status === 'PROCESSING') {
        if (currentPlatformPost.externalPostId) {
          // Status verification / reconciliation path: externalPostId is already present.
          // Adapter will ONLY query status, never re-initializing or re-uploading.
          // Atomically claim the status verification attempt:
          const checkClaim = await prisma.platformPost.updateMany({
            where: {
              id: currentPlatformPost.id,
              status: 'PROCESSING',
              externalPostId: { not: null },
              updatedAt: { lte: new Date(Date.now() - 15 * 1000) }, // allow reconciliation after 15s
            },
            data: { updatedAt: now },
          });
          hasLock = checkClaim.count > 0;
        } else {
          // externalPostId is null and status is PROCESSING.
          // Check if this post has an active resumable session in metadata (e.g. YouTube chunked upload)
          const hasResumableSession = Boolean(
            currentPlatformPost.metadata &&
            (currentPlatformPost.metadata.includes('youtubeUploadUrl') || currentPlatformPost.metadata.includes('uploadUrl'))
          );
          // Resumable chunked sessions can be resumed after 15 seconds; unknown long-running operations wait for stale lock threshold (10 minutes)
          const staleThreshold = hasResumableSession
            ? new Date(Date.now() - 15 * 1000)
            : tenMinutesAgo;

          const claimResult = await prisma.platformPost.updateMany({
            where: {
              id: currentPlatformPost.id,
              status: 'PROCESSING',
              externalPostId: null,
              updatedAt: { lte: staleThreshold },
            },
            data: {
              status: 'PROCESSING',
              updatedAt: now,
              errorMessage: null,
            },
          });
          hasLock = claimResult.count > 0;
        }
      } else {
        // First-time or retry publishing (DRAFT, SCHEDULED, QUEUED, RETRYING)
        // Atomically claim this PlatformPost:
        const claimResult = await prisma.platformPost.updateMany({
          where: {
            id: currentPlatformPost.id,
            status: { in: ['DRAFT', 'SCHEDULED', 'QUEUED', 'RETRYING'] },
          },
          data: {
            status: 'PROCESSING',
            updatedAt: now,
            errorMessage: null,
          },
        });
        hasLock = claimResult.count > 0;
      }

      if (!hasLock) {
        console.log(
          `[PublishingEngine] PlatformPost ${currentPlatformPost.id} (${currentPlatformPost.platform}) is actively locked by another worker. Waiting for completion or externalPostId persistence...`
        );

        let latestPost = await prisma.platformPost.findUnique({
          where: { id: currentPlatformPost.id },
        });

        // Wait up to 5 seconds (10 x 500ms) for the active worker to persist publish_id or finish
        for (let waitStep = 0; waitStep < 10; waitStep++) {
          if (!latestPost) break;
          if (latestPost.status === 'PUBLISHED' || latestPost.status === 'INBOX_DRAFT') {
            break;
          }
          if (latestPost.externalPostId) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 500));
          latestPost = await prisma.platformPost.findUnique({
            where: { id: currentPlatformPost.id },
          });
        }

        if (latestPost) {
          if (latestPost.status === 'PUBLISHED') {
            console.log(`[PublishingEngine] Active worker completed PlatformPost ${latestPost.id}: PUBLISHED`);
            successCount++;
            platformResults.push({
              platformPostId: latestPost.id,
              platform: latestPost.platform,
              status: 'PUBLISHED',
              externalPostUrl: latestPost.externalPostUrl || undefined,
            });
            continue;
          }

          if (latestPost.status === 'INBOX_DRAFT') {
            console.log(`[PublishingEngine] Active worker completed PlatformPost ${latestPost.id}: INBOX_DRAFT`);
            inboxDraftCount++;
            platformResults.push({
              platformPostId: latestPost.id,
              platform: latestPost.platform,
              status: 'INBOX_DRAFT',
              externalPostUrl: latestPost.externalPostUrl || undefined,
            });
            continue;
          }

          if (latestPost.externalPostId) {
            console.log(
              `[PublishingEngine] Active worker persisted externalPostId=${latestPost.externalPostId} for PlatformPost ${latestPost.id}. Reusing publish ID without duplicate upload.`
            );
            currentPlatformPost.externalPostId = latestPost.externalPostId;
            currentPlatformPost.status = latestPost.status;
          } else {
            console.log(
              `[PublishingEngine] PlatformPost ${latestPost.id} still in active processing by concurrent worker. Recording PROCESSING without initiating duplicate publish.`
            );
            processingCount++;
            platformResults.push({
              platformPostId: latestPost.id,
              platform: latestPost.platform,
              status: 'PROCESSING',
              statusMessage: 'Currently being published by another worker; status pending completion',
            });
            continue;
          }
        }
      }

      // 4. Find existing PublishingJob or create a new record
      const existingJob = await prisma.publishingJob.findFirst({
        where: { platformPostId: pPost.id },
        orderBy: { createdAt: 'desc' },
      });

      const currentAttempts = existingJob ? existingJob.attempts + 1 : 1;
      const maxAttempts = existingJob?.maxAttempts || 3;

      const job = existingJob
        ? await prisma.publishingJob.update({
            where: { id: existingJob.id },
            data: {
              status: 'PROCESSING',
              attempts: currentAttempts,
              startedAt: new Date(),
              errorMessage: null,
            },
          })
        : await prisma.publishingJob.create({
            data: {
              platformPostId: pPost.id,
              status: 'PROCESSING',
              attempts: 1,
              maxAttempts: 3,
              startedAt: new Date(),
            },
          });

      try {
        const platformType = pPost.platform as SocialPlatformType;
        const adapter = platformRegistry.get(platformType);

        // Defensive fallback: If socialAccount exists but its token relation was not preloaded by caller,
        // safely retrieve the existing OAuthToken from Prisma to ensure guards and adapters have access.
        if (!pPost.socialAccount && pPost.socialAccountId) {
          const loadedAccount = await prisma.socialAccount.findUnique({
            where: { id: pPost.socialAccountId },
            include: { token: true },
          });
          if (loadedAccount) {
            pPost.socialAccount = loadedAccount;
          }
        } else if (pPost.socialAccount && !pPost.socialAccount.token && pPost.socialAccountId) {
          const loadedToken = await prisma.oAuthToken.findUnique({
            where: { socialAccountId: pPost.socialAccountId },
          });
          if (loadedToken) {
            pPost.socialAccount.token = loadedToken;
          }
        }

        await assertMetaAccountTokenUsable(pPost.socialAccount);

        const rawToken = pPost.socialAccount.token?.accessToken || '';
        const decryptedToken = decryptToken(rawToken);

        let finalAccessToken = decryptedToken;

        // Auto-refresh TikTok or YouTube token if near/past expiration or flagged EXPIRED before publishing
        if ((platformType === 'TIKTOK' || platformType === 'YOUTUBE') && pPost.socialAccount.token) {
          const tokenRecord = pPost.socialAccount.token;
          const isNearOrPastExpiry =
            tokenRecord.expiresAt &&
            new Date(tokenRecord.expiresAt).getTime() <= Date.now() + 5 * 60 * 1000;
          const isMarkedExpired = pPost.socialAccount.status === 'EXPIRED';
          const needsRefresh = isNearOrPastExpiry || isMarkedExpired;

          if (needsRefresh && tokenRecord.refreshToken) {
            try {
              const decryptedRefreshToken = decryptToken(tokenRecord.refreshToken);
              const refreshRes = await adapter.refreshToken(decryptedRefreshToken);

              if (refreshRes && refreshRes.accessToken) {
                finalAccessToken = refreshRes.accessToken;
                const newEncryptedAccess = encryptToken(refreshRes.accessToken);
                const newEncryptedRefresh = refreshRes.refreshToken
                  ? encryptToken(refreshRes.refreshToken)
                  : tokenRecord.refreshToken;
                const newExpiresAt = refreshRes.expiresIn
                  ? new Date(Date.now() + refreshRes.expiresIn * 1000)
                  : tokenRecord.expiresAt;

                await prisma.oAuthToken.update({
                  where: { socialAccountId: pPost.socialAccountId },
                  data: {
                    accessToken: newEncryptedAccess,
                    refreshToken: newEncryptedRefresh,
                    expiresAt: newExpiresAt,
                  },
                });

                // Update SocialAccount status to CONNECTED in both database and in-memory object
                // only after verified successful token refresh
                await prisma.socialAccount.update({
                  where: { id: pPost.socialAccountId },
                  data: {
                    status: 'CONNECTED',
                    updatedAt: new Date(),
                  },
                });

                pPost.socialAccount.status = 'CONNECTED';
                if (pPost.socialAccount.token) {
                  pPost.socialAccount.token.accessToken = newEncryptedAccess;
                  pPost.socialAccount.token.refreshToken = newEncryptedRefresh;
                  pPost.socialAccount.token.expiresAt = newExpiresAt;
                }

                console.log(
                  `[Queue Publisher] Successfully refreshed expired ${platformType} token and restored status to CONNECTED for @${pPost.socialAccount.username}`
                );
              } else {
                throw new Error(`Invalid or empty token refresh response from ${platformType} OAuth provider`);
              }
            } catch (refreshErr: any) {
              console.error(
                `[Queue Publisher] ${platformType} token refresh failed for @${pPost.socialAccount.username}:`,
                refreshErr
              );

              await prisma.socialAccount.update({
                where: { id: pPost.socialAccountId },
                data: { status: 'EXPIRED' },
              });
              pPost.socialAccount.status = 'EXPIRED';

              throw new Error(
                `${platformType} session for @${pPost.socialAccount.username} has expired and could not be refreshed. Please reconnect account in Social Accounts.`
              );
            }
          }
        }

        let metadataObj: Record<string, any> = {};
        try {
          if (pPost.metadata) metadataObj = JSON.parse(pPost.metadata);
        } catch {
          // ignore
        }
        
        // Inject exact media size from database to assist resilient uploading
        if (post.mediaAsset) {
          metadataObj.mediaSize = post.mediaAsset.size;
          metadataObj.mediaMimeType = post.mediaAsset.mimeType;
          metadataObj.mediaFilename = post.mediaAsset.originalName || post.mediaAsset.filename;
        }

        // Determine media type & resolve private R2 access URL
        let mediaType: 'IMAGE' | 'VIDEO' | 'TEXT' = 'TEXT';
        let resolvedMediaUrl = post.mediaAsset?.url;

        if (post.mediaAsset) {
          mediaType = post.mediaAsset.mimeType.startsWith('video/') ? 'VIDEO' : 'IMAGE';
          if (resolvedMediaUrl) {
            resolvedMediaUrl = await resolveMediaAccessUrl(resolvedMediaUrl, post.workspaceId);
          }
        }

        const isScheduled = !!post.scheduledFor;
        const isMulti = post.platformPosts.length > 1;
        const flowSource = isMulti ? 'MULTI_PLATFORM' : isScheduled ? 'SCHEDULED' : 'POST_NOW';
        if (pPost.platform === 'INSTAGRAM') {
          console.log(`[INSTAGRAM] Flow source: ${flowSource}`);
        } else {
          console.log(`[QUEUE] Platform publish started for ${pPost.platform}`);
        }
        const isStagingGuard =
          getEnv('DISABLE_REAL_PUBLISHING') === 'true' ||
          getEnv('STAGING_MODE') === 'true';

        const currentUsername = (pPost.socialAccount.username || '').trim().toLowerCase().replace(/^@/, '');
        const currentAccountName = (pPost.socialAccount.name || '').trim().toLowerCase();
        const currentPlatformId = (pPost.socialAccount.platformAccountId || '').trim();
        const currentDbAccountId = (pPost.socialAccount.id || '').trim();

        // 1. Controlled TikTok Demo Mode:
        // Real publishing is ONLY permitted for TikTok when ALLOW_TIKTOK_LIVE_DEMO === 'true'
        // and optionally matching TIKTOK_DEMO_USERNAME or TIKTOK_DEMO_ACCOUNT_ID.
        const isTikTok = pPost.platform === 'TIKTOK';
        const isTikTokLiveEnabled = getEnv('ALLOW_TIKTOK_LIVE_DEMO') === 'true';

        const demoUsername = getEnv('TIKTOK_DEMO_USERNAME').trim().toLowerCase().replace(/^@/, '');
        const demoAccountId = getEnv('TIKTOK_DEMO_ACCOUNT_ID').trim();

        const isAuthorizedTikTokDemoAccount =
          isTikTokLiveEnabled &&
          isTikTok &&
          Boolean(
            (!demoUsername && !demoAccountId) ||
            (demoUsername && currentUsername === demoUsername) ||
            (demoAccountId && (currentPlatformId === demoAccountId || currentDbAccountId === demoAccountId))
          );

        // 2. Controlled Instagram Live Publishing:
        // Real publishing is ONLY permitted for Instagram when ALLOW_INSTAGRAM_LIVE_PUBLISH === 'true'
        // or ALLOW_META_LIVE_PUBLISH === 'true'
        // matching INSTAGRAM_LIVE_USERNAME (defaults to 'postnexa.online') or INSTAGRAM_LIVE_ACCOUNT_ID.
        const isInstagram = pPost.platform === 'INSTAGRAM';
        const isInstagramLiveEnabled =
          getEnv('ALLOW_INSTAGRAM_LIVE_PUBLISH') === 'true' ||
          getEnv('ALLOW_META_LIVE_PUBLISH') === 'true';

        const adminIgUsername = (getEnv('INSTAGRAM_LIVE_USERNAME') || 'postnexa.online')
          .trim()
          .toLowerCase()
          .replace(/^@/, '');
        const adminIgAccountId = getEnv('INSTAGRAM_LIVE_ACCOUNT_ID').trim();

        const isAuthorizedInstagramLiveAccount =
          isInstagramLiveEnabled &&
          isInstagram &&
          Boolean(
            (!adminIgUsername && !adminIgAccountId) ||
            (adminIgUsername && (currentUsername === adminIgUsername || currentUsername === `@${adminIgUsername}`)) ||
            (adminIgAccountId && (currentPlatformId === adminIgAccountId || currentDbAccountId === adminIgAccountId))
          );

        // 3. Controlled Facebook Live Publishing:
        // Real publishing is ONLY permitted for Facebook when ALLOW_FACEBOOK_LIVE_PUBLISH === 'true'
        // or ALLOW_META_LIVE_PUBLISH === 'true'
        // matching FACEBOOK_LIVE_PAGE_NAME (defaults to 'Digital Vibes Hub') or FACEBOOK_LIVE_USERNAME
        // or FACEBOOK_LIVE_ACCOUNT_ID / PAGE_ID.
        const isFacebook = pPost.platform === 'FACEBOOK';
        const isFacebookLiveEnabled =
          getEnv('ALLOW_FACEBOOK_LIVE_PUBLISH') === 'true' ||
          getEnv('ALLOW_META_LIVE_PUBLISH') === 'true';

        const adminFbPageName = (getEnv('FACEBOOK_LIVE_PAGE_NAME') || 'digital vibes hub')
          .trim()
          .toLowerCase();
        const adminFbUsername = getEnv('FACEBOOK_LIVE_USERNAME')
          .trim()
          .toLowerCase()
          .replace(/^@/, '');
        const adminFbAccountId = (getEnv('FACEBOOK_LIVE_ACCOUNT_ID') || getEnv('FACEBOOK_LIVE_PAGE_ID')).trim();

        const isAuthorizedFacebookLiveAccount =
          isFacebookLiveEnabled &&
          isFacebook &&
          Boolean(
            (!adminFbPageName && !adminFbUsername && !adminFbAccountId) ||
            (adminFbPageName && currentAccountName === adminFbPageName) ||
            (adminFbUsername && currentUsername === adminFbUsername) ||
            (adminFbAccountId && (currentPlatformId === adminFbAccountId || currentDbAccountId === adminFbAccountId))
          );

        // 4. Controlled YouTube Live Publishing:
        // Real publishing is ONLY permitted for YouTube when ALL of the following are satisfied:
        // - ALLOW_YOUTUBE_LIVE_PUBLISH === 'true'
        // - Platform is YOUTUBE
        // - Connected YouTube channel ID exactly matches YOUTUBE_LIVE_CHANNEL_ID (must not be empty)
        // - The post belongs to the authorized account and workspace
        // - The user explicitly initiated publishing (post.createdById is present)
        // - The account has valid OAuth authorization (status CONNECTED, token present, not mock)
        const isYouTube = pPost.platform === 'YOUTUBE';
        const isYouTubeLiveEnabled = getEnv('ALLOW_YOUTUBE_LIVE_PUBLISH') === 'true';
        const authorizedYtChannelId = getEnv('YOUTUBE_LIVE_CHANNEL_ID').trim();
        const reviewerYtChannelId = getEnv('YOUTUBE_REVIEWER_CHANNEL_ID').trim();
        const reviewerWorkspaceId = getEnv('YOUTUBE_REVIEWER_WORKSPACE_ID').trim();
        const reviewerUserEmail = getEnv('YOUTUBE_REVIEWER_EMAIL').trim().toLowerCase();

        // Check if this post / account matches the primary authorized live channel OR designated reviewer channel / workspace / email
        const isAuthorizedChannel =
          (Boolean(authorizedYtChannelId) && pPost.socialAccount.platformAccountId === authorizedYtChannelId) ||
          (Boolean(reviewerYtChannelId) && pPost.socialAccount.platformAccountId === reviewerYtChannelId);

        const isAuthorizedReviewerWorkspace =
          Boolean(reviewerWorkspaceId) && post.workspaceId === reviewerWorkspaceId;

        const isAuthorizedReviewerUser =
          Boolean(reviewerUserEmail) &&
          ((post as any).user?.email?.toLowerCase?.() === reviewerUserEmail ||
           (post as any).userEmail?.toLowerCase?.() === reviewerUserEmail);

        const isAuthorizedYouTubeLiveTarget =
          isAuthorizedChannel || isAuthorizedReviewerWorkspace || isAuthorizedReviewerUser;

        const isAuthorizedYouTubeLiveAccount =
          isYouTubeLiveEnabled &&
          isYouTube &&
          isAuthorizedYouTubeLiveTarget &&
          Boolean(pPost.socialAccount.workspaceId) &&
          post.workspaceId === pPost.socialAccount.workspaceId &&
          pPost.socialAccountId === pPost.socialAccount.id &&
          Boolean(post.userId) &&
          pPost.socialAccount.status === 'CONNECTED' &&
          Boolean(pPost.socialAccount.token?.accessToken) &&
          !pPost.socialAccount.isMock;

        if (isYouTube) {
          if (isAuthorizedYouTubeLiveAccount) {
            console.log(
              `[PUBLISHING GUARD] YouTube live publishing AUTHORIZED for channel ${pPost.socialAccount.platformAccountId} (Workspace: ${post.workspaceId}, User: ${post.userId}).`
            );
          } else {
            console.log(
              `[PUBLISHING GUARD] YouTube live publishing NOT authorized (liveEnabled=${isYouTubeLiveEnabled}, channelMatch=${isAuthorizedYouTubeLiveTarget}, accountStatus=${pPost.socialAccount.status}). Safely intercepting with simulation.`
            );
          }
        }

        // Guard evaluation:
        // When staging guard is active, only explicitly authorized accounts are allowed live.
        // All other platforms (LinkedIn, X, Pinterest, Snapchat) and non-authorized accounts
        // are ALWAYS intercepted and simulated so production remains 100% protected.
        const isAuthorizedAdminAccount =
          isAuthorizedTikTokDemoAccount ||
          isAuthorizedInstagramLiveAccount ||
          isAuthorizedFacebookLiveAccount ||
          isAuthorizedYouTubeLiveAccount;

        const shouldSimulate = isStagingGuard ? !isAuthorizedAdminAccount : false;

        let result;
        if (shouldSimulate) {
          console.log(`[PUBLISHING GUARD] Real publishing to ${pPost.platform} intercepted and safely simulated.`);
          result = {
            success: true,
            status: (pPost.platform === 'TIKTOK' && metadataObj?.postMode === 'INBOX') ? ('INBOX_DRAFT' as const) : ('SIMULATED' as const),
            externalPostId: `sim_${Date.now()}_${pPost.id}`,
            externalPostUrl: undefined,
            statusMessage: `[SIMULATION] Real ${pPost.platform} broadcast safely blocked by publishing guard`,
          };
        } else {
          result = await adapter.publishPost({
            caption: pPost.customCaption || post.masterCaption,
            hashtags: pPost.hashtags || undefined,
            mediaUrl: resolvedMediaUrl,
            mediaType,
            contentType: pPost.contentType || 'POST',
            visibility:
              pPost.platform === 'TIKTOK'
                ? pPost.visibility || ''
                : pPost.visibility || 'PUBLIC',
            metadata: metadataObj,
            accessToken: finalAccessToken,
            platformAccountId: pPost.socialAccount.platformAccountId,
            isMock: pPost.socialAccount.isMock,
            existingExternalPostId: currentPlatformPost.externalPostId || undefined,
            allowRealPublishing: true,
            flowSource,
            onPostInitialized: async (publishId: string) => {
              await prisma.platformPost.update({
                where: { id: currentPlatformPost.id },
                data: {
                  externalPostId: publishId,
                  status: 'PROCESSING',
                  updatedAt: new Date(),
                },
              });
              console.log(
                `[PublishingEngine] Persisted initial externalPostId=${publishId} for platformPost=${currentPlatformPost.id} before binary transfer`
              );
            },
            onSessionCreated: async (uploadUrl: string, totalSize: number) => {
              metadataObj.youtubeUploadUrl = uploadUrl;
              metadataObj.youtubeUploadTotalSize = totalSize;
              metadataObj.youtubeNextByte = 0;
              await prisma.platformPost.update({
                where: { id: currentPlatformPost.id },
                data: {
                  metadata: JSON.stringify(metadataObj),
                  updatedAt: new Date(),
                },
              });
              console.log(
                `[PublishingEngine] Persisted session URL for platformPost=${currentPlatformPost.id}`
              );
            },
            onProgress: async (nextByte: number, totalSize: number) => {
              metadataObj.youtubeNextByte = nextByte;
              await prisma.platformPost.update({
                where: { id: currentPlatformPost.id },
                data: {
                  metadata: JSON.stringify(metadataObj),
                  updatedAt: new Date(),
                },
              });
            },
          });
        }

        console.log(`[QUEUE] Platform result: ${result.success ? 'SUCCESS' : 'FAILED'} ${result.statusMessage || result.errorMessage || ''}`);

        if (result.success) {
          const postStatus = result.status || 'PUBLISHED';
          if (postStatus === 'PUBLISHED') {
            successCount++;
          } else if (postStatus === 'INBOX_DRAFT') {
            inboxDraftCount++;
          } else if (postStatus === 'SIMULATED') {
            simulatedCount++;
          } else {
            processingCount++;
          }

          console.log(`[QUEUE] Updating platform status... (${postStatus})`);
          const updatedMetaString = result.updatedMetadata
            ? JSON.stringify({ ...metadataObj, ...result.updatedMetadata })
            : undefined;

          await prisma.platformPost.update({
            where: { id: pPost.id },
            data: {
              status: postStatus,
              externalPostId: result.externalPostId || currentPlatformPost.externalPostId,
              externalPostUrl: result.externalPostUrl || null,
              errorMessage: result.statusMessage || null,
              ...(updatedMetaString ? { metadata: updatedMetaString } : {}),
            },
          });

          const isTerminalSuccess = postStatus === 'PUBLISHED' || postStatus === 'INBOX_DRAFT' || postStatus === 'SIMULATED';
          await prisma.publishingJob.update({
            where: { id: job.id },
            data: {
              status: isTerminalSuccess ? postStatus : 'PROCESSING',
              completedAt: isTerminalSuccess ? new Date() : null,
              errorMessage: isTerminalSuccess ? (result.statusMessage || null) : null,
            },
          });

          await prisma.publishingAttempt.create({
            data: {
              publishingJobId: job.id,
              status: postStatus,
              responseCode: 200,
              responseBody: JSON.stringify({
                externalPostId: result.externalPostId,
                status: postStatus,
                statusMessage: result.statusMessage,
              }),
            },
          });

          platformResults.push({
            platformPostId: pPost.id,
            platform: pPost.platform,
            status: postStatus,
            statusMessage: result.statusMessage,
            externalPostUrl: result.externalPostUrl,
          });
        } else {
          const errMsg = result.errorMessage || 'Publishing failed on platform API';
          if (isMetaPlatform(pPost.platform) && isLikelyMetaTokenError(result.errorCode, errMsg)) {
            await markMetaAccountNeedsReconnection(pPost.socialAccount.id);
          }

          const isRetryable = isRetryablePublishError(result.errorCode, errMsg);
          const canRetry = isRetryable && currentAttempts < maxAttempts;

          if (canRetry) {
            retryingCount++;
            const errCodeStr = (result.errorCode || '').toUpperCase();
            const errMsgStr = errMsg.toLowerCase();
            const isMetaRateLimit =
              errCodeStr.includes('META_4') ||
              errCodeStr.includes('META_17') ||
              errCodeStr.includes('META_32') ||
              errCodeStr.includes('META_341') ||
              errCodeStr.includes('META_613') ||
              errMsgStr.includes('request limit') ||
              errMsgStr.includes('rate limit');

            // For Meta rate limits, use extended cooling backoff (16m, 32m, 64m) to let Meta's rate window clear
            // For standard transient errors, use exponential backoff (2m, 4m, 8m)
            const backoffMinutes = isMetaRateLimit
              ? Math.max(15, Math.pow(2, currentAttempts + 3))
              : Math.pow(2, currentAttempts);

            const nextScheduledAt = new Date(Date.now() + backoffMinutes * 60 * 1000);

            console.warn(`[PublishingEngine] PlatformPost ${pPost.id} (${pPost.platform}) retryable error on attempt ${currentAttempts}/${maxAttempts}. Next retry at ${nextScheduledAt.toISOString()}. Error: ${errMsg}`);

            const retryMetaString = result.updatedMetadata
              ? JSON.stringify({ ...metadataObj, ...result.updatedMetadata })
              : undefined;

            await prisma.platformPost.update({
              where: { id: pPost.id },
              data: {
                status: 'RETRYING',
                errorMessage: `Retry scheduled (${currentAttempts}/${maxAttempts}): ${errMsg}`,
                ...(retryMetaString ? { metadata: retryMetaString } : {}),
              },
            });

            await prisma.publishingJob.update({
              where: { id: job.id },
              data: {
                status: 'RETRYING',
                errorMessage: errMsg,
                scheduledAt: nextScheduledAt,
              },
            });

            await prisma.publishingAttempt.create({
              data: {
                publishingJobId: job.id,
                status: 'RETRYING',
                responseCode: result.errorCode ? 400 : 500,
                responseBody: JSON.stringify({
                  errorCode: result.errorCode || 'PLATFORM_ERROR',
                  errorMessage: errMsg,
                  attempt: currentAttempts,
                  maxAttempts,
                  nextRetryAt: nextScheduledAt.toISOString(),
                }),
                errorMessage: errMsg,
              },
            });

            platformResults.push({
              platformPostId: pPost.id,
              platform: pPost.platform,
              status: 'RETRYING',
              errorMessage: errMsg,
            });
          } else {
            failCount++;
            await prisma.platformPost.update({
              where: { id: pPost.id },
              data: {
                status: 'FAILED',
                errorMessage: errMsg,
              },
            });

            await prisma.publishingJob.update({
              where: { id: job.id },
              data: {
                status: 'FAILED',
                errorMessage: errMsg,
                completedAt: new Date(),
              },
            });

            await prisma.publishingAttempt.create({
              data: {
                publishingJobId: job.id,
                status: 'FAILED',
                responseCode: result.errorCode ? 400 : 500,
                responseBody: JSON.stringify({
                  errorCode: result.errorCode || 'PLATFORM_ERROR',
                  errorMessage: errMsg,
                  attempt: currentAttempts,
                  maxAttempts,
                }),
                errorMessage: errMsg,
              },
            });

            platformResults.push({
              platformPostId: pPost.id,
              platform: pPost.platform,
              status: 'FAILED',
              errorMessage: errMsg,
            });
          }
        }
      } catch (err: any) {
        const errMsg = err?.message || 'Unexpected error during publishing';
        const isRetryable = isRetryablePublishError(null, errMsg);
        const canRetry = isRetryable && currentAttempts < maxAttempts;

        if (canRetry) {
          retryingCount++;
          const backoffMinutes = Math.pow(2, currentAttempts);
          const nextScheduledAt = new Date(Date.now() + backoffMinutes * 60 * 1000);

          console.warn(`[PublishingEngine] PlatformPost ${pPost.id} (${pPost.platform}) unexpected retryable exception on attempt ${currentAttempts}/${maxAttempts}. Next retry at ${nextScheduledAt.toISOString()}. Error: ${errMsg}`);

          await prisma.platformPost.update({
            where: { id: pPost.id },
            data: { status: 'RETRYING', errorMessage: `Retry scheduled (${currentAttempts}/${maxAttempts}): ${errMsg}` },
          });

          await prisma.publishingJob.update({
            where: { id: job.id },
            data: { status: 'RETRYING', errorMessage: errMsg, scheduledAt: nextScheduledAt },
          });

          platformResults.push({
            platformPostId: pPost.id,
            platform: pPost.platform,
            status: 'RETRYING',
            errorMessage: errMsg,
          });
        } else {
          failCount++;
          await prisma.platformPost.update({
            where: { id: pPost.id },
            data: { status: 'FAILED', errorMessage: errMsg },
          });

          await prisma.publishingJob.update({
            where: { id: job.id },
            data: { status: 'FAILED', errorMessage: errMsg, completedAt: new Date() },
          });

          platformResults.push({
            platformPostId: pPost.id,
            platform: pPost.platform,
            status: 'FAILED',
            errorMessage: errMsg,
          });
        }
      }
    }

    // Determine final master status
    let finalStatus: 'PUBLISHED' | 'INBOX_DRAFT' | 'SIMULATED' | 'PROCESSING' | 'PARTIALLY_FAILED' | 'FAILED' | 'RETRYING' = 'PUBLISHED';
    const totalCount = successCount + failCount + processingCount + inboxDraftCount + retryingCount + simulatedCount;
    if (successCount === totalCount && successCount > 0) {
      finalStatus = 'PUBLISHED';
    } else if (simulatedCount === totalCount && simulatedCount > 0) {
      finalStatus = 'SIMULATED';
    } else if (inboxDraftCount === totalCount && inboxDraftCount > 0) {
      finalStatus = 'INBOX_DRAFT';
    } else if (successCount + inboxDraftCount + simulatedCount === totalCount && (successCount > 0 || inboxDraftCount > 0)) {
      finalStatus = successCount > 0 ? 'PUBLISHED' : 'INBOX_DRAFT';
    } else if (retryingCount > 0 && successCount === 0 && failCount === 0 && simulatedCount === 0) {
      finalStatus = 'RETRYING';
    } else if (retryingCount > 0 && (successCount > 0 || processingCount > 0)) {
      finalStatus = 'PROCESSING';
    } else if (failCount === totalCount && failCount > 0) {
      finalStatus = 'FAILED';
    } else if (processingCount > 0 && failCount === 0) {
      finalStatus = 'PROCESSING';
    } else if (failCount > 0) {
      finalStatus = 'PARTIALLY_FAILED';
    }

    const isNowPublishedOrPartial = finalStatus === 'PUBLISHED' || successCount > 0 || inboxDraftCount > 0;
    const resolvedPublishedAt = isNowPublishedOrPartial
      ? (post.publishedAt || new Date())
      : post.publishedAt;

    await prisma.contentPost.update({
      where: { id: contentPostId },
      data: {
        status: finalStatus,
        publishedAt: resolvedPublishedAt,
        ...(finalStatus === 'RETRYING' && retryingCount > 0 ? { scheduledFor: new Date(Date.now() + 15 * 60 * 1000) } : {}),
      },
    });

    // Create Activity Log
    await prisma.activityLog.create({
      data: {
        workspaceId: post.workspaceId,
        userId: post.userId,
        action: finalStatus === 'SIMULATED' ? 'POST_SIMULATED' : 'POST_PUBLISHED',
        details: finalStatus === 'SIMULATED'
          ? `Simulated post across ${simulatedCount} platform(s) (Publishing guard active)`
          : `Published post across ${successCount + inboxDraftCount + processingCount}/${post.platformPosts.length} platforms (${finalStatus})`,
      },
    });

    // Create in-app Notification
    await prisma.notification.create({
      data: {
        workspaceId: post.workspaceId,
        userId: post.userId,
        title: finalStatus === 'PUBLISHED'
          ? 'Post Published'
          : finalStatus === 'SIMULATED'
          ? 'Post Simulated'
          : finalStatus === 'INBOX_DRAFT'
          ? 'Post Sent to Creator Inbox'
          : finalStatus === 'RETRYING'
          ? 'Post Retrying'
          : finalStatus === 'PROCESSING'
          ? 'Post Processing / Draft Uploaded'
          : finalStatus === 'PARTIALLY_FAILED'
          ? 'Post Partially Published'
          : 'Post Publishing Failed',
        message:
          finalStatus === 'PUBLISHED'
            ? `Your content was successfully published to ${successCount} platform(s).`
            : finalStatus === 'SIMULATED'
            ? `Real broadcast was safely blocked by publishing guard (simulation mode).`
            : finalStatus === 'INBOX_DRAFT'
            ? `Your content was sent to TikTok Creator Inbox draft.`
            : finalStatus === 'RETRYING'
            ? `Publishing encountered a temporary issue on ${retryingCount} platform(s) and is automatically scheduled to retry.`
            : finalStatus === 'PROCESSING'
            ? `Your content was uploaded to ${processingCount} channel(s) and is currently processing / in draft.`
            : `${successCount} published, ${failCount} failed across connected accounts.`,
        type: finalStatus === 'PUBLISHED' ? 'SUCCESS' : finalStatus === 'SIMULATED' ? 'INFO' : finalStatus === 'INBOX_DRAFT' ? 'INFO' : finalStatus === 'PROCESSING' ? 'INFO' : finalStatus === 'RETRYING' ? 'WARNING' : finalStatus === 'PARTIALLY_FAILED' ? 'WARNING' : 'ERROR',
        link: `/published`,
      },
    });

    // Safe automatic R2 media asset cleanup check
    if (post.mediaAssetId) {
      try {
        const cleanupResult = await safeCleanupMediaAsset(post.mediaAssetId, post.workspaceId);
        if (cleanupResult.action === 'DELETED') {
          console.log(
            `[Queue Publisher] Post ${contentPostId} triggered automatic R2 video cleanup for asset ${post.mediaAssetId}`
          );
        }
      } catch (cleanupErr) {
        console.error(`[Queue Publisher] Non-critical error during post-publish R2 cleanup:`, cleanupErr);
      }
    }

    return {
      contentPostId,
      overallStatus: finalStatus,
      platformResults,
    };
  }
}
