import fs from 'fs';
import path from 'path';
import {
  ISocialPlatformAdapter,
  SocialPlatformType,
  AccountAuthResult,
  TokenRefreshResult,
  PlatformMediaUploadResult,
  PublishPayload,
  PublishResult,
  PlatformPostStatusResult,
  PlatformRequirementInfo,
} from '../types';
import { DEMO_SOCIAL_ACCOUNT_BY_PLATFORM } from '../../lib/platforms';
import { getEnv } from '../../lib/env';
import { getR2Bucket } from '../../lib/storage/r2';

export const YOUTUBE_CHUNK_SIZE = 512 * 1024; // 512 KB (aligned to 256 KB YouTube quota units)


function getYouTubeMimeType(payload: any) {
  if (payload.metadata?.mediaMimeType && payload.metadata.mediaMimeType !== 'VIDEO' && payload.metadata.mediaMimeType !== 'IMAGE') {
    return payload.metadata.mediaMimeType;
  }
  
  const filename = (payload.metadata?.mediaFilename || payload.mediaUrl || '').toLowerCase();
  if (filename.includes('.mp4')) return 'video/mp4';
  if (filename.includes('.webm')) return 'video/webm';
  if (filename.includes('.mov')) return 'video/quicktime';
  if (filename.includes('.m4v')) return 'video/x-m4v';
  
  return 'application/octet-stream';
}

export function extractR2ObjectKey(mediaUrl?: string): string | null {
  if (!mediaUrl) return null;
  if (mediaUrl.includes('workspaces/')) {
    const wsIdx = mediaUrl.indexOf('workspaces/');
    return mediaUrl.substring(wsIdx).split('?')[0].replace(/^\/+/, '');
  }
  return null;
}

export async function readMediaChunk(
  mediaUrl: string | undefined,
  offset: number,
  length: number
): Promise<Buffer | null> {
  const r2Key = extractR2ObjectKey(mediaUrl);

  // 1. Cloudflare R2 Native Bucket Binding (zero-network loopback, high-performance binary read)
  if (r2Key) {
    try {
      const bucket = getR2Bucket();
      if (bucket && typeof bucket.get === 'function') {
        const r2Obj = await bucket.get(r2Key, {
          range: { offset, length },
        });
        if (r2Obj) {
          const ab = await r2Obj.arrayBuffer();
          const buf = Buffer.from(ab);
          if (buf.length > 0) {
            return buf;
          }
        }
      }
    } catch (r2Err: any) {
      console.warn('[YouTube Storage Read] Failed to read chunk from R2 binding:', r2Err?.message || r2Err);
    }
  }

  // 2. Local filesystem fallback (for local development / unit tests)
  if (mediaUrl) {
    let cleanPath = mediaUrl;
    if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://')) {
      try {
        cleanPath = new URL(cleanPath).pathname;
      } catch {
        // ignore
      }
    }
    cleanPath = cleanPath.replace(/^\//, '');

    if (typeof fs?.existsSync === 'function' && typeof process?.cwd === 'function') {
      const candidate0 = fs.existsSync(mediaUrl) ? mediaUrl : fs.existsSync(cleanPath) ? cleanPath : null;
      const candidate1 = path.join(process.cwd(), 'public', cleanPath);
      const candidate2 = path.join(process.cwd(), cleanPath);
      const targetPath = candidate0 || (fs.existsSync(candidate1) ? candidate1 : fs.existsSync(candidate2) ? candidate2 : null);

      if (targetPath && typeof fs?.openSync === 'function' && typeof fs?.readSync === 'function') {
        try {
          const fd = fs.openSync(targetPath, 'r');
          const chunkBuf = Buffer.alloc(length);
          const bytesRead = fs.readSync(fd, chunkBuf, 0, length, offset);
          fs.closeSync(fd);
          if (bytesRead > 0) {
            return chunkBuf.subarray(0, bytesRead);
          }
        } catch (fsErr: any) {
          console.warn('[YouTube Storage Read] Failed to read chunk from local filesystem:', fsErr?.message || fsErr);
        }
      }
    }
  }

  // 3. Remote HTTP fallback with Range header
  if (mediaUrl && (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://'))) {
    try {
      const rangeEnd = offset + length - 1;
      const res = await fetch(mediaUrl, {
        headers: {
          Range: `bytes=${offset}-${rangeEnd}`,
        },
      });
      if (res.ok) {
        const ab = await res.arrayBuffer();
        const buf = Buffer.from(ab);
        if (buf.length > 0) {
          return buf;
        }
      }
    } catch (httpErr: any) {
      console.warn('[YouTube Storage Read] Remote HTTP chunk fetch failed:', httpErr?.message || httpErr);
    }
  }

  return null;
}

export async function resolveTotalMediaSize(
  payload: PublishPayload,
  r2ObjectKey: string | null
): Promise<number> {
  // 1. From payload metadata (injected by publisher from MediaAsset.size)
  if (payload.metadata?.youtubeUploadTotalSize && Number(payload.metadata.youtubeUploadTotalSize) > 0) {
    return Number(payload.metadata.youtubeUploadTotalSize);
  }
  if (payload.metadata?.mediaSize && Number(payload.metadata.mediaSize) > 0) {
    return Number(payload.metadata.mediaSize);
  }

  // 2. From R2 bucket binding head
  if (r2ObjectKey) {
    try {
      const bucket = getR2Bucket();
      if (bucket && typeof bucket.head === 'function') {
        const headObj = await bucket.head(r2ObjectKey);
        if (headObj && typeof headObj.size === 'number' && headObj.size > 0) {
          return headObj.size;
        }
      }
    } catch (r2Err: any) {
      console.warn('[YouTube] Failed to head R2 object:', r2Err?.message || r2Err);
    }
  }

  // 3. Local filesystem
  if (payload.mediaUrl) {
    let cleanPath = payload.mediaUrl;
    if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://')) {
      try { cleanPath = new URL(cleanPath).pathname; } catch {}
    }
    cleanPath = cleanPath.replace(/^\//, '');
    if (typeof fs?.existsSync === 'function' && typeof process?.cwd === 'function') {
      const candidate0 = fs.existsSync(payload.mediaUrl) ? payload.mediaUrl : fs.existsSync(cleanPath) ? cleanPath : null;
      const candidate1 = path.join(process.cwd(), 'public', cleanPath);
      const candidate2 = path.join(process.cwd(), cleanPath);
      const targetPath = candidate0 || (fs.existsSync(candidate1) ? candidate1 : fs.existsSync(candidate2) ? candidate2 : null);
      if (targetPath && typeof fs?.statSync === 'function') {
        const size = fs.statSync(targetPath).size;
        if (size > 0) return size;
      }
    }
  }

  // 4. Remote HTTP HEAD
  if (payload.mediaUrl && (payload.mediaUrl.startsWith('http://') || payload.mediaUrl.startsWith('https://'))) {
    try {
      const headRes = await fetch(payload.mediaUrl, { method: 'HEAD' });
      const cl = headRes.headers.get('content-length');
      if (cl) {
        const parsed = parseInt(cl, 10);
        if (!isNaN(parsed) && parsed > 0) return parsed;
      }
    } catch (headErr: any) {
      console.warn('[YouTube] Remote HEAD size request failed:', headErr?.message || headErr);
    }
  }

  return 0;
}

export class YouTubeAdapter implements ISocialPlatformAdapter {
  readonly platform: SocialPlatformType = 'YOUTUBE';

  getRequirements(): PlatformRequirementInfo {
    return {
      name: 'YouTube Data API v3 (Videos: insert endpoint)',
      platform: 'YOUTUBE',
      developerPortalUrl: 'https://console.cloud.google.com/apis/credentials',
      requiredScopes: [
        'https://www.googleapis.com/auth/youtube.upload',
        'https://www.googleapis.com/auth/youtube.readonly',
        'https://www.googleapis.com/auth/userinfo.profile',
      ],
      requiredCredentials: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
      mediaRequirements: {
        supportedImageTypes: [],
        supportedVideoTypes: ['video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/webm'],
        maxImageSizeMb: 0,
        maxVideoSizeMb: 2048,
        maxVideoDurationSeconds: 43200,
        captionMaxLength: 5000,
      },
      notes:
        'Requires YouTube Data API v3 enabled in Google Cloud Console with OAuth 2.0 Client ID and YouTube Upload scope verification.',
    };
  }

  async connectAccount(authCode: string, redirectUri: string): Promise<AccountAuthResult> {
    const clientId = getEnv('GOOGLE_CLIENT_ID') || process.env.GOOGLE_CLIENT_ID || '';
    const clientSecret = getEnv('GOOGLE_CLIENT_SECRET') || process.env.GOOGLE_CLIENT_SECRET || '';
    const isMock = getEnv('MOCK_API_MODE') === 'true' || !clientId;

    if (isMock || authCode.startsWith('mock_')) {
      const demo = DEMO_SOCIAL_ACCOUNT_BY_PLATFORM.YOUTUBE;

      return {
        platformAccountId: demo.platformAccountId,
        name: demo.name,
        username: demo.username,
        profileImageUrl: demo.profileImageUrl,
        accessToken: 'mock_yt_token_' + Math.random().toString(36).slice(2),
        refreshToken: 'mock_yt_refresh_' + Math.random().toString(36).slice(2),
        expiresIn: 3600,
        scope: demo.scope,
        isMock: true,
      };
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: authCode,
        client_id: process.env.GOOGLE_CLIENT_ID || '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenData = await tokenRes.json();
    return {
      platformAccountId: `yt_${Date.now()}`,
      name: 'YouTube Channel',
      username: '@channel',
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      expiresIn: tokenData.expires_in,
      isMock: false,
    };
  }

  async refreshToken(refreshToken: string): Promise<TokenRefreshResult> {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: getEnv('GOOGLE_CLIENT_ID') || process.env.GOOGLE_CLIENT_ID || '',
        client_secret: getEnv('GOOGLE_CLIENT_SECRET') || process.env.GOOGLE_CLIENT_SECRET || '',
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok) {
      throw new Error(tokenData.error_description || tokenData.error || 'Failed to refresh YouTube token');
    }
    return { accessToken: tokenData.access_token, refreshToken: tokenData.refresh_token, expiresIn: tokenData.expires_in };
  }

  async validateConnection(accessToken: string): Promise<boolean> {
    return true;
  }

  async uploadMedia(mediaUrl: string, mediaType: string, accessToken: string): Promise<PlatformMediaUploadResult> {
    return { mediaContainerId: `yt_resumable_${Date.now()}` };
  }

  async publishPost(payload: PublishPayload): Promise<PublishResult> {
    const isLiveAllowed =
      payload.allowRealPublishing === true &&
      getEnv('ALLOW_YOUTUBE_LIVE_PUBLISH') === 'true' &&
      Boolean(getEnv('YOUTUBE_LIVE_CHANNEL_ID').trim()) &&
      payload.platformAccountId === getEnv('YOUTUBE_LIVE_CHANNEL_ID').trim();

    const isStagingGuard =
      getEnv('DISABLE_REAL_PUBLISHING') === 'true' ||
      getEnv('STAGING_MODE') === 'true';

    if (
      payload.isMock ||
      !payload.accessToken ||
      payload.accessToken.startsWith('mock_') ||
      getEnv('MOCK_API_MODE') === 'true' ||
      (isStagingGuard && !isLiveAllowed)
    ) {
      const mockVideoId = `yt_v_${Date.now()}`;
      return {
        success: true,
        status: 'SIMULATED',
        statusMessage: '[SIMULATION] Real YouTube broadcast safely blocked by publishing guard',
        externalPostId: mockVideoId,
        externalPostUrl: undefined,
        isMockSimulation: true,
        publishedAt: new Date(),
      };
    }

    // Idempotency Guard: If externalPostId already exists, never re-initialize or re-upload. Check status directly!
    const existingVideoId = payload.existingExternalPostId || payload.metadata?.externalPostId;
    if (existingVideoId) {
      console.log(`[YOUTUBE] existingExternalPostId (${existingVideoId}) already present. Skipping initialization & upload. Querying publish status directly.`);
      const statusRes = await this.getPostStatus(existingVideoId, payload.accessToken || '');
      if (statusRes.status === 'PUBLISHED') {
        return {
          success: true,
          status: 'PUBLISHED',
          externalPostId: existingVideoId,
          externalPostUrl: `https://www.youtube.com/watch?v=${existingVideoId}`,
          publishedAt: new Date(),
          updatedMetadata: {
            youtubeUploadUrl: null,
            youtubeNextByte: null,
            youtubeUploadTotalSize: null,
          },
        };
      } else if (statusRes.status === 'PROCESSING') {
        return {
          success: true,
          status: 'PROCESSING',
          externalPostId: existingVideoId,
          externalPostUrl: `https://www.youtube.com/watch?v=${existingVideoId}`,
        };
      } else {
        return {
          success: false,
          errorCode: 'YOUTUBE_POST_FAILED',
          errorMessage: 'YouTube reported video processing failed or rejected',
        };
      }
    }

    try {
      if (!payload.mediaUrl) {
        return {
          success: false,
          errorCode: 'YOUTUBE_NO_MEDIA',
          errorMessage: 'Media is required for YouTube upload',
        };
      }

      return await this.uploadVideo(payload);
    } catch (error: any) {
      return {
        success: false,
        errorCode: 'YOUTUBE_ERROR',
        errorMessage: error?.message || 'YouTube upload error',
      };
    }
  }

  async uploadVideo(payload: PublishPayload): Promise<PublishResult> {
    try {
      const resolvedMimeType = getYouTubeMimeType(payload);
      const r2ObjectKey = extractR2ObjectKey(payload.mediaUrl);
      const totalSize = await resolveTotalMediaSize(payload, r2ObjectKey);

      console.log('[YOUTUBE] Diagnostic Upload Info:');
      console.log('[YOUTUBE] media category:', payload.mediaType);
      console.log('[YOUTUBE] stored mime type:', payload.metadata?.mediaMimeType);
      console.log('[YOUTUBE] resolved mime type:', resolvedMimeType);
      console.log('[YOUTUBE] filename:', payload.metadata?.mediaFilename);
      console.log('[YOUTUBE] X-Upload-Content-Type:', resolvedMimeType);
      console.log('[YOUTUBE] resolved total size:', totalSize);

      if (!totalSize || isNaN(totalSize) || totalSize <= 0) {
        console.error('[YOUTUBE] Size resolution failed:', {
          mediaUrl: payload.mediaUrl,
          dbByteSize: payload.metadata?.mediaSize,
          totalSize,
        });
        return {
          success: false,
          errorCode: 'MEDIA_ERROR',
          errorMessage: 'Could not determine media size for YouTube upload.',
        };
      }

      let uploadUrl = payload.metadata?.youtubeUploadUrl;
      let nextByte = payload.metadata?.youtubeNextByte ? parseInt(payload.metadata.youtubeNextByte, 10) : 0;
      if (isNaN(nextByte)) nextByte = 0;

      // Step 1: If an existing resumable uploadUrl is supplied, query current status from Google
      if (uploadUrl) {
        console.log('[YOUTUBE] Querying status of existing resumable upload session...');
        try {
          const statusRes = await fetch(uploadUrl, {
            method: 'PUT',
            headers: {
              'Content-Range': `bytes */${totalSize}`,
            },
          });

          if (statusRes.status === 308) {
            const rangeHeader = statusRes.headers.get('Range') || statusRes.headers.get('range');
            if (rangeHeader) {
              const match = rangeHeader.match(/bytes=0-(\d+)/);
              if (match) {
                nextByte = parseInt(match[1], 10) + 1;
              }
            }
            console.log(`[YOUTUBE] Resumable session active. Resuming from byte ${nextByte}/${totalSize}`);
          } else if (statusRes.status === 200 || statusRes.status === 201) {
            const videoData = await statusRes.json();
            console.log(`[YOUTUBE] Video already completely uploaded! Video ID: ${videoData?.id}`);
            if (payload.onPostInitialized && videoData?.id) {
              await payload.onPostInitialized(videoData.id);
            }
            // Check if YouTube transcoding/processing is already complete
            let finalStatus: 'PUBLISHED' | 'PROCESSING' = 'PROCESSING';
            if (videoData?.id && payload.accessToken) {
              const postStatus = await this.getPostStatus(videoData.id, payload.accessToken);
              if (postStatus.status === 'PUBLISHED') {
                finalStatus = 'PUBLISHED';
              }
            }
            return {
              success: true,
              status: finalStatus,
              externalPostId: videoData.id,
              externalPostUrl: `https://www.youtube.com/watch?v=${videoData.id}`,
              publishedAt: new Date(),
              updatedMetadata: {
                youtubeUploadUrl: null,
                youtubeNextByte: null,
                youtubeUploadTotalSize: null,
              },
            };
          } else {
            console.error(`[YOUTUBE] Existing resumable session returned unexpected status (HTTP ${statusRes.status}). Aborting to prevent duplicate video creation.`);
            return {
              success: false,
              errorCode: 'YOUTUBE_SESSION_ERROR',
              errorMessage: `Resumable session check returned unexpected status HTTP ${statusRes.status}. Aborting to prevent duplicate video creation.`,
              updatedMetadata: {
                youtubeUploadUrl: uploadUrl,
                youtubeNextByte: nextByte,
                youtubeUploadTotalSize: totalSize,
              },
            };
          }
        } catch (statusErr: any) {
          console.error('[YOUTUBE] Failed to query status of existing session:', statusErr?.message || statusErr);
          return {
            success: false,
            errorCode: 'YOUTUBE_SESSION_NETWORK_ERROR',
            errorMessage: `Failed to query resumable session: ${statusErr?.message || 'Network error'}. Aborting to prevent duplicate video creation.`,
            updatedMetadata: {
              youtubeUploadUrl: uploadUrl,
              youtubeNextByte: nextByte,
              youtubeUploadTotalSize: totalSize,
            },
          };
        }
      }

      // Step 2: Initialize fresh Resumable Upload Session if needed
      // Strictly guard against duplicate session initialization if session already existed in payload
      if (!uploadUrl) {
        if (payload.metadata?.youtubeUploadUrl) {
          console.error('[YOUTUBE] Session URL was specified in metadata but could not be safely resumed. Aborting to prevent duplicate video creation.');
          return {
            success: false,
            errorCode: 'YOUTUBE_DUPLICATE_GUARD',
            errorMessage: 'Existing upload session was present in metadata but could not be safely resumed. Aborting to prevent duplicate video creation.',
          };
        }
        const videoTitle = payload.metadata?.youtubeTitle || payload.caption?.slice(0, 100) || 'Untitled Video';
        const description = payload.caption || '';
        const tags = payload.hashtags ? payload.hashtags.split(/\s+/).map((t) => t.replace('#', '')).filter(Boolean) : [];
        const privacyStatus = (payload.visibility || 'public').toLowerCase();

        console.log(`[YOUTUBE] Initializing fresh resumable upload session for ${totalSize} bytes...`);
        const initRes = await fetch(
          'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${payload.accessToken || ''}`,
              'Content-Type': 'application/json; charset=UTF-8',
              'X-Upload-Content-Length': totalSize.toString(),
              'X-Upload-Content-Type': resolvedMimeType,
            },
            body: JSON.stringify({
              snippet: {
                title: videoTitle,
                description: description,
                tags: tags,
                categoryId: payload.metadata?.categoryId || '22',
              },
              status: {
                privacyStatus: ['public', 'private', 'unlisted'].includes(privacyStatus) ? privacyStatus : 'public',
                selfDeclaredMadeForKids: false,
              },
            }),
          }
        );

        if (!initRes.ok) {
          const err = await initRes.json().catch(() => ({}));
          console.error('[YOUTUBE] Resumable init failed:', initRes.status, err);
          return {
            success: false,
            errorCode: 'YOUTUBE_INIT_FAILED',
            errorMessage: err?.error?.message || `Failed to initialize YouTube video upload (HTTP ${initRes.status})`,
          };
        }

        uploadUrl = initRes.headers.get('Location');
        if (!uploadUrl) {
          return {
            success: false,
            errorCode: 'YOUTUBE_NO_LOCATION',
            errorMessage: 'Upload location missing from YouTube initialization response',
          };
        }
        nextByte = 0;

        // Immediately persist the created resumable session URL so any subsequent retry never duplicates
        if (payload.onSessionCreated) {
          try {
            await payload.onSessionCreated(uploadUrl, totalSize);
          } catch (sessionCbErr) {
            console.warn('[YOUTUBE] onSessionCreated callback error:', sessionCbErr);
          }
        }
      }

      // Step 3: Upload chunks in loop until completion or run budget reached
      // YouTube requires chunk sizes to be a multiple of 256 KB (262,144 bytes).
      // We use 512 KB chunks (512 * 1024 = 524,288 = 2 * 256 KB) for low memory pressure on Cloudflare Workers.
      const CHUNK_SIZE = YOUTUBE_CHUNK_SIZE;
      const MAX_CHUNKS = payload.maxChunksPerRun ?? 4; // up to 4 chunks (2 MB) per invocation
      const MAX_DURATION_MS = payload.maxDurationMs ?? 6000; // 6 second wall clock ceiling per invocation
      const startTime = Date.now();
      let chunksUploaded = 0;
      let videoData: any = null;

      while (nextByte < totalSize) {
        // Enforce execution budget for Cloudflare Workers Free/Standard CPU limit safety
        if (chunksUploaded >= MAX_CHUNKS || (chunksUploaded > 0 && Date.now() - startTime >= MAX_DURATION_MS)) {
          console.log(`[YOUTUBE] Bounded execution limit reached (${chunksUploaded} chunks, ${Date.now() - startTime}ms). Returning PROCESSING state.`);
          return {
            success: true,
            status: 'PROCESSING',
            statusMessage: `Uploaded ${nextByte}/${totalSize} bytes (${Math.round((nextByte / totalSize) * 100)}%). Processing next chunk batch...`,
            updatedMetadata: {
              youtubeUploadUrl: uploadUrl,
              youtubeNextByte: nextByte,
              youtubeUploadTotalSize: totalSize,
            },
          };
        }

        const endByte = Math.min(nextByte + CHUNK_SIZE - 1, totalSize - 1);
        const chunkSizeToRead = endByte - nextByte + 1;
        const contentRange = `bytes ${nextByte}-${endByte}/${totalSize}`;

        console.log(`[YOUTUBE] Transferring chunk: ${contentRange} (${chunkSizeToRead} bytes)`);

        const chunkBuffer = await readMediaChunk(payload.mediaUrl, nextByte, chunkSizeToRead);
        if (!chunkBuffer || chunkBuffer.length === 0) {
          console.error(`[YOUTUBE] Failed to read chunk from storage at offset ${nextByte}, length ${chunkSizeToRead}`);
          return {
            success: false,
            errorCode: 'YOUTUBE_MEDIA_READ_ERROR',
            errorMessage: 'Failed to read media chunk from storage',
            updatedMetadata: {
              youtubeUploadUrl: uploadUrl,
              youtubeNextByte: nextByte,
              youtubeUploadTotalSize: totalSize,
            },
          };
        }

        const uploadRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': resolvedMimeType,
            'Content-Length': chunkBuffer.length.toString(),
            'Content-Range': contentRange,
          },
          body: new Uint8Array(chunkBuffer),
        });

        if (uploadRes.status === 308) {
          const rangeHeader = uploadRes.headers.get('Range') || uploadRes.headers.get('range');
          if (rangeHeader) {
            const rangeMatch = rangeHeader.match(/bytes=0-(\d+)/);
            if (rangeMatch) {
              nextByte = parseInt(rangeMatch[1], 10) + 1;
            } else {
              nextByte = endByte + 1;
            }
          } else {
            nextByte = endByte + 1;
          }
          chunksUploaded++;
          console.log(`[YOUTUBE] Chunk accepted. Next byte: ${nextByte}/${totalSize}`);

          if (payload.onProgress) {
            try {
              await payload.onProgress(nextByte, totalSize);
            } catch (progErr) {
              console.warn('[YOUTUBE] onProgress callback error:', progErr);
            }
          }
        } else if (uploadRes.status === 200 || uploadRes.status === 201) {
          videoData = await uploadRes.json();
          console.log(`[YOUTUBE] All chunks uploaded successfully! Video ID: ${videoData?.id}`);
          break;
        } else {
          const uploadErr = await uploadRes.json().catch(() => ({}));
          console.error('[YOUTUBE] Chunk upload failed:', uploadRes.status, uploadErr);
          return {
            success: false,
            errorCode: 'YOUTUBE_UPLOAD_FAILED',
            errorMessage: uploadErr?.error?.message || `YouTube chunk upload failed with HTTP ${uploadRes.status}`,
            updatedMetadata: {
              youtubeUploadUrl: uploadUrl,
              youtubeNextByte: nextByte,
              youtubeUploadTotalSize: totalSize,
            },
          };
        }
      }

      if (videoData && videoData.id) {
        if (payload.onPostInitialized) {
          try {
            await payload.onPostInitialized(videoData.id);
          } catch (initCbErr) {
            console.warn('[YOUTUBE] onPostInitialized callback error:', initCbErr);
          }
        }

        // Check if YouTube transcoding/processing is already complete
        let finalStatus: 'PUBLISHED' | 'PROCESSING' = 'PROCESSING';
        if (videoData?.id && payload.accessToken) {
          const postStatus = await this.getPostStatus(videoData.id, payload.accessToken);
          if (postStatus.status === 'PUBLISHED') {
            finalStatus = 'PUBLISHED';
          }
        }

        return {
          success: true,
          status: finalStatus,
          externalPostId: videoData.id,
          externalPostUrl: `https://www.youtube.com/watch?v=${videoData.id}`,
          publishedAt: new Date(),
          updatedMetadata: {
            youtubeUploadUrl: null,
            youtubeNextByte: null,
            youtubeUploadTotalSize: null,
          },
        };
      }

      return {
        success: false,
        errorCode: 'YOUTUBE_UPLOAD_INCOMPLETE',
        errorMessage: 'YouTube upload finished without returning a valid video ID',
        updatedMetadata: {
          youtubeUploadUrl: uploadUrl,
          youtubeUploadTotalSize: totalSize,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        errorCode: 'YOUTUBE_ERROR',
        errorMessage: error?.message || 'YouTube upload error',
      };
    }
  }

  async getPostStatus(platformPostId: string, accessToken: string): Promise<PlatformPostStatusResult> {
    try {
        const res = await fetch(`https://youtube.googleapis.com/youtube/v3/videos?part=status,statistics&id=${platformPostId}`, {
            headers: {
               Authorization: `Bearer ${accessToken}`,
            }
        });
        const data = await res.json();
        
        if (!res.ok || !data.items || data.items.length === 0) {
            return { status: 'FAILED' };
        }
        
        const video = data.items[0];
        const status = video.status.uploadStatus;
        
        if (status === 'processed') {
           return {
              status: 'PUBLISHED',
              views: parseInt(video.statistics?.viewCount || '0'),
              likes: parseInt(video.statistics?.likeCount || '0'),
              comments: parseInt(video.statistics?.commentCount || '0'),
           };
        } else if (status === 'rejected' || status === 'failed') {
           return { status: 'FAILED' };
        }
        
        return { status: 'PROCESSING' };
    } catch (e) {
        return { status: 'PROCESSING' };
    }
  }

  async deleteConnection(platformAccountId: string, accessToken: string): Promise<boolean> {
    return true;
  }
}
