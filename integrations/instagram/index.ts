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
import {
  buildMetaGraphUrl,
  buildPublicMediaUrl,
  sanitizeMetaErrorMessage,
} from '../../lib/meta-token-service';
import { getEnv } from '../../lib/env';

function getApiHostUrl(path: string, token?: string) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  // Page tokens from Meta Facebook OAuth start with EAA; standalone Instagram tokens start with IG or non-EAA
  if (token && token.startsWith('EAA')) {
    return buildMetaGraphUrl(path);
  }
  return `https://graph.instagram.com/v23.0${normalizedPath}`;
}

async function postToMeta(path: string, params: Record<string, string>) {
  const res = await fetch(getApiHostUrl(path, params.access_token), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    console.error('[IG API POST ERROR]', path, data);
    return {
      ok: false,
      data,
      errorCode: data?.error?.code ? `META_${data.error.code}` : 'META_API_ERROR',
      errorMessage: sanitizeMetaErrorMessage(data?.error?.message || 'Instagram API request failed'),
    };
  }

  return { ok: true, data };
}

async function getFromMeta(path: string, params: Record<string, string>) {
  const url = new URL(getApiHostUrl(path, params.access_token));
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));

  const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    console.error('[IG API GET ERROR]', path, data);
    return {
      ok: false,
      data,
      errorCode: data?.error?.code ? `META_${data.error.code}` : 'META_API_ERROR',
      errorMessage: sanitizeMetaErrorMessage(data?.error?.message || 'Instagram API request failed'),
    };
  }

  return { ok: true, data };
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class InstagramAdapter implements ISocialPlatformAdapter {
  readonly platform: SocialPlatformType = 'INSTAGRAM';

  getRequirements(): PlatformRequirementInfo {
    return {
      name: 'Instagram Graph API / Content Publishing API',
      platform: 'INSTAGRAM',
      developerPortalUrl: 'https://developers.facebook.com/apps',
      requiredScopes: [
        'instagram_basic',
        'instagram_content_publish',
        'pages_show_list',
        'pages_read_engagement',
        'business_management',
      ],
      requiredCredentials: ['META_APP_ID', 'META_APP_SECRET', 'META_REDIRECT_URI'],
      mediaRequirements: {
        supportedImageTypes: ['image/jpeg', 'image/png'],
        supportedVideoTypes: ['video/mp4', 'video/quicktime'],
        maxImageSizeMb: 8,
        maxVideoSizeMb: 100,
        maxVideoDurationSeconds: 60,
        captionMaxLength: 2200,
      },
      notes:
        'Requires an Instagram Business or Creator account connected to a Facebook Page, and App Review approval for live production posting.',
    };
  }

  async connectAccount(authCode: string, redirectUri: string): Promise<AccountAuthResult> {
    const isMock = process.env.MOCK_API_MODE === 'true' || !process.env.META_APP_ID;

    if (isMock || authCode.startsWith('mock_')) {
      const demo = DEMO_SOCIAL_ACCOUNT_BY_PLATFORM.INSTAGRAM;

      return {
        platformAccountId: demo.platformAccountId,
        name: demo.name,
        username: demo.username,
        profileImageUrl: demo.profileImageUrl,
        accessToken: 'mock_ig_access_token_' + Math.random().toString(36).slice(2),
        refreshToken: 'mock_ig_refresh_token_' + Math.random().toString(36).slice(2),
        expiresIn: 5184000, // 60 days
        scope: demo.scope,
        isMock: true,
      };
    }

    // Legacy server-side exchange path. New connections use /api/oauth/meta/connect.
    const tokenResult = await postToMeta('/oauth/access_token', {
      client_id: process.env.META_APP_ID || '',
      redirect_uri: redirectUri,
      client_secret: process.env.META_APP_SECRET || '',
      code: authCode,
    });

    if (!tokenResult.ok) {
      throw new Error(tokenResult.errorMessage);
    }

    const data = tokenResult.data as { access_token?: string; expires_in?: number };
    const shortLivedToken = data.access_token;
    if (!shortLivedToken) {
      throw new Error('Failed to exchange Instagram OAuth token.');
    }

    // Exchange for long-lived token (60 days)
    const longLivedResult = await postToMeta('/oauth/access_token', {
      grant_type: 'fb_exchange_token',
      client_id: process.env.META_APP_ID || '',
      client_secret: process.env.META_APP_SECRET || '',
      fb_exchange_token: shortLivedToken,
    });
    const longLivedData = (longLivedResult.ok ? longLivedResult.data : {}) as {
      access_token?: string;
      expires_in?: number;
    };
    const accessToken = longLivedData.access_token || shortLivedToken;

    // Fetch user account details
    const pagesResult = await getFromMeta('/me/accounts', {
      fields: 'name,instagram_business_account',
      access_token: accessToken,
    });
    const pagesData = (pagesResult.ok ? pagesResult.data : {}) as {
      data?: Array<{ id: string; name?: string; instagram_business_account?: { id: string; username?: string } }>;
    };
    const page = pagesData.data?.[0];
    const instagramAccount = page?.instagram_business_account;

    return {
      platformAccountId: instagramAccount?.id || page?.id || 'ig_unknown',
      name: instagramAccount?.username || page?.name || 'Instagram User',
      username: instagramAccount?.username || page?.name?.toLowerCase().replace(/\s+/g, '') || 'instagram_user',
      accessToken,
      expiresIn: longLivedData.expires_in,
      isMock: false,
    };
  }

  async refreshToken(refreshToken: string): Promise<TokenRefreshResult> {
    if (refreshToken.startsWith('mock_')) {
      return {
        accessToken: 'mock_ig_refreshed_' + Date.now(),
        expiresIn: 5184000,
      };
    }

    throw new Error('Meta does not provide refresh tokens for this flow. Reconnect the Instagram account.');
  }

  async validateConnection(accessToken: string): Promise<boolean> {
    if (accessToken.startsWith('mock_')) return true;
    try {
      const res = await fetch(`${getApiHostUrl('/me', accessToken)}?access_token=${encodeURIComponent(accessToken)}`);
      return res.ok;
    } catch {
      return false;
    }
  }

  async uploadMedia(mediaUrl: string, mediaType: string, accessToken: string): Promise<PlatformMediaUploadResult> {
    if (accessToken.startsWith('mock_')) {
      return { mediaContainerId: `ig_container_${Date.now()}` };
    }
    return { mediaContainerId: `ig_container_${Date.now()}` };
  }

  async publishPost(payload: PublishPayload): Promise<PublishResult> {
    const isLiveAllowed =
      payload.allowRealPublishing === true ||
      getEnv('ALLOW_INSTAGRAM_LIVE_PUBLISH') === 'true' ||
      getEnv('ALLOW_META_LIVE_PUBLISH') === 'true';

    const isStagingGuard =
      getEnv('DISABLE_REAL_PUBLISHING') === 'true' ||
      getEnv('STAGING_MODE') === 'true';

    if (
      payload.isMock ||
      payload.accessToken.startsWith('mock_') ||
      getEnv('MOCK_API_MODE') === 'true' ||
      (isStagingGuard && !isLiveAllowed)
    ) {
      const mockPostId = `ig_post_${Date.now()}`;
      return {
        success: true,
        status: 'SIMULATED',
        statusMessage: '[SIMULATION] Real Instagram broadcast safely blocked by publishing guard',
        externalPostId: mockPostId,
        externalPostUrl: undefined,
        isMockSimulation: true,
      };
    }

    const logMetaError = (stage: string, errorData: any) => {
      console.error(`[IG PUBLISH] ${stage} FAILED. IG User ID: ${payload.platformAccountId}`);
      if (errorData?.error) {
        const err = errorData.error;
        console.error(`Meta Error [${err.code}:${err.error_subcode || 'N/A'}]: ${err.message}`);
        console.error(`Type: ${err.type}`);
        if (err.error_user_title) console.error(`User Title: ${err.error_user_title}`);
        if (err.error_user_msg) console.error(`User Msg: ${err.error_user_msg}`);
        if (err.fbtrace_id) console.error(`FBTrace ID: ${err.fbtrace_id}`);
      } else {
        console.error('Unknown Meta error:', errorData);
      }
    };

    try {
      const isVideo = payload.mediaType === 'VIDEO' || payload.contentType === 'REEL';
      const mediaUrl = buildPublicMediaUrl(payload.mediaUrl);

      console.log(`[IG PUBLISH] STAGE A: Public media URL generated: ${mediaUrl}`);

      if (!mediaUrl && !payload.existingExternalPostId) {
        console.error(`[IG PUBLISH] STAGE A FAILED: mediaUrl is missing`);
        return {
          success: false,
          errorCode: 'IG_MEDIA_REQUIRED',
          errorMessage: 'Instagram publishing requires an image or video URL.',
        };
      }

      let containerId = payload.existingExternalPostId;
      let isExistingContainer = false;

      // 1. Container Idempotency: Check if an existing container can be reused without creating duplicates
      if (
        containerId &&
        !containerId.startsWith('ig_post_') &&
        !containerId.startsWith('sim_') &&
        /^\d+$/.test(containerId)
      ) {
        console.log(`[INSTAGRAM] Checking existing container ID: ${containerId}`);
        const existingStatus = await getFromMeta(`/${containerId}`, {
          fields: 'status_code,status',
          access_token: payload.accessToken,
        });

        if (existingStatus.ok && existingStatus.data?.status_code) {
          const sc = existingStatus.data.status_code;
          console.log(`[INSTAGRAM] Existing container ${containerId} status: ${sc}`);
          if (sc === 'FINISHED' || sc === 'PUBLISHED' || sc === 'IN_PROGRESS') {
            isExistingContainer = true;
          } else if (sc === 'ERROR' || sc === 'EXPIRED') {
            console.warn(`[INSTAGRAM] Existing container ${containerId} was ${sc}. Creating fresh container.`);
            containerId = undefined;
          }
        } else if (
          existingStatus.errorCode === 'META_4' ||
          existingStatus.errorMessage?.toLowerCase().includes('request limit')
        ) {
          logMetaError('Existing container check (rate limited)', existingStatus.data);
          return {
            success: false,
            errorCode: existingStatus.errorCode,
            errorMessage: existingStatus.errorMessage,
          };
        }
      }

      // 2. Create new container only if no valid existing container is ready
      if (!isExistingContainer) {
        const params: Record<string, string> = {
          access_token: payload.accessToken,
        };

        const captionText = `${payload.caption || ''} ${payload.hashtags || ''}`.trim();
        if (captionText) {
          params.caption = captionText;
        }

        if (isVideo) {
          // According to Meta Docs for Instagram API with Instagram Login:
          // Video publishing requires media_type=REELS
          params.media_type = 'REELS';
          params.video_url = mediaUrl!;
        } else {
          params.image_url = mediaUrl!;
        }

        const container = await postToMeta(`/${payload.platformAccountId}/media`, params);

        if (!container.ok || !container.data.id) {
          logMetaError('STAGE B: Container creation', container.data);
          return {
            success: false,
            errorCode: container.ok ? 'IG_CONTAINER_FAILED' : container.errorCode,
            errorMessage: container.ok ? 'Failed to create Instagram media container' : container.errorMessage,
          };
        }

        containerId = container.data.id;
        console.log(`[INSTAGRAM] Fresh Container ID created: ${containerId}`);

        if (payload.onPostInitialized) {
          try {
            await payload.onPostInitialized(containerId!);

          } catch (initErr) {
            console.warn('[INSTAGRAM] Non-critical error in onPostInitialized callback:', initErr);
          }
        }
      } else {
        console.log(`[INSTAGRAM] Successfully reused existing container ID: ${containerId}`);
      }

      if (!containerId) {
        return {
          success: false,
          errorCode: 'IG_CONTAINER_MISSING',
          errorMessage: 'Instagram media container ID could not be established.',
        };
      }

      // 3. Adaptive Video Transcoding Polling
      if (isVideo) {
        let isReady = false;
        const isPostNow = payload.flowSource === 'POST_NOW' || payload.metadata?.flowSource === 'POST_NOW';
        // Bounded adaptive polling: 2 fast checks (2s, 3s) for interactive POST_NOW; 3 checks (3s, 4s, 5s) for background/scheduled
        const pollDelays = isPostNow ? [2000, 3000] : [3000, 4000, 5000];

        for (let attempt = 0; attempt < pollDelays.length; attempt++) {
          const status = await getFromMeta(`/${containerId}`, {
            fields: 'status_code,status',
            access_token: payload.accessToken,
          });

          if (!status.ok) {
            logMetaError('STAGE C: Container processing', status.data);
            return {
              success: false,
              errorCode: status.errorCode,
              errorMessage: status.errorMessage,
            };
          }

          if (status.data.status_code === 'FINISHED' || status.data.status_code === 'PUBLISHED') {
            console.log(`[INSTAGRAM] Container status: ${status.data.status_code}`);
            isReady = true;
            break;
          }

          if (status.data.status_code === 'ERROR' || status.data.status_code === 'EXPIRED') {
            logMetaError('STAGE C: Container processing', status.data);
            return {
              success: false,
              errorCode: 'IG_CONTAINER_ERROR',
              errorMessage: `Instagram video processing failed: ${status.data.status_code}. The video file might be inaccessible to Meta or invalid.`,
            };
          }

          console.log(`[INSTAGRAM] Status: ${status.data.status_code || 'IN_PROGRESS'} (attempt ${attempt + 1}/${pollDelays.length}, waiting ${pollDelays[attempt]}ms)`);
          await delay(pollDelays[attempt]);
        }

        if (!isReady) {
          console.log(`[INSTAGRAM] Container ${containerId} still transcoding. Returning PROCESSING for background reconciliation.`);
          return {
            success: true,
            status: 'PROCESSING',
            externalPostId: containerId,
            externalPostUrl: '',
            statusMessage: 'Instagram is processing your video. Publishing will complete automatically.',
          };
        }
      }

      // 4. Publish Container (Idempotent: handles already-published containers cleanly)
      const publish = await postToMeta(`/${payload.platformAccountId}/media_publish`, {
        creation_id: containerId!,
        access_token: payload.accessToken,
      });

      let publishedMediaId = publish.data?.id;

      if (!publish.ok || !publishedMediaId) {
        const pubErrorMsg = (publish.data?.error?.message || '').toLowerCase();
        const isAlreadyPublished =
          pubErrorMsg.includes('already been published') ||
          pubErrorMsg.includes('already published') ||
          publish.data?.error?.error_subcode === 2207027;

        if (isAlreadyPublished) {
          console.log(`[INSTAGRAM] Container ${containerId} was already published. Treating as successful.`);
          publishedMediaId = containerId;
        } else {
          logMetaError('STAGE D: media_publish', publish.data);
          return {
            success: false,
            errorCode: publish.ok ? 'IG_PUBLISH_FAILED' : publish.errorCode,
            errorMessage: publish.ok ? 'Failed to publish Instagram media container' : publish.errorMessage,
          };
        }
      }

      console.log(`[IG PUBLISH] STAGE D: media_publish SUCCESS. ID: ${publishedMediaId}`);

      let permalink = '';
      try {
        const permalinkUrl = `${getApiHostUrl(`/${publishedMediaId}`, payload.accessToken)}?fields=permalink&access_token=${encodeURIComponent(payload.accessToken)}`;
        const metaRes = await fetch(permalinkUrl);
        const metaData = await metaRes.json();
        if (metaData.permalink) {
          permalink = metaData.permalink;
        }
      } catch (err) {
        console.error('[IG PUBLISH] Failed to fetch permalink for media:', publishedMediaId, err);
      }

      return {
        success: true,
        externalPostId: publishedMediaId,
        externalPostUrl: permalink || undefined,
        publishedAt: new Date(),
      };
    } catch (error: any) {
      console.error(`[IG PUBLISH] UNEXPECTED ERROR:`, error);
      return {
        success: false,
        errorCode: 'IG_API_ERROR',
        errorMessage: sanitizeMetaErrorMessage(error?.message || 'Unexpected error publishing to Instagram'),
      };
    }
  }

  async getPostStatus(platformPostId: string, accessToken: string): Promise<PlatformPostStatusResult> {
    if (accessToken.startsWith('mock_')) {
      return {
        status: 'PUBLISHED',
        views: Math.floor(Math.random() * 5000) + 200,
        likes: Math.floor(Math.random() * 450) + 30,
        comments: Math.floor(Math.random() * 40) + 2,
      };
    }
    return { status: 'PUBLISHED' };
  }

  async deleteConnection(platformAccountId: string, accessToken: string): Promise<boolean> {
    return true;
  }
}

