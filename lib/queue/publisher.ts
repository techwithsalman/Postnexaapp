import prisma from '../prisma';
import { platformRegistry, SocialPlatformType } from '../../integrations';
import { decryptToken, encryptToken } from '../crypto';
import { assertWorkspaceActive } from '../billing';
import { resolveMediaAccessUrl } from '../storage/r2';
import { safeCleanupMediaAsset } from '../storage/r2-cleanup';
import {
  assertMetaAccountTokenUsable,
  isLikelyMetaTokenError,
  isMetaPlatform,
  markMetaAccountNeedsReconnection,
} from '../meta-token-service';

export interface PublishExecutionResult {
  contentPostId: string;
  overallStatus: 'PUBLISHED' | 'INBOX_DRAFT' | 'PROCESSING' | 'PARTIALLY_FAILED' | 'FAILED' | 'RETRYING';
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

  // Fatal non-retryable errors
  if (
    code.includes('TOKEN_EXPIRED') ||
    code.includes('UNAUTHORIZED') ||
    code.includes('PERMISSION') ||
    code.includes('INVALID_OAUTH') ||
    code.includes('IG_MEDIA_REQUIRED') ||
    msg.includes('expired') ||
    msg.includes('reconnect') ||
    msg.includes('permission') ||
    msg.includes('not authorized') ||
    msg.includes('does not have permission')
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

            const statusUrl = `https://graph.instagram.com/v23.0/${pPost.externalPostId}?fields=status_code,status&access_token=${accessToken}`;
            const statusRes = await fetch(statusUrl);
            const statusData = await statusRes.json().catch(() => ({}));

            console.log(`[RECONCILE] Status: ${statusData.status_code || 'UNKNOWN'}`);

            if (statusData.status_code === 'FINISHED' || statusData.status_code === 'PUBLISHED') {
              const publishUrl = `https://graph.instagram.com/v23.0/${pPost.socialAccount.platformAccountId}/media_publish`;
              const pubRes = await fetch(publishUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ creation_id: pPost.externalPostId, access_token: accessToken }),
              });
              const pubData = await pubRes.json().catch(() => ({}));

              if (pubRes.ok && pubData.id) {
                newChildStatus = 'PUBLISHED';
                let permalink = '';
                try {
                  const metaRes = await fetch(`https://graph.instagram.com/v21.0/${pubData.id}?fields=permalink&access_token=${accessToken}`);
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
                    externalPostId: pubData.id,
                    externalPostUrl: permalink || undefined,
                    errorMessage: null,
                  },
                });
                console.log(`[RECONCILE] Final status: PUBLISHED`);
              } else if (pubData.error?.message?.includes('has already been published')) {
                 newChildStatus = 'PUBLISHED';
                 await prisma.platformPost.update({
                   where: { id: pPost.id },
                   data: { status: 'PUBLISHED', errorMessage: null }
                 });
                 console.log(`[RECONCILE] Final status: PUBLISHED`);
              } else {
                newChildStatus = 'FAILED';
                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: { status: 'FAILED', errorMessage: pubData.error?.message || 'media_publish failed' },
                });
                console.log(`[RECONCILE] Final DB status: FAILED`);
              }
            } else if (statusData.status_code === 'ERROR' || statusData.status_code === 'EXPIRED') {
              console.log(`[RECONCILE] Action taken: Marked FAILED`);
              newChildStatus = 'FAILED';
              await prisma.platformPost.update({
                where: { id: pPost.id },
                data: { status: 'FAILED', errorMessage: 'Instagram video processing failed' },
              });
              console.log(`[RECONCILE] Final DB status: FAILED`);
            } else {
              console.log(`[RECONCILE] media_publish executed: false`);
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


  static async publishContentPost(contentPostId: string): Promise<PublishExecutionResult> {
    const post = await prisma.contentPost.findUnique({
      where: { id: contentPostId },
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

    if (!post) {
      throw new Error(`ContentPost not found: ${contentPostId}`);
    }

    await assertWorkspaceActive(post.workspaceId);

    // Mark ContentPost as PROCESSING
    await prisma.contentPost.update({
      where: { id: contentPostId },
      data: { status: 'PROCESSING' },
    });

    const platformResults: PublishExecutionResult['platformResults'] = [];
    let successCount = 0;
    let inboxDraftCount = 0;
    let processingCount = 0;
    let failCount = 0;
    let retryingCount = 0;

    for (const pPost of post.platformPosts) {
      // 1. Idempotency Guard: if this platform post is ALREADY published, do not re-publish!
      if (pPost.status === 'PUBLISHED' && pPost.externalPostId) {
        console.log(`[PublishingEngine] PlatformPost ${pPost.id} (${pPost.platform}) is ALREADY PUBLISHED (${pPost.externalPostId}). Skipping duplicate post.`);
        successCount++;
        platformResults.push({
          platformPostId: pPost.id,
          platform: pPost.platform,
          status: 'PUBLISHED',
          externalPostUrl: pPost.externalPostUrl || undefined,
        });
        continue;
      }

      // 2. Find existing PublishingJob or create a new record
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

      // Update PlatformPost status to PROCESSING
      await prisma.platformPost.update({
        where: { id: pPost.id },
        data: { status: 'PROCESSING', errorMessage: null },
      });

      try {
        const platformType = pPost.platform as SocialPlatformType;
        const adapter = platformRegistry.get(platformType);

        await assertMetaAccountTokenUsable(pPost.socialAccount);

        const rawToken = pPost.socialAccount.token?.accessToken || '';
        const decryptedToken = decryptToken(rawToken);

        let finalAccessToken = decryptedToken;

        // Auto-refresh TikTok token if near or past expiration before publishing
        if ((platformType === 'TIKTOK' || platformType === 'YOUTUBE') && pPost.socialAccount.token) {
          const tokenRecord = pPost.socialAccount.token;
          const isNearOrPastExpiry =
            tokenRecord.expiresAt &&
            new Date(tokenRecord.expiresAt).getTime() <= Date.now() + 5 * 60 * 1000;

          if (isNearOrPastExpiry && tokenRecord.refreshToken) {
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

                console.log(
                  `[Queue Publisher] Successfully refreshed expired ${platformType} token for @${pPost.socialAccount.username}`
                );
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
          process.env.DISABLE_REAL_PUBLISHING === 'true' ||
          process.env.STAGING_MODE === 'true';

        let result;
        if (isStagingGuard && !pPost.socialAccount.isMock) {
          console.log(`[STAGING GUARD] Real publishing to ${pPost.platform} intercepted and safely simulated.`);
          result = {
            success: true,
            status: (pPost.platform === 'TIKTOK' && metadataObj?.postMode === 'INBOX') ? ('INBOX_DRAFT' as const) : ('PUBLISHED' as const),
            externalPostId: `staging_sim_${Date.now()}_${pPost.id}`,
            externalPostUrl: `https://postnexa-stage.workers.dev/simulated/${pPost.platform.toLowerCase()}/${pPost.id}`,
            statusMessage: `[STAGING SIMULATION] Real ${pPost.platform} broadcast safely blocked by staging guard`,
          };
        } else {
          result = await adapter.publishPost({
            caption: pPost.customCaption || post.masterCaption,
            hashtags: pPost.hashtags || undefined,
            mediaUrl: resolvedMediaUrl,
            mediaType,
            contentType: pPost.contentType || 'POST',
            visibility: pPost.visibility || 'PUBLIC',
            metadata: metadataObj,
            accessToken: finalAccessToken,
            platformAccountId: pPost.socialAccount.platformAccountId,
            isMock: pPost.socialAccount.isMock,
          });
        }

        console.log(`[QUEUE] Platform result: ${result.success ? 'SUCCESS' : 'FAILED'} ${result.statusMessage || result.errorMessage || ''}`);

        if (result.success) {
          const postStatus = result.status || 'PUBLISHED';
          if (postStatus === 'PUBLISHED') {
            successCount++;
          } else if (postStatus === 'INBOX_DRAFT') {
            inboxDraftCount++;
          } else {
            processingCount++;
          }

          console.log(`[QUEUE] Updating platform status... (${postStatus})`);
          await prisma.platformPost.update({
            where: { id: pPost.id },
            data: {
              status: postStatus,
              externalPostId: result.externalPostId,
              externalPostUrl: result.externalPostUrl,
              errorMessage: result.statusMessage || null,
            },
          });

          await prisma.publishingJob.update({
            where: { id: job.id },
            data: {
              status: postStatus === 'PUBLISHED' || postStatus === 'INBOX_DRAFT' ? 'PUBLISHED' : 'PROCESSING',
              completedAt: new Date(),
              errorMessage: null,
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
            const backoffMinutes = Math.pow(2, currentAttempts);
            const nextScheduledAt = new Date(Date.now() + backoffMinutes * 60 * 1000);

            console.warn(`[PublishingEngine] PlatformPost ${pPost.id} (${pPost.platform}) retryable error on attempt ${currentAttempts}/${maxAttempts}. Next retry at ${nextScheduledAt.toISOString()}. Error: ${errMsg}`);

            await prisma.platformPost.update({
              where: { id: pPost.id },
              data: {
                status: 'RETRYING',
                errorMessage: `Retry scheduled (${currentAttempts}/${maxAttempts}): ${errMsg}`,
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
    let finalStatus: 'PUBLISHED' | 'INBOX_DRAFT' | 'PROCESSING' | 'PARTIALLY_FAILED' | 'FAILED' | 'RETRYING' = 'PUBLISHED';
    const totalCount = successCount + failCount + processingCount + inboxDraftCount + retryingCount;
    if (successCount === totalCount && successCount > 0) {
      finalStatus = 'PUBLISHED';
    } else if (inboxDraftCount === totalCount && inboxDraftCount > 0) {
      finalStatus = 'INBOX_DRAFT';
    } else if (successCount + inboxDraftCount === totalCount && (successCount > 0 || inboxDraftCount > 0)) {
      finalStatus = successCount > 0 ? 'PUBLISHED' : 'INBOX_DRAFT';
    } else if (retryingCount > 0 && successCount === 0 && failCount === 0) {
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
      },
    });

    // Create Activity Log
    await prisma.activityLog.create({
      data: {
        workspaceId: post.workspaceId,
        userId: post.userId,
        action: 'POST_PUBLISHED',
        details: `Published post across ${successCount + inboxDraftCount + processingCount}/${post.platformPosts.length} platforms (${finalStatus})`,
      },
    });

    // Create in-app Notification
    await prisma.notification.create({
      data: {
        workspaceId: post.workspaceId,
        userId: post.userId,
        title: finalStatus === 'PUBLISHED'
          ? 'Post Published'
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
            : finalStatus === 'INBOX_DRAFT'
            ? `Your content was sent to TikTok Creator Inbox draft.`
            : finalStatus === 'RETRYING'
            ? `Publishing encountered a temporary issue on ${retryingCount} platform(s) and is automatically scheduled to retry.`
            : finalStatus === 'PROCESSING'
            ? `Your content was uploaded to ${processingCount} channel(s) and is currently processing / in draft.`
            : `${successCount} published, ${failCount} failed across connected accounts.`,
        type: finalStatus === 'PUBLISHED' ? 'SUCCESS' : finalStatus === 'INBOX_DRAFT' ? 'INFO' : finalStatus === 'PROCESSING' ? 'INFO' : finalStatus === 'RETRYING' ? 'WARNING' : finalStatus === 'PARTIALLY_FAILED' ? 'WARNING' : 'ERROR',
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
