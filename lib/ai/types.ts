export type AiPlatform =
  | 'TIKTOK'
  | 'INSTAGRAM'
  | 'FACEBOOK'
  | 'YOUTUBE'
  | 'LINKEDIN'
  | 'X'
  | 'PINTEREST';

export type AiTone =
  | 'PROFESSIONAL'
  | 'CASUAL'
  | 'FRIENDLY'
  | 'EDUCATIONAL'
  | 'VIRAL'
  | 'FUNNY'
  | 'SALES';

export type AiLanguage =
  | 'ENGLISH'
  | 'URDU'
  | 'SPANISH'
  | 'ARABIC'
  | 'FRENCH'
  | 'GERMAN';

export const PLATFORM_LIMITS: Record<AiPlatform, { captionMax: number; recommendedHashtags: number }> = {
  X: { captionMax: 280, recommendedHashtags: 3 },
  INSTAGRAM: { captionMax: 2200, recommendedHashtags: 15 },
  TIKTOK: { captionMax: 4000, recommendedHashtags: 5 },
  FACEBOOK: { captionMax: 63206, recommendedHashtags: 4 },
  LINKEDIN: { captionMax: 3000, recommendedHashtags: 5 },
  YOUTUBE: { captionMax: 5000, recommendedHashtags: 8 },
  PINTEREST: { captionMax: 500, recommendedHashtags: 6 },
};

export type CaptionLengthType = 'SHORT' | 'MEDIUM' | 'LONG';

export interface GenerateCaptionsInput {
  topic: string;
  description?: string;
  platform: AiPlatform;
  tone: AiTone;
  language: AiLanguage;
  includeEmojis?: boolean;
  includeCallToAction?: boolean;
  hashtagCount?: number;
  idempotencyKey?: string;
  targetLength?: CaptionLengthType;
}

export interface CaptionVariation {
  id: string;
  headline?: string;
  caption: string;
  hashtags: string[];
  characterCount: number;
  lengthType?: CaptionLengthType;
  callToAction?: string;
}

export interface GenerateCaptionsResult {
  variations: CaptionVariation[];
  provider: 'gemini' | 'openai';
  model: string;
  creditsUsed: number;
  creditsRemaining: number;
  idempotencyKey: string;
}

export class AiServiceError extends Error {
  code: string;
  status: number;

  constructor(message: string, code = 'AI_ERROR', status = 500) {
    super(message);
    this.name = 'AiServiceError';
    this.code = code;
    this.status = status;
  }
}
