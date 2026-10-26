export type CopilotPlatform =
  | 'INSTAGRAM_POST'
  | 'INSTAGRAM_STORY'
  | 'FACEBOOK_POST'
  | 'TIKTOK_COVER'
  | 'YOUTUBE_THUMBNAIL'
  | 'LINKEDIN_POST'
  | 'PINTEREST_PIN';

export type CopilotStyle =
  | 'MINIMALIST'
  | 'BOLD'
  | 'DARK_TECH'
  | 'LUXURY'
  | 'VIBRANT'
  | 'CORPORATE'
  | 'EDITORIAL';

export interface PromptToDesignInput {
  prompt: string;
  platform?: CopilotPlatform;
  style?: CopilotStyle;
  useBrandKit?: boolean;
  brandKit?: {
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    backgroundColor: string;
    fontHeading: string;
    fontBody: string;
  } | null;
  targetWidth?: number;
  targetHeight?: number;
  /** Available workspace media assets for real screenshot / logo ingestion */
  workspaceMedia?: Array<{
    id: string;
    url: string;
    originalName?: string;
    displayUrl?: string;
    width?: number;
    height?: number;
  }>;
}

export interface DesignConcept {
  id: string;
  name: string;
  description: string;
  canvasData: {
    version: string;
    background?: string;
    backgroundColor?: string;
    objects: any[];
    [key: string]: any;
  };
  /** Base64 / SVG visual thumbnail preview data for the UI */
  thumbnailPreview?: string;
  thumbnailUrl?: string;
}

export interface AiImageGenerateInput {
  prompt: string;
  width?: number;
  height?: number;
  style?: string;
}

export interface AiImageGenerateResult {
  success: boolean;
  imageUrl?: string;
  mediaId?: string;
  error?: string;
}

export type VipAspectRatio = '1:1' | '4:5' | '9:16' | '16:9';
export type VipQualityTier = 'flash' | 'pro';

export interface VipImageGenerateInput {
  prompt: string;
  aspectRatio?: VipAspectRatio;
  qualityTier?: VipQualityTier;
  logoBase64?: string;
  logoMimeType?: string;
  workspaceId?: string;
  userId?: string;
}

export interface VipImageGenerateResult {
  success: boolean;
  imageUrl?: string;
  mediaAssetId?: string;
  aspectRatio?: VipAspectRatio;
  modelUsed?: string;
  error?: string;
  gated?: boolean;
}

export type TextTransformType =
  | 'REWRITE'
  | 'SHORTEN'
  | 'EXPAND'
  | 'PROFESSIONAL'
  | 'CATCHY'
  | 'CTA'
  | 'TRANSLATE';

export interface TextTransformInput {
  text: string;
  action: TextTransformType;
  targetLanguage?: string;
  platform?: string;
}
