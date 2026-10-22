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
}

export interface DesignConcept {
  id: string;
  name: string;
  description: string;
  canvasData: {
    version: string;
    background: string;
    backgroundColor?: string;
    objects: any[];
  };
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
