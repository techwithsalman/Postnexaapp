import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { refreshTikTokToken } from '@/lib/tiktok-oauth';
import { PublishingEngine } from '@/lib/queue/publisher';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const postId = params.id;
    if (!postId) {
      return NextResponse.json({ error: 'Post ID is required' }, { status: 400 });
    }

    // Try finding ContentPost first, or PlatformPost if ID matches
    let contentPost = await prisma.contentPost.findFirst({
      where: {
        id: postId,
        workspaceId: session.workspaceId,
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

    if (!contentPost) {
      // Try searching by platformPost ID strictly scoped to the authenticated user's workspace
      const platformPost = await prisma.platformPost.findFirst({
        where: {
          id: postId,
          contentPost: {
            workspaceId: session.workspaceId,
          },
        },
        include: {
          contentPost: {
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
          },
        },
      });

      if (platformPost) {
        contentPost = platformPost.contentPost;
      }
    }

    if (!contentPost) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const tiktokResponses: Record<string, any> = {};

      for (const pPost of contentPost.platformPosts) {
        if (pPost.platform === 'INSTAGRAM' && pPost.status === 'PROCESSING' && pPost.externalPostId && !pPost.socialAccount.isMock) {
          try {
            console.log(`[Refresh Status] Checking IG Container ${pPost.externalPostId}...`);
            const rawToken = pPost.socialAccount.token?.accessToken || '';
            const accessToken = decryptToken(rawToken);
            
            // Check container status
            const statusUrl = `https://graph.instagram.com/v23.0/${pPost.externalPostId}?fields=status_code,status&access_token=${accessToken}`;
            const statusRes = await fetch(statusUrl);
            const statusData = await statusRes.json().catch(() => ({}));
            
            if (statusData.status_code === 'PUBLISHED') {
              console.log(`[Refresh Status] Container already PUBLISHED!`);
              await prisma.platformPost.update({
                where: { id: pPost.id },
                data: {
                  status: 'PUBLISHED',
                  errorMessage: null
                }
              });
            } else if (statusData.status_code === 'FINISHED') {
              console.log(`[Refresh Status] Container finished! Calling media_publish...`);
              const publishUrl = `https://graph.instagram.com/v23.0/${pPost.socialAccount.platformAccountId}/media_publish`;
              const pubRes = await fetch(publishUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ creation_id: pPost.externalPostId, access_token: accessToken }),
              });
              const pubData = await pubRes.json().catch(() => ({}));
              
              if (pubRes.ok && pubData.id) {
                let permalink = '';
                try {
                  const metaRes = await fetch(`https://graph.instagram.com/v21.0/${pubData.id}?fields=permalink&access_token=${accessToken}`);
                  const metaData = await metaRes.json();
                  if (metaData && metaData.permalink) {
                    permalink = metaData.permalink;
                  }
                } catch (err) {
                  console.error('[Refresh Status] Failed to fetch permalink:', err);
                }
                
                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: {
                    status: 'PUBLISHED',
                    externalPostId: pubData.id,
                    externalPostUrl: permalink || undefined,
                    errorMessage: null
                  },
                });
              } else {
                const isAlreadyPublished = pubData.error?.message?.toLowerCase().includes('already been published') || pubData.error?.code === 9000 || pubData.error?.error_user_title?.includes('Already Published');
                if (isAlreadyPublished) {
                  console.log(`[Refresh Status] IG container was already published (caught from error).`);
                  await prisma.platformPost.update({
                    where: { id: pPost.id },
                    data: {
                      status: 'PUBLISHED',
                      errorMessage: null
                    },
                  });
                } else {
                  await prisma.platformPost.update({
                    where: { id: pPost.id },
                    data: { status: 'FAILED', errorMessage: pubData.error?.message || 'media_publish failed' }
                  });
                }
              }
            } else if (statusData.status_code === 'ERROR' || statusData.status_code === 'EXPIRED') {
              await prisma.platformPost.update({
                where: { id: pPost.id },
                data: { status: 'FAILED', errorMessage: 'Instagram video processing failed' }
              });
            }
          } catch(err) {
            console.error(err);
          }
        }

      if (pPost.platform === 'YOUTUBE' && pPost.status === 'PROCESSING' && !pPost.socialAccount.isMock) {
        if (pPost.externalPostId) {
          try {
            console.log(`[Refresh Status] Checking YouTube Video ${pPost.externalPostId}...`);
            const rawToken = pPost.socialAccount.token?.accessToken || '';
            const accessToken = decryptToken(rawToken);
            
            const ytUrl = `https://youtube.googleapis.com/youtube/v3/videos?part=status,player&id=${pPost.externalPostId}`;
            const ytRes = await fetch(ytUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
            const ytData = await ytRes.json().catch(() => ({}));

            if (ytRes.ok && ytData.items && ytData.items.length > 0) {
              const video = ytData.items[0];
              const uploadStatus = video.status?.uploadStatus; // "processed", "uploaded", "rejected", "failed"
              
              console.log(`[Refresh Status] YouTube uploadStatus: ${uploadStatus}`);
              
              if (uploadStatus === 'processed' || uploadStatus === 'uploaded') {
                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: {
                    status: 'PUBLISHED',
                    errorMessage: null,
                    externalPostUrl: `https://www.youtube.com/watch?v=${pPost.externalPostId}`
                  }
                });
              } else if (uploadStatus === 'rejected' || uploadStatus === 'failed') {
                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: {
                    status: 'FAILED',
                    errorMessage: `YouTube processing failed: ${video.status?.failureReason || uploadStatus}`
                  }
                });
              }
            } else if (!ytRes.ok) {
               console.error('[Refresh Status] YouTube API error:', ytData);
            }
          } catch(err) {
            console.error(err);
          }
        } else {
          // No externalPostId yet: chunk upload is still in progress. Advance the next batch!
          try {
            console.log(`[Refresh Status] YouTube video ${pPost.id} still transferring chunks. Advancing next batch...`);
            await PublishingEngine.publishContentPost(contentPost.id, contentPost);
          } catch (chunkErr) {
            console.error('[Refresh Status] Error advancing YouTube chunk:', chunkErr);
          }
        }
      }

        if (pPost.platform === 'TIKTOK' && pPost.externalPostId && !pPost.socialAccount.isMock) {
        const rawToken = pPost.socialAccount.token?.accessToken || '';
        const rawRefreshToken = pPost.socialAccount.token?.refreshToken || '';
        let decryptedToken = decryptToken(rawToken);
        const decryptedRefreshToken = decryptToken(rawRefreshToken);

        if (decryptedToken) {
          try {
            let statusRes = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${decryptedToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ publish_id: pPost.externalPostId }),
            });

            let statusData = await statusRes.json().catch(() => ({}));

            const isAuthError =
              statusRes.status === 401 ||
              statusData.error?.code === 'access_token_invalid' ||
              statusData.error?.code === 'token_expired';

            // Attempt token refresh on HTTP 401 / access_token_invalid only if refresh token is available (at most once)
            if (isAuthError) {
              let refreshedSuccessfully = false;
              if (decryptedRefreshToken) {
                try {
                  console.log(`[Refresh TikTok Status] Attempting token refresh for @${pPost.socialAccount.username}...`);
                  const refreshRes = await refreshTikTokToken(decryptedRefreshToken);
                  if (refreshRes && refreshRes.accessToken) {
                    decryptedToken = refreshRes.accessToken;
                    const newEncryptedAccess = encryptToken(refreshRes.accessToken);
                    const newEncryptedRefresh = refreshRes.refreshToken
                      ? encryptToken(refreshRes.refreshToken)
                      : rawRefreshToken;
                    const newExpiresAt = new Date(Date.now() + (refreshRes.expiresIn || 86400) * 1000);

                    if (pPost.socialAccount.token?.id) {
                      await prisma.oAuthToken.update({
                        where: { id: pPost.socialAccount.token.id },
                        data: {
                          accessToken: newEncryptedAccess,
                          refreshToken: newEncryptedRefresh,
                          expiresAt: newExpiresAt,
                        },
                      });
                    }

                    await prisma.socialAccount.update({
                      where: { id: pPost.socialAccountId },
                      data: { status: 'CONNECTED' },
                    });

                    // Retry status request at most once with refreshed access token
                    statusRes = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
                      method: 'POST',
                      headers: {
                        Authorization: `Bearer ${decryptedToken}`,
                        'Content-Type': 'application/json',
                      },
                      body: JSON.stringify({ publish_id: pPost.externalPostId }),
                    });
                    statusData = await statusRes.json().catch(() => ({}));
                    refreshedSuccessfully = true;
                  }
                } catch (refreshErr: any) {
                  console.error('[Refresh TikTok Status] Token refresh failed:', refreshErr?.message || refreshErr);
                }
              }

              // If refresh was not possible or failed:
              if (!refreshedSuccessfully && (statusRes.status === 401 || statusData.error?.code === 'access_token_invalid' || statusData.error?.code === 'token_expired')) {
                const expiredMsg = 'TikTok connection expired — reconnect required';
                tiktokResponses[pPost.id] = {
                  error: { code: 'connection_expired', message: expiredMsg },
                };

                await prisma.socialAccount.update({
                  where: { id: pPost.socialAccountId },
                  data: { status: 'NEEDS_RECONNECTION' },
                });

                // Preserve INBOX_DRAFT if completed earlier, but update error message to show connection expired
                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: {
                    status: pPost.status === 'INBOX_DRAFT' ? 'INBOX_DRAFT' : 'FAILED',
                    errorMessage: expiredMsg,
                  },
                });
                continue;
              }
            }

            tiktokResponses[pPost.id] = statusData;

            if (statusRes.ok && statusData.data) {
              const rawStatus = statusData.data.status || '';
              const publicPostId =
                statusData.data.public_post_id ||
                (Array.isArray(statusData.data.public_post_ids) ? statusData.data.public_post_ids[0] : null) ||
                statusData.data.video_id;
              const failReason = statusData.data.fail_reason;

              const isPublished =
                rawStatus === 'PUBLISH_COMPLETE' ||
                rawStatus === 'SUCCESS' ||
                rawStatus === 'PUBLISHED';

              if (isPublished) {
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
                    errorMessage: null,
                    externalPostUrl: postUrl,
                  },
                });
              } else if (rawStatus === 'FAILED') {
                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: {
                    status: 'FAILED',
                    errorMessage: failReason || 'TikTok publishing failed during processing.',
                  },
                });
              } else if (rawStatus === 'SEND_TO_USER_INBOX') {
                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: {
                    status: 'INBOX_DRAFT',
                    errorMessage: 'Sent to TikTok Creator Inbox (Draft upload)',
                  },
                });
              } else {
                // If the post was already completed as INBOX_DRAFT, NEVER change it back to PROCESSING!
                const isAlreadyInboxDraft = pPost.status === 'INBOX_DRAFT';
                const nextStatus = isAlreadyInboxDraft ? 'INBOX_DRAFT' : 'PROCESSING';
                const statusMessage = isAlreadyInboxDraft
                  ? (pPost.errorMessage || 'Sent to TikTok Creator Inbox (Draft upload)')
                  : (rawStatus === 'PROCESSING_UPLOAD' || rawStatus === 'PROCESSING_DOWNLOAD'
                      ? 'TikTok video is currently processing on TikTok servers...'
                      : `TikTok Status: ${rawStatus}`);

                await prisma.platformPost.update({
                  where: { id: pPost.id },
                  data: {
                    status: nextStatus,
                    errorMessage: statusMessage,
                  },
                });
              }
            } else if (!statusRes.ok || statusData.error) {
              const apiErrMsg = statusData.error?.message || statusData.error?.code || 'TikTok status request returned an error';
              await prisma.platformPost.update({
                where: { id: pPost.id },
                data: {
                  status: pPost.status === 'INBOX_DRAFT' ? 'INBOX_DRAFT' : 'FAILED',
                  errorMessage: apiErrMsg,
                },
              });
            }
          } catch (err: any) {
            console.error('[Refresh TikTok Status Error]:', err?.message || err);
          }
        }
      }
    }

    // Refresh contentPost status after updating platformPosts
    const updatedPlatformPosts = await prisma.platformPost.findMany({
      where: { contentPostId: contentPost.id },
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

    let finalStatus = contentPost.status;
    if (publishedCount === updatedPlatformPosts.length && publishedCount > 0) {
      finalStatus = 'PUBLISHED';
    } else if (inboxDraftCount === updatedPlatformPosts.length && inboxDraftCount > 0) {
      finalStatus = 'INBOX_DRAFT';
    } else if (publishedCount + inboxDraftCount === updatedPlatformPosts.length && (publishedCount > 0 || inboxDraftCount > 0)) {
      finalStatus = publishedCount > 0 ? 'PUBLISHED' : 'INBOX_DRAFT';
    } else if (failCount === updatedPlatformPosts.length && failCount > 0) {
      finalStatus = 'FAILED';
    } else if (processingCount > 0 && failCount === 0) {
      finalStatus = 'PROCESSING';
    } else if (failCount > 0) {
      finalStatus = 'PARTIALLY_FAILED';
    }

    const updatedContentPost = await prisma.contentPost.update({
      where: { id: contentPost.id },
      data: {
        status: finalStatus,
        publishedAt: finalStatus === 'PUBLISHED' ? (contentPost.publishedAt || new Date()) : contentPost.publishedAt,
      },
      include: {
        mediaAsset: true,
        platformPosts: {
          include: {
            socialAccount: true,
          },
        },
      },
    });

    return NextResponse.json({
      success: true,
      post: updatedContentPost,
      tiktokApiResponses: tiktokResponses,
    });
  } catch (error: any) {
    console.error('[Refresh Post Status Exception]:', error);
    return NextResponse.json({ error: error.message || 'Failed to refresh post status' }, { status: 500 });
  }
}

