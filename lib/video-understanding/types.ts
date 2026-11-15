import { AiPlatform, AiTone, AiLanguage, CaptionVariation } from '@/lib/ai/types';

export type VideoCaptionPlatform =
  | 'YOUTUBE'
  | 'INSTAGRAM'
  | 'FACEBOOK'
  | 'TIKTOK'
  | 'LINKEDIN'
  | 'PINTEREST'
  | 'X';

export type VideoAnalysisMode = 'FAST' | 'DEEP';

export type VideoProcessingStatus =
  | 'Pending'
  | 'Analyzing'
  | 'Generating Caption'
  | 'Completed'
  | 'Failed';

export interface SampledFrame {
  /** Timestamp in seconds within the video */
  timestamp: number;
  /** Data URL or base64 data for the frame image */
  dataUrl?: string;
  /** Pure base64 string without data:image/jpeg;base64, prefix */
  base64: string;
  /** Image MIME type (e.g. image/jpeg or image/webp) */
  mimeType: 'image/jpeg' | 'image/webp' | 'image/png';
  /** Width of the sampled frame */
  width?: number;
  /** Height of the sampled frame */
  height?: number;
}

export interface VideoUnderstandingMetadata {
  filename: string;
  size: number;
  mimeType: string;
  duration?: number | null;
  width?: number | null;
  height?: number | null;
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:5' | 'other';
  hasAudio?: boolean;
  sampledFramesCount?: number;
}

export interface GeneratedVideoContent {
  /** Platform-optimized title (especially crucial for YouTube and Pinterest) */
  title: string;
  /** Comprehensive video description (for YouTube, Pinterest, or detailed posts) */
  description: string;
  /** Main social media caption tailored to platform style & character limit */
  caption: string;
  /** Highly relevant, non-spammy hashtags starting with '#' */
  hashtags: string[];
  /** Search keywords and SEO tags */
  keywords: string[];
  /** The target platform this content was tailored for */
  platform: VideoCaptionPlatform;
  /** Short summary of what was visually detected in the video */
  visualSummary?: string;
  /** Character count of the caption */
  characterCount?: number;
}

export interface VideoAnalysisInput {
  videoMetadata: VideoUnderstandingMetadata;
  frames: SampledFrame[];
  platform: VideoCaptionPlatform;
  audioTranscript?: string;
  mode?: VideoAnalysisMode;
  contextPrompt?: string;
  idempotencyKey?: string;
}

export interface VideoCaptionItemState {
  id: string;
  file?: File | Blob;
  mediaAssetId?: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  metadata: VideoUnderstandingMetadata;
  frames: SampledFrame[];
  status: VideoProcessingStatus;
  progressPercent: number;
  statusMessage?: string;
  content?: GeneratedVideoContent;
  errorMessage?: string;
  retryCount: number;
}

export interface VideoCaptionGenerationResult {
  content: GeneratedVideoContent;
  provider: 'gemini' | 'openai';
  model: string;
  processingTimeMs: number;
  idempotencyKey: string;
}

export const SUPPORTED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
] as const;

export const MAX_VIDEO_FILE_SIZE_BYTES = 100 * 1024 * 1024; // 100MB
export const MAX_VIDEO_DURATION_SECONDS = 900; // 15 minutes
export const DEFAULT_FRAME_SAMPLE_COUNT_FAST = 3;
export const DEFAULT_FRAME_SAMPLE_COUNT_DEEP = 5;
