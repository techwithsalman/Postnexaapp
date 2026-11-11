export interface TikTokCreatorInfo {
  creatorUsername?: string;
  creatorNickname?: string;
  creatorAvatarUrl?: string;
  privacyLevelOptions?: string[];
  commentDisabled?: boolean;
  duetDisabled?: boolean;
  stitchDisabled?: boolean;
  maxVideoPostDurationSec?: number;
  canPost?: boolean;
  errorCode?: string;
  errorMessage?: string;
  fetchedAt?: string;
}

export const TIKTOK_MAX_TITLE_LENGTH = 2200;

export const TIKTOK_PRIVACY_LABELS: Record<string, string> = {
  PUBLIC_TO_EVERYONE: 'Public to Everyone',
  MUTUAL_FOLLOW_FRIENDS: 'Friends Only (Mutual Followers)',
  FOLLOWER_OF_CREATOR: 'Followers',
  SELF_ONLY: 'Private (Only You)',
};

export const TIKTOK_POLICY_URLS = {
  musicUsageConfirmation: 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en',
  brandedContentPolicy: 'https://www.tiktok.com/legal/page/global/bc-policy/en',
} as const;

export function getTikTokPrivacyLabel(code: string): string {
  return TIKTOK_PRIVACY_LABELS[code] || code;
}

export function normalizeTikTokPrivacy(visibility?: string | null): string {
  const raw = (visibility || '').trim();
  if (!raw) return '';
  if (raw === 'PUBLIC') return 'PUBLIC_TO_EVERYONE';
  if (raw === 'PRIVATE') return 'SELF_ONLY';
  if (raw === 'FRIENDS') return 'MUTUAL_FOLLOW_FRIENDS';
  return raw;
}

export function isTikTokInboxDraftMode(
  contentType?: string | null,
  metadata?: Record<string, any> | null
): boolean {
  return (
    contentType === 'INBOX_DRAFT' ||
    metadata?.postMode === 'INBOX' ||
    metadata?.publishMode === 'INBOX'
  );
}

export function getTikTokTitleText(caption?: string | null, hashtags?: string | null): string {
  return `${caption || ''} ${hashtags || ''}`.trim();
}

export function getTikTokTitleLength(caption?: string | null, hashtags?: string | null): number {
  return getTikTokTitleText(caption, hashtags).length;
}

export function getTikTokCommercialBadgeLabel(
  commercialDisclosureEnabled?: boolean,
  brandOrganicToggle?: boolean,
  brandContentToggle?: boolean
): 'Paid partnership' | 'Promotional content' | null {
  if (!commercialDisclosureEnabled) return null;
  if (brandContentToggle) return 'Paid partnership';
  if (brandOrganicToggle) return 'Promotional content';
  return null;
}

export interface TikTokComplianceValidationInput {
  contentType?: string | null;
  visibility?: string | null;
  caption?: string | null;
  hashtags?: string | null;
  metadata?: Record<string, any> | null;
  mediaMimeType?: string | null;
  mediaDurationSeconds?: number | null;
  creatorInfo?: TikTokCreatorInfo | null;
  requireConsent?: boolean;
  requirePrivacy?: boolean;
  requireCreatorCanPost?: boolean;
}

export interface TikTokComplianceValidationResult {
  valid: boolean;
  errorCode?: string;
  error?: string;
  normalizedPrivacy: string;
  isInboxDraft: boolean;
  normalizedMetadata: {
    commercialDisclosureEnabled: boolean;
    brandOrganicToggle: boolean;
    brandContentToggle: boolean;
    allowComments: boolean;
    allowDuet: boolean;
    allowStitch: boolean;
    tiktokConsentAccepted: boolean;
  };
}

export function validateTikTokDirectPostCompliance(
  input: TikTokComplianceValidationInput
): TikTokComplianceValidationResult {
  const meta = input.metadata || {};
  const isInboxDraft = isTikTokInboxDraftMode(input.contentType, meta);
  const normalizedPrivacy = normalizeTikTokPrivacy(input.visibility);

  const commercialDisclosureEnabled = meta.commercialDisclosureEnabled === true;
  const brandOrganicToggle = commercialDisclosureEnabled && meta.brandOrganicToggle === true;
  const brandContentToggle = commercialDisclosureEnabled && meta.brandContentToggle === true;
  const tiktokConsentAccepted = meta.tiktokConsentAccepted === true;

  const isSelfOnly = normalizedPrivacy === 'SELF_ONLY';
  const allowComments =
    !isSelfOnly && !input.creatorInfo?.commentDisabled && meta.allowComments === true;
  const allowDuet =
    !isSelfOnly && !input.creatorInfo?.duetDisabled && meta.allowDuet === true;
  const allowStitch =
    !isSelfOnly && !input.creatorInfo?.stitchDisabled && meta.allowStitch === true;

  const normalizedMetadata = {
    commercialDisclosureEnabled,
    brandOrganicToggle,
    brandContentToggle,
    allowComments,
    allowDuet,
    allowStitch,
    tiktokConsentAccepted,
  };

  if (isInboxDraft) {
    return {
      valid: true,
      normalizedPrivacy,
      isInboxDraft: true,
      normalizedMetadata,
    };
  }

  if (input.requireCreatorCanPost !== false && input.creatorInfo && input.creatorInfo.canPost === false) {
    return {
      valid: false,
      errorCode: input.creatorInfo.errorCode || 'TIKTOK_CREATOR_CANNOT_POST',
      error:
        input.creatorInfo.errorMessage ||
        'This TikTok creator account has reached its posting limit or is temporarily restricted from posting.',
      normalizedPrivacy,
      isInboxDraft: false,
      normalizedMetadata,
    };
  }

  if (input.mediaMimeType && !input.mediaMimeType.startsWith('video/')) {
    return {
      valid: false,
      errorCode: 'TIKTOK_VIDEO_REQUIRED',
      error: 'TikTok Direct Post requires a valid video file.',
      normalizedPrivacy,
      isInboxDraft: false,
      normalizedMetadata,
    };
  }

  const maxDuration = input.creatorInfo?.maxVideoPostDurationSec;
  if (
    typeof input.mediaDurationSeconds === 'number' &&
    isFinite(input.mediaDurationSeconds) &&
    input.mediaDurationSeconds > 0 &&
    typeof maxDuration === 'number' &&
    isFinite(maxDuration) &&
    maxDuration > 0 &&
    input.mediaDurationSeconds > maxDuration
  ) {
    return {
      valid: false,
      errorCode: 'TIKTOK_VIDEO_DURATION_EXCEEDED',
      error: `Video duration (${Math.ceil(input.mediaDurationSeconds)}s) exceeds TikTok creator limit of ${maxDuration}s.`,
      normalizedPrivacy,
      isInboxDraft: false,
      normalizedMetadata,
    };
  }

  const titleLength = getTikTokTitleLength(input.caption, input.hashtags);
  if (titleLength > TIKTOK_MAX_TITLE_LENGTH) {
    return {
      valid: false,
      errorCode: 'TIKTOK_TITLE_TOO_LONG',
      error: `TikTok caption + hashtags (${titleLength} chars) exceeds TikTok's maximum of ${TIKTOK_MAX_TITLE_LENGTH} characters.`,
      normalizedPrivacy,
      isInboxDraft: false,
      normalizedMetadata,
    };
  }

  if (input.requirePrivacy !== false && !normalizedPrivacy) {
    return {
      valid: false,
      errorCode: 'TIKTOK_PRIVACY_REQUIRED',
      error: 'Please select a TikTok Privacy Level before publishing or scheduling.',
      normalizedPrivacy,
      isInboxDraft: false,
      normalizedMetadata,
    };
  }

  if (
    normalizedPrivacy &&
    input.creatorInfo?.privacyLevelOptions &&
    input.creatorInfo.privacyLevelOptions.length > 0 &&
    !input.creatorInfo.privacyLevelOptions.includes(normalizedPrivacy)
  ) {
    return {
      valid: false,
      errorCode: 'TIKTOK_PRIVACY_NOT_ALLOWED',
      error: `Selected TikTok privacy level '${normalizedPrivacy}' is not permitted for this creator account. Permitted options: [${input.creatorInfo.privacyLevelOptions.join(', ')}].`,
      normalizedPrivacy,
      isInboxDraft: false,
      normalizedMetadata,
    };
  }

  if (commercialDisclosureEnabled && !brandOrganicToggle && !brandContentToggle) {
    return {
      valid: false,
      errorCode: 'TIKTOK_COMMERCIAL_DISCLOSURE_INCOMPLETE',
      error:
        'You need to indicate if your content promotes yourself (Your brand), a third party (Branded content), or both.',
      normalizedPrivacy,
      isInboxDraft: false,
      normalizedMetadata,
    };
  }

  if (brandContentToggle && isSelfOnly) {
    return {
      valid: false,
      errorCode: 'TIKTOK_BRANDED_CONTENT_PRIVATE_FORBIDDEN',
      error: 'Branded content visibility cannot be set to private (Only You / SELF_ONLY).',
      normalizedPrivacy,
      isInboxDraft: false,
      normalizedMetadata,
    };
  }

  if (input.requireConsent !== false && !tiktokConsentAccepted) {
    return {
      valid: false,
      errorCode: 'TIKTOK_CONSENT_REQUIRED',
      error:
        'Explicit TikTok publishing consent is required. Please review the TikTok policy declaration and check the consent box before posting.',
      normalizedPrivacy,
      isInboxDraft: false,
      normalizedMetadata,
    };
  }

  return {
    valid: true,
    normalizedPrivacy,
    isInboxDraft: false,
    normalizedMetadata,
  };
}

export function prepareAndValidatePlatformTargets(params: {
  platformSettings: any[];
  masterCaption?: string | null;
  mediaAsset?: { mimeType?: string | null; duration?: number | null } | null;
  requireTikTokCompliance: boolean;
  initialPlatformStatus?: string;
}): {
  valid: boolean;
  error?: string;
  errorCode?: string;
  targets: any[];
} {
  const normalizedTargets: any[] = [];

  for (const p of params.platformSettings) {
    let metadataObj: any = p.metadata;
    if (typeof metadataObj === 'string') {
      try {
        metadataObj = JSON.parse(metadataObj);
      } catch {
        metadataObj = {};
      }
    } else if (!metadataObj || typeof metadataObj !== 'object') {
      metadataObj = {};
    } else {
      metadataObj = { ...metadataObj };
    }

    if (p.platform === 'TIKTOK') {
      const mediaDurationSeconds =
        typeof params.mediaAsset?.duration === 'number' && isFinite(params.mediaAsset.duration)
          ? params.mediaAsset.duration
          : typeof metadataObj.mediaDurationSeconds === 'number'
          ? metadataObj.mediaDurationSeconds
          : undefined;

      if (mediaDurationSeconds !== undefined) {
        metadataObj.mediaDurationSeconds = mediaDurationSeconds;
      }

      const creatorInfoSnapshot =
        metadataObj.tiktokCreatorInfoSnapshot && typeof metadataObj.tiktokCreatorInfoSnapshot === 'object'
          ? (metadataObj.tiktokCreatorInfoSnapshot as TikTokCreatorInfo)
          : undefined;

      const check = validateTikTokDirectPostCompliance({
        contentType: p.contentType,
        visibility: p.visibility,
        caption: p.customCaption || params.masterCaption,
        hashtags: p.hashtags,
        metadata: metadataObj,
        mediaMimeType: params.mediaAsset?.mimeType,
        mediaDurationSeconds,
        creatorInfo: creatorInfoSnapshot,
        requireConsent: params.requireTikTokCompliance,
        requirePrivacy: params.requireTikTokCompliance,
        requireCreatorCanPost: params.requireTikTokCompliance,
      });

      if (!check.valid) {
        return {
          valid: false,
          error: check.error,
          errorCode: check.errorCode,
          targets: [],
        };
      }

      metadataObj = {
        ...metadataObj,
        ...check.normalizedMetadata,
        enforceDirectPostCompliance: params.requireTikTokCompliance && !check.isInboxDraft,
      };

      normalizedTargets.push({
        socialAccountId: p.socialAccountId,
        platform: p.platform,
        customCaption: p.customCaption || null,
        hashtags: p.hashtags || null,
        contentType: p.contentType || 'VIDEO',
        visibility: check.normalizedPrivacy || '',
        metadata: JSON.stringify(metadataObj),
        ...(params.initialPlatformStatus ? { status: params.initialPlatformStatus } : {}),
      });
    } else {
      normalizedTargets.push({
        socialAccountId: p.socialAccountId,
        platform: p.platform,
        customCaption: p.customCaption || null,
        hashtags: p.hashtags || null,
        contentType: p.contentType || 'POST',
        visibility: p.visibility || 'PUBLIC',
        metadata: JSON.stringify(metadataObj),
        ...(params.initialPlatformStatus ? { status: params.initialPlatformStatus } : {}),
      });
    }
  }

  return {
    valid: true,
    targets: normalizedTargets,
  };
}
