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
import { refreshTikTokToken } from '../../lib/tiktok-oauth';
import { getR2Bucket } from '../../lib/storage/r2';
import {
  TikTokCreatorInfo,
  TIKTOK_MAX_TITLE_LENGTH,
  getTikTokTitleText,
  isTikTokInboxDraftMode,
  validateTikTokDirectPostCompliance,
} from '../../lib/tiktok-compliance';

export type { TikTokCreatorInfo };

/**
 * Calculates chunk_size and total_chunk_count according to TikTok Content Posting API specifications:
 * - Each chunk must be at least 5 MB (5,242,880 bytes) and at most 64 MB (67,108,864 bytes).
 * - Videos with total size < 5 MB must be uploaded as a whole in 1 single chunk (chunk_size = video_size, total_chunk_count = 1).
 * - When total_chunk_count is 1, chunk_size MUST EQUAL video_size.
 * - When total_chunk_count > 1, total_chunk_count MUST equal Math.floor(video_size / chunk_size).
 * - The final chunk can absorb trailing remainder bytes (up to 128 MB).
 * - Files under 20 MB (including 10–20 MB files such as 10.86 MB) cannot be cleanly divided into 10 MB multi-chunks
 *   because Math.floor(fileSize / 10 MB) is 1. Under TikTok specification, declaring total_chunk_count = 1 with a
 *   chunk_size smaller than video_size triggers HTTP 400 "The chunk size is invalid".
 *   Therefore, files under 20 MB are uploaded as a whole (chunk_size = fileSize, total_chunk_count = 1), well within
 *   TikTok's 64 MB single-chunk limit.
 */
export function calculateTikTokChunks(fileSize: number): {
  chunkSize: number;
  totalChunkCount: number;
} {
  const TARGET_CHUNK_SIZE = 10 * 1024 * 1024; // 10 MB
  const MAX_CHUNK_SIZE = 64 * 1024 * 1024; // 64 MB

  if (fileSize <= 0) {
    return { chunkSize: 0, totalChunkCount: 1 };
  }

  // Any file under 20 MB: upload as a single chunk where chunk_size === fileSize.
  // This satisfies both the < 5 MB requirement and the single-chunk rule (chunk_size == video_size when count == 1).
  if (fileSize < 2 * TARGET_CHUNK_SIZE) {
    return {
      chunkSize: fileSize,
      totalChunkCount: 1,
    };
  }

  // Files >= 20 MB: split into chunks of TARGET_CHUNK_SIZE (10 MB).
  let chunkSize = TARGET_CHUNK_SIZE;
  let totalChunkCount = Math.floor(fileSize / chunkSize);

  // TikTok enforces a maximum of 1,000 chunks
  if (totalChunkCount > 1000) {
    chunkSize = Math.min(MAX_CHUNK_SIZE, Math.ceil(fileSize / 1000));
    totalChunkCount = Math.floor(fileSize / chunkSize);
  }

  if (totalChunkCount <= 1) {
    return {
      chunkSize: fileSize,
      totalChunkCount: 1,
    };
  }

  return {
    chunkSize,
    totalChunkCount,
  };
}

export class TikTokAdapter implements ISocialPlatformAdapter {
  readonly platform: SocialPlatformType = 'TIKTOK';

  getRequirements(): PlatformRequirementInfo {
    return {
      name: 'TikTok Content Posting API (Direct Post & Creator Inbox)',
      platform: 'TIKTOK',
      developerPortalUrl: 'https://developers.tiktok.com',
      requiredScopes: ['user.info.basic', 'video.upload', 'video.publish'],
      requiredCredentials: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'],
      mediaRequirements: {
        supportedImageTypes: ['image/jpeg', 'image/png'],
        supportedVideoTypes: ['video/mp4', 'video/quicktime', 'video/webm'],
        maxImageSizeMb: 10,
        maxVideoSizeMb: 500,
        maxVideoDurationSeconds: 600,
        captionMaxLength: TIKTOK_MAX_TITLE_LENGTH,
      },
      notes:
        'Requires approved TikTok Developer app with video.publish & video.upload scopes. Supports Direct Post and Creator Inbox draft workflows.',
    };
  }

  async connectAccount(authCode: string, redirectUri: string): Promise<AccountAuthResult> {
    const isMock = process.env.MOCK_API_MODE === 'true' || !process.env.TIKTOK_CLIENT_KEY;

    if (isMock || authCode.startsWith('mock_')) {
      const demo = DEMO_SOCIAL_ACCOUNT_BY_PLATFORM.TIKTOK;
      return {
        platformAccountId: demo.platformAccountId,
        name: demo.name,
        username: demo.username,
        profileImageUrl: demo.profileImageUrl,
        accessToken: 'mock_tt_token_' + Math.random().toString(36).slice(2),
        refreshToken: 'mock_tt_refresh_' + Math.random().toString(36).slice(2),
        expiresIn: 86400,
        scope: demo.scope,
        isMock: true,
      };
    }

    const tokenUrl = 'https://open.tiktokapis.com/v2/oauth/token/';
    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: process.env.TIKTOK_CLIENT_KEY || '',
        client_secret: process.env.TIKTOK_CLIENT_SECRET || '',
        code: authCode,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      }),
    });

    const data = await res.json();
    return {
      platformAccountId: data.open_id || `tt_${Date.now()}`,
      name: 'TikTok Creator',
      username: 'tiktok_creator',
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      isMock: false,
    };
  }

  async refreshToken(refreshToken: string): Promise<TokenRefreshResult> {
    if (refreshToken.startsWith('mock_') || process.env.MOCK_API_MODE === 'true') {
      return { accessToken: 'mock_refreshed_tt_token', expiresIn: 86400 };
    }
    const result = await refreshTikTokToken(refreshToken);
    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresIn: result.expiresIn,
    };
  }

  async validateConnection(accessToken: string): Promise<boolean> {
    if (accessToken.startsWith('mock_')) return true;
    try {
      const res = await fetch('https://open.tiktokapis.com/v2/user/info/?fields=open_id', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async queryCreatorInfoDetailed(accessToken: string): Promise<TikTokCreatorInfo> {
    if (accessToken.startsWith('mock_') || process.env.MOCK_API_MODE === 'true') {
      return {
        creatorUsername: 'alexrivera_official',
        creatorNickname: 'Alex Rivera',
        privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'],
        commentDisabled: false,
        duetDisabled: false,
        stitchDisabled: false,
        maxVideoPostDurationSec: 600,
        canPost: true,
        fetchedAt: new Date().toISOString(),
      };
    }

    try {
      const res = await fetch('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });

      const data = await res.json().catch(() => ({}));
      const errCode = data?.error?.code;
      const hasApiError = !res.ok || (errCode && errCode !== 'ok');

      if (hasApiError) {
        let rawMsg =
          data?.error?.message ||
          `TikTok creator info request failed (HTTP ${res.status})`;
        rawMsg = String(rawMsg).replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');
        const normalizedCode = String(errCode || `HTTP_${res.status}`);
        let userFriendlyError = rawMsg;

        if (normalizedCode === 'spam_risk_too_many_posts') {
          userFriendlyError = 'TikTok daily posting limit reached for this creator account. Please try again later.';
        } else if (normalizedCode === 'spam_risk_user_banned_from_posting') {
          userFriendlyError = 'This TikTok creator account is currently restricted from posting by TikTok.';
        } else if (normalizedCode === 'reached_active_user_cap') {
          userFriendlyError = 'TikTok app active user cap reached. Please try again later.';
        } else if (res.status === 401 || normalizedCode === 'access_token_invalid') {
          userFriendlyError = 'TikTok authorization expired or invalid. Please reconnect your TikTok account.';
        }

        console.warn('[TikTok Creator Info Error]:', normalizedCode, rawMsg);
        return {
          privacyLevelOptions: [],
          commentDisabled: true,
          duetDisabled: true,
          stitchDisabled: true,
          canPost: false,
          errorCode: normalizedCode,
          errorMessage: userFriendlyError,
          fetchedAt: new Date().toISOString(),
        };
      }

      const info = data.data || {};
      const hasExplicitPrivacyList =
        Array.isArray(info.privacy_level_options) ||
        Array.isArray(info.privacy_levelOptions);
      const privacyOptions = Array.isArray(info.privacy_level_options)
        ? info.privacy_level_options
        : Array.isArray(info.privacy_levelOptions)
        ? info.privacy_levelOptions
        : undefined;
      const maxDuration =
        typeof info.max_video_post_duration_sec === 'number'
          ? info.max_video_post_duration_sec
          : typeof info.maxVideoPostDurationSec === 'number'
          ? info.maxVideoPostDurationSec
          : 600;

      const canPost = hasExplicitPrivacyList ? (privacyOptions?.length || 0) > 0 : true;
      return {
        creatorUsername: info.creator_username,
        creatorNickname: info.creator_nickname,
        creatorAvatarUrl: info.creator_avatar_url,
        privacyLevelOptions: privacyOptions,
        commentDisabled: Boolean(info.comment_disabled),
        duetDisabled: Boolean(info.duet_disabled),
        stitchDisabled: Boolean(info.stitch_disabled),
        maxVideoPostDurationSec: maxDuration,
        canPost,
        ...(canPost
          ? {}
          : {
              errorCode: 'TIKTOK_NO_PRIVACY_OPTIONS',
              errorMessage: 'TikTok did not return any permitted privacy options for this creator account.',
            }),
        fetchedAt: new Date().toISOString(),
      };
    } catch (e: any) {
      const safeErr = String(e?.message || 'Network error').replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');
      console.error('[TikTok Creator Info Exception]:', safeErr);
      return {
        privacyLevelOptions: [],
        commentDisabled: true,
        duetDisabled: true,
        stitchDisabled: true,
        canPost: false,
        errorCode: 'TIKTOK_CREATOR_INFO_UNAVAILABLE',
        errorMessage: `Unable to verify TikTok creator posting info: ${safeErr}`,
        fetchedAt: new Date().toISOString(),
      };
    }
  }

  async queryCreatorInfo(accessToken: string): Promise<TikTokCreatorInfo | null> {
    const detailed = await this.queryCreatorInfoDetailed(accessToken);
    if (!detailed.canPost) {
      return null;
    }
    return detailed;
  }

  async uploadMedia(mediaUrl: string, mediaType: string, accessToken: string): Promise<PlatformMediaUploadResult> {
    return { mediaContainerId: `tt_upload_${Date.now()}` };
  }

  async publishPost(payload: PublishPayload): Promise<PublishResult> {
    const isLiveDemoEnabled = (process.env.ALLOW_TIKTOK_LIVE_DEMO || '').trim() === 'true';
    if (
      payload.isMock ||
      payload.accessToken.startsWith('mock_') ||
      process.env.MOCK_API_MODE === 'true' ||
      (!isLiveDemoEnabled && (process.env.DISABLE_REAL_PUBLISHING === 'true' || process.env.STAGING_MODE === 'true'))
    ) {
      const mockId = `tt_v_${Date.now()}`;
      return {
        success: true,
        externalPostId: mockId,
        externalPostUrl: `https://www.tiktok.com/@creator/video/${mockId.slice(-9)}`,
        isMockSimulation: true,
        publishedAt: new Date(),
      };
    }

    // Idempotency Guard: If publish_id already exists, never re-initialize or re-upload. Check status instead!
    const existingPublishId = payload.existingExternalPostId || payload.metadata?.publishId;
    if (existingPublishId) {
      console.log(
        `[TikTok Direct Post] existingExternalPostId (${existingPublishId}) already present. Skipping initialization & upload. Querying publish status directly.`
      );
      return await this.checkExistingPublishStatus(
        existingPublishId,
        payload.accessToken,
        payload.contentType === 'INBOX_DRAFT' ||
          payload.metadata?.postMode === 'INBOX' ||
          payload.metadata?.publishMode === 'INBOX'
      );
    }

    let publishId: string | null = null;

    try {
      // Extract media URL hostname for diagnostics
      let mediaHost = 'unknown';
      if (payload.mediaUrl) {
        try {
          mediaHost = new URL(payload.mediaUrl).hostname;
        } catch {
          mediaHost = 'local_relative';
        }
      }

      console.log(
        `[TikTok Direct Post] Initiating publish. Host: ${mediaHost}, Account: Real OAuth, ContentType: ${payload.contentType || 'POST'}`
      );

      // 1. Query creator info & enforce TikTok Direct Post compliance BEFORE loading video binary
      const isInboxDraft = isTikTokInboxDraftMode(payload.contentType, payload.metadata);
      const creatorInfo = await this.queryCreatorInfoDetailed(payload.accessToken);

      const complianceCheck = validateTikTokDirectPostCompliance({
        contentType: payload.contentType,
        visibility: payload.visibility,
        caption: payload.caption,
        hashtags: payload.hashtags,
        metadata: payload.metadata,
        mediaMimeType: payload.mediaType === 'IMAGE' ? 'image/jpeg' : 'video/mp4',
        mediaDurationSeconds:
          typeof payload.metadata?.mediaDurationSeconds === 'number'
            ? payload.metadata.mediaDurationSeconds
            : typeof payload.metadata?.duration === 'number'
            ? payload.metadata.duration
            : undefined,
        creatorInfo,
        requireConsent:
          payload.metadata?.enforceDirectPostCompliance === true ||
          payload.metadata?.tiktokConsentAccepted === false,
        requirePrivacy: true,
        requireCreatorCanPost: true,
      });

      if (!isInboxDraft && !complianceCheck.valid) {
        console.warn(`[TikTok Direct Post Compliance Error] ${complianceCheck.errorCode}: ${complianceCheck.error}`);
        return {
          success: false,
          status: 'FAILED',
          errorCode: complianceCheck.errorCode || 'TIKTOK_COMPLIANCE_ERROR',
          errorMessage: complianceCheck.error || 'TikTok Direct Post compliance validation failed.',
        };
      }

      // 2. Resolve video source & buffer (Cloudflare R2 Native Binding -> Local File -> Remote HTTP)
      let localFilePath: string | null = null;
      let fileSize = 0;
      let videoBuffer: Buffer | null = null;

      // Extract R2 object key if mediaUrl contains workspaces/
      let r2ObjectKey: string | null = null;
      if (payload.mediaUrl && payload.mediaUrl.includes('workspaces/')) {
        const wsIdx = payload.mediaUrl.indexOf('workspaces/');
        r2ObjectKey = payload.mediaUrl.substring(wsIdx).split('?')[0].replace(/^\/+/, '');
      }

      // 2a. Priority: Cloudflare R2 Native Bucket Binding (zero-network loopback, high-performance binary read)
      if (r2ObjectKey) {
        try {
          const bucket = getR2Bucket();
          if (bucket && typeof bucket.get === 'function') {
            console.log(`[TikTok Direct Post] Reading video binary directly from Cloudflare R2 binding for key: ${r2ObjectKey}`);
            const r2Obj = await bucket.get(r2ObjectKey);
            if (r2Obj) {
              const arrayBuffer = await r2Obj.arrayBuffer();
              videoBuffer = Buffer.from(arrayBuffer);
              fileSize = videoBuffer.length;
              console.log(`[TikTok Direct Post] Successfully loaded video binary from R2 (${fileSize} bytes)`);
            } else {
              console.warn(`[TikTok Direct Post] R2 object not found for key: ${r2ObjectKey}`);
            }
          }
        } catch (r2Err: any) {
          console.warn(`[TikTok Direct Post Warning] Failed to read from R2 bucket binding:`, r2Err?.message || r2Err);
        }
      }

      // 2b. Fallback: Local filesystem (for local dev / tests)
      if (!videoBuffer && payload.mediaUrl) {
        let cleanPath = payload.mediaUrl;
        if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://')) {
          try {
            cleanPath = new URL(cleanPath).pathname;
          } catch {
            // ignore
          }
        }
        cleanPath = cleanPath.replace(/^\//, '');
        if (typeof fs?.existsSync === 'function' && typeof process?.cwd === 'function') {
          const candidate1 = path.join(process.cwd(), 'public', cleanPath);
          const candidate2 = path.join(process.cwd(), cleanPath);

          if (fs.existsSync(candidate1)) {
            localFilePath = candidate1;
          } else if (fs.existsSync(candidate2)) {
            localFilePath = candidate2;
          }
        }
        if (localFilePath && typeof fs?.readFileSync === 'function') {
          fileSize = fs.statSync(localFilePath).size;
          videoBuffer = fs.readFileSync(localFilePath);
          console.log(`[TikTok Direct Post] Successfully loaded video binary from local filesystem (${fileSize} bytes)`);
        }
      }

      // 2c. Fallback: Remote HTTP fetch (for presigned URLs / external CDN)
      if (!videoBuffer && payload.mediaUrl && (payload.mediaUrl.startsWith('http://') || payload.mediaUrl.startsWith('https://'))) {
        try {
          const fetchRes = await fetch(payload.mediaUrl);
          if (fetchRes.ok) {
            const arrayBuffer = await fetchRes.arrayBuffer();
            videoBuffer = Buffer.from(arrayBuffer);
            fileSize = videoBuffer.length;
            console.log(`[TikTok Direct Post] Successfully fetched remote media buffer (${fileSize} bytes) from host '${mediaHost}'`);
          } else {
            console.warn(`[TikTok Direct Post Warning] Remote fetch returned HTTP ${fetchRes.status} for ${payload.mediaUrl}`);
          }
        } catch (fetchErr: any) {
          console.warn(`[TikTok Direct Post Warning] Failed to fetch remote media buffer from ${mediaHost}:`, fetchErr?.message);
        }
      }

      // Verify that videoBuffer was successfully obtained before initializing
      if (!videoBuffer || fileSize <= 0) {
        const missingMediaError =
          `TikTok Video Upload Error: Unable to read video binary for FILE_UPLOAD flow. ` +
          `The video file could not be retrieved from Cloudflare R2 storage or media URL. ` +
          `TikTok requires binary FILE_UPLOAD because public domain ownership is unverified on TikTok Developer Portal.`;
        console.error(`[TikTok Direct Post Error] ${missingMediaError}`);
        return {
          success: false,
          errorCode: 'TIKTOK_MEDIA_BUFFER_UNAVAILABLE',
          errorMessage: missingMediaError,
        };
      }

      // Step 3: Compute chunking according to TikTok's official FILE_UPLOAD specification
      const { chunkSize, totalChunkCount } = calculateTikTokChunks(fileSize);

      const sourceInfo = {
        source: 'FILE_UPLOAD',
        video_size: fileSize,
        chunk_size: chunkSize,
        total_chunk_count: totalChunkCount,
      };

      console.log(`[TikTok Direct Post] Using FILE_UPLOAD transfer: video_size=${fileSize}, chunk_size=${chunkSize}, total_chunks=${totalChunkCount} for media host '${mediaHost}'`);

      const requestedPrivacy = complianceCheck.normalizedPrivacy;
      const {
        allowComments,
        allowDuet,
        allowStitch,
        brandContentToggle,
        brandOrganicToggle,
      } = complianceCheck.normalizedMetadata;

      let requestBody: any = isInboxDraft
        ? { source_info: sourceInfo }
        : {
            post_info: {
              title: getTikTokTitleText(payload.caption, payload.hashtags),
              privacy_level: requestedPrivacy,
              disable_comment: !allowComments,
              disable_duet: !allowDuet,
              disable_stitch: !allowStitch,
              brand_content_toggle: brandContentToggle,
              brand_organic_toggle: brandOrganicToggle,
            },
            source_info: sourceInfo,
          };

      const initEndpoint = isInboxDraft
        ? 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/'
        : 'https://open.tiktokapis.com/v2/post/publish/video/init/';

      let res = await fetch(initEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${payload.accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify(requestBody),
      });

      let data = await res.json();

      if (!res.ok || (data.error && data.error.code !== 'ok')) {
        const errorCode = data.error?.code || 'TIKTOK_PUBLISH_INIT_FAILED';
        let rawMessage = data.error?.message || 'TikTok API returned error during publishing initialization';
        const logId = data.error?.log_id || 'N/A';
        const stepName = isInboxDraft ? 'POST /v2/post/publish/inbox/video/init/' : 'POST /v2/post/publish/video/init/';

        // Redact any tokens/secrets from error message
        rawMessage = rawMessage.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');

        // Format exact diagnostic error message with failing step, code, and log_id
        let diagnosticMsg = `TikTok Error [Step: Video Init (${stepName})] (Code: ${errorCode}, HTTP ${res.status}): ${rawMessage} (Log ID: ${logId})`;

        if (
          rawMessage.includes('content-sharing-guidelines') ||
          rawMessage.includes('guidelines') ||
          errorCode.includes('unaudited') ||
          errorCode.includes('scope_insufficient')
        ) {
          diagnosticMsg =
            `TikTok Direct Post Error [Step: Video Init (${stepName})] (Code: ${errorCode}, HTTP ${res.status}): ` +
            `${rawMessage}. ` +
            `Cause: Direct Post requires TikTok App Review approval for production publishing, or the TikTok user account must be registered as an App Admin/Developer while in Development Mode. ` +
            `Review guidelines: https://developers.tiktok.com/doc/content-sharing-guidelines/ (Log ID: ${logId})`;
        } else if (
          sourceInfo.source === 'PULL_FROM_URL' &&
          (errorCode.includes('url') ||
            errorCode.includes('domain') ||
            rawMessage.toLowerCase().includes('url') ||
            rawMessage.toLowerCase().includes('domain') ||
            rawMessage.toLowerCase().includes('verification') ||
            rawMessage.toLowerCase().includes('ownership'))
        ) {
          diagnosticMsg =
            `TikTok Direct Post Error [Step: Video Init (${stepName})] (Code: ${errorCode}, HTTP ${res.status}): ` +
            `TikTok rejected media URL host '${mediaHost}' because domain ownership is not verified. ` +
            `To resolve, add '${mediaHost}' under Target Web Domains / URL Prefixes in TikTok Developer Console (App Settings), ` +
            `or ensure media is uploaded via FILE_UPLOAD flow. Original API message: ${rawMessage} (Log ID: ${logId})`;
        }

        console.error(`[TikTok Direct Post Init Error] Code: ${errorCode}, Step: ${stepName}, Host: ${mediaHost}, Message: ${diagnosticMsg}`);

        return {
          success: false,
          errorCode,
          errorMessage: diagnosticMsg,
        };
      }

      publishId = data.data?.publish_id;
      const uploadUrl = data.data?.upload_url;

      // Immediately persist publish_id before binary upload starts
      if (publishId && payload.onPostInitialized) {
        try {
          await payload.onPostInitialized(publishId);
          console.log(`[TikTok Direct Post] Persisted initial publish_id (${publishId}) before binary upload.`);
        } catch (initErr) {
          console.error(`[TikTok Direct Post] Failed to persist initial publish_id:`, initErr);
        }
      }

      // Step 4: Binary chunk upload to TikTok's upload_url for FILE_UPLOAD
      if (sourceInfo.source === 'FILE_UPLOAD') {
        if (!uploadUrl || !videoBuffer) {
          return {
            success: false,
            errorCode: 'TIKTOK_NO_UPLOAD_URL',
            errorMessage: 'TikTok Error [Step: Binary Transfer]: TikTok API did not return an upload_url for binary file upload.',
          };
        }

        const totalChunks = sourceInfo.total_chunk_count || 1;
        const uploadChunkSize = sourceInfo.chunk_size || fileSize;

        for (let i = 0; i < totalChunks; i++) {
          const start = i * uploadChunkSize;
          const end = i === totalChunks - 1 ? fileSize - 1 : start + uploadChunkSize - 1;
          const chunkBuf = videoBuffer.subarray(start, end + 1);

          console.log(
            `[TikTok Direct Post] Uploading binary chunk ${i + 1}/${totalChunks} (${chunkBuf.length} bytes, range: bytes ${start}-${end}/${fileSize})...`
          );

          const uploadRes = await fetch(uploadUrl, {
            method: 'PUT',
            headers: {
              'Content-Type': 'video/mp4',
              'Content-Range': `bytes ${start}-${end}/${fileSize}`,
              'Content-Length': String(chunkBuf.length),
            },
            body: new Uint8Array(chunkBuf),
          });

          // Intermediate chunks return HTTP 206 (Partial Content); final chunk returns 201 (Created) or 200 (OK).
          if (uploadRes.status !== 200 && uploadRes.status !== 201 && uploadRes.status !== 206) {
            const uploadErrText = await uploadRes.text().catch(() => '');
            const sanitizedErrText = uploadErrText.replace(/sig=[^&]+/g, 'sig=[REDACTED]');
            const binaryErrMsg = `TikTok Error [Step: Binary Transfer (PUT upload_url chunk ${i + 1}/${totalChunks})] (HTTP ${uploadRes.status}): ${sanitizedErrText || 'Binary transfer failed'}`;
            console.error(`[TikTok Direct Post Binary Error] ${binaryErrMsg}`);
            return {
              success: false,
              errorCode: 'TIKTOK_BINARY_UPLOAD_FAILED',
              errorMessage: binaryErrMsg,
            };
          }
        }
      }

      // Step 5: Poll Publish Status until confirmed by TikTok API
      let pollStatus = 'PROCESSING';
      let publicPostId = null;
      let failReason = null;

      for (let attempt = 0; attempt < 6; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 2500));

        const statusRes = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${payload.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ publish_id: publishId }),
        });

        const statusData = await statusRes.json();
        if (statusRes.ok && statusData.data) {
          pollStatus = statusData.data.status;
          publicPostId =
            statusData.data.public_post_id ||
            (Array.isArray(statusData.data.public_post_ids) ? statusData.data.public_post_ids[0] : null) ||
            statusData.data.video_id;
          failReason = statusData.data.fail_reason;

          // Break immediately on terminal statuses.
          // Do NOT break on 'PROCESSING_UPLOAD' or 'PROCESSING_DOWNLOAD' — these are active intermediate processing states.
          if (
            pollStatus === 'PUBLISH_COMPLETE' ||
            pollStatus === 'SUCCESS' ||
            pollStatus === 'PUBLISHED' ||
            pollStatus === 'SEND_TO_USER_INBOX' ||
            pollStatus === 'FAILED'
          ) {
            break;
          }
        }
      }

      if (pollStatus === 'FAILED') {
        const pollErrMsg = `TikTok Error [Step: Publish Processing (POST /v2/post/publish/status/fetch/)] (Status: FAILED): ${failReason || 'TikTok publishing failed during server processing.'}`;
        console.error(`[TikTok Direct Post Poll Error] ${pollErrMsg}`);
        return {
          success: false,
          status: 'FAILED',
          errorCode: 'TIKTOK_PUBLISH_FAILED',
          errorMessage: pollErrMsg,
        };
      }

      const isPubliclyPublished =
        pollStatus === 'PUBLISH_COMPLETE' ||
        pollStatus === 'SUCCESS' ||
        pollStatus === 'PUBLISHED';
      const isInboxDraftStatus = pollStatus === 'SEND_TO_USER_INBOX' || isInboxDraft;

      const finalStatus = isPubliclyPublished
        ? 'PUBLISHED'
        : isInboxDraftStatus
        ? 'INBOX_DRAFT'
        : 'PROCESSING';

      const statusMessage = isPubliclyPublished
        ? 'Publicly published on TikTok'
        : isInboxDraftStatus
        ? 'Sent to TikTok Creator Inbox (Draft upload)'
        : `TikTok Status: ${pollStatus}`;

      const creatorHandle = creatorInfo.creatorUsername
        ? `@${creatorInfo.creatorUsername.replace(/^@/, '')}`
        : null;

      return {
        success: true,
        status: finalStatus,
        statusMessage,
        externalPostId: publishId || undefined,
        externalPostUrl:
          publicPostId && creatorHandle
            ? `https://www.tiktok.com/${creatorHandle}/video/${publicPostId}`
            : publicPostId
            ? `https://www.tiktok.com/@creator/video/${publicPostId}`
            : creatorHandle
            ? `https://www.tiktok.com/${creatorHandle}`
            : `https://www.tiktok.com/`,
        publishedAt: isPubliclyPublished ? new Date() : undefined,
      };
    } catch (error: any) {
      console.error('[TikTok Direct Post Exception]', error);
      if (publishId) {
        // Video was initialized and publish_id was generated; treat uncertain response as pending verification rather than triggering a duplicate upload
        return {
          success: true,
          status: 'PROCESSING',
          externalPostId: publishId,
          statusMessage: `Submitted to TikTok; status pending verification (${error?.message || 'Network exception'})`,
        };
      }
      return {
        success: false,
        status: 'FAILED',
        errorCode: 'TIKTOK_NETWORK_ERROR',
        errorMessage: error?.message || 'TikTok API network exception',
      };
    }
  }

  async checkExistingPublishStatus(
    publishId: string,
    accessToken: string,
    isInboxDraftFallback = false
  ): Promise<PublishResult> {
    if (accessToken.startsWith('mock_') || process.env.MOCK_API_MODE === 'true') {
      return {
        success: true,
        status: isInboxDraftFallback ? 'INBOX_DRAFT' : 'PUBLISHED',
        statusMessage: isInboxDraftFallback
          ? 'Sent to TikTok Creator Inbox (Draft upload)'
          : 'Publicly published on TikTok',
        externalPostId: publishId,
        externalPostUrl: `https://www.tiktok.com/@creator/video/${publishId.slice(-9)}`,
        isMockSimulation: true,
        publishedAt: new Date(),
      };
    }

    try {
      const statusRes = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ publish_id: publishId }),
      });

      const statusData = await statusRes.json().catch(() => ({}));
      const pollStatus = statusData.data?.status || 'UNKNOWN';
      const publicPostId =
        statusData.data?.public_post_id ||
        (Array.isArray(statusData.data?.public_post_ids) ? statusData.data?.public_post_ids[0] : null) ||
        statusData.data?.video_id;
      const failReason = statusData.data?.fail_reason;

      console.log(`[TikTok Existing Post Status] ID: ${publishId}, Status: ${pollStatus}`);

      if (
        pollStatus === 'PUBLISH_COMPLETE' ||
        pollStatus === 'SUCCESS' ||
        pollStatus === 'PUBLISHED'
      ) {
        return {
          success: true,
          status: 'PUBLISHED',
          statusMessage: 'Publicly published on TikTok',
          externalPostId: publishId,
          externalPostUrl: publicPostId
            ? `https://www.tiktok.com/@creator/video/${publicPostId}`
            : 'https://www.tiktok.com/',
          publishedAt: new Date(),
        };
      }

      if (pollStatus === 'SEND_TO_USER_INBOX') {
        return {
          success: true,
          status: 'INBOX_DRAFT',
          statusMessage: 'Sent to TikTok Creator Inbox (Draft upload)',
          externalPostId: publishId,
          externalPostUrl: 'https://www.tiktok.com/',
        };
      }

      if (pollStatus === 'FAILED') {
        return {
          success: false,
          status: 'FAILED',
          errorCode: 'TIKTOK_PUBLISH_FAILED',
          errorMessage: `TikTok Error [Step: Publish Processing] (Status: FAILED): ${failReason || 'TikTok publishing failed during server processing.'}`,
          externalPostId: publishId,
        };
      }

      // PROCESSING, PROCESSING_UPLOAD, PROCESSING_DOWNLOAD, or UNKNOWN
      return {
        success: true,
        status: isInboxDraftFallback ? 'INBOX_DRAFT' : 'PROCESSING',
        statusMessage: isInboxDraftFallback
          ? 'Sent to TikTok Creator Inbox (Draft upload)'
          : (pollStatus === 'PROCESSING_UPLOAD' || pollStatus === 'PROCESSING_DOWNLOAD'
              ? 'TikTok video is currently processing on TikTok servers...'
              : `TikTok video is processing (${pollStatus})`),
        externalPostId: publishId,
      };
    } catch (err: any) {
      console.warn(`[TikTok Existing Post Status Check Exception] ID: ${publishId}:`, err?.message || err);
      return {
        success: true,
        status: 'PROCESSING',
        statusMessage: `TikTok status check pending verification (${err?.message || 'Network delay'})`,
        externalPostId: publishId,
      };
    }
  }

  async getPostStatus(platformPostId: string, accessToken: string): Promise<PlatformPostStatusResult> {
    if (accessToken.startsWith('mock_') || process.env.MOCK_API_MODE === 'true') {
      return { status: 'PUBLISHED', views: 8900, likes: 1420, comments: 88, shares: 140 };
    }

    try {
      const statusRes = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ publish_id: platformPostId }),
      });

      const statusData = await statusRes.json();
      const status = statusData.data?.status || 'UNKNOWN';
      const publicPostId =
        statusData.data?.public_post_id ||
        (Array.isArray(statusData.data?.public_post_ids) ? statusData.data?.public_post_ids[0] : null) ||
        statusData.data?.video_id;

      if (
        status === 'PUBLISH_COMPLETE' ||
        status === 'SUCCESS' ||
        status === 'PUBLISHED'
      ) {
        return { status: 'PUBLISHED', publicPostId };
      } else if (status === 'SEND_TO_USER_INBOX') {
        return { status: 'INBOX_DRAFT', publicPostId, errorMessage: 'Sent to TikTok Creator Inbox (Draft upload)' };
      } else if (status === 'FAILED') {
        return { status: 'FAILED', errorMessage: statusData.data?.fail_reason || 'TikTok publish failed' };
      } else {
        return {
          status: 'PROCESSING',
          errorMessage: status === 'PROCESSING_UPLOAD' || status === 'PROCESSING_DOWNLOAD'
            ? 'TikTok video is currently processing on TikTok servers...'
            : `TikTok processing status: ${status}`,
        };
      }
    } catch (err: any) {
      return { status: 'PROCESSING', errorMessage: err?.message };
    }
  }

  async deleteConnection(platformAccountId: string, accessToken: string): Promise<boolean> {
    return true;
  }
}
