import {
  VideoCaptionPlatform,
  GeneratedVideoContent,
  VideoUnderstandingMetadata,
  SUPPORTED_VIDEO_MIME_TYPES,
  MAX_VIDEO_FILE_SIZE_BYTES,
  MAX_VIDEO_DURATION_SECONDS,
} from './types';
import { AiPlatform, PLATFORM_LIMITS } from '@/lib/ai/types';

export class VideoUnderstandingError extends Error {
  code: string;
  status: number;

  constructor(message: string, code = 'VIDEO_UNDERSTANDING_ERROR', status = 400) {
    super(message);
    this.name = 'VideoUnderstandingError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Validates uploaded video file properties (format, size, duration)
 */
export function validateVideoProperties(meta: Partial<VideoUnderstandingMetadata>): void {
  if (!meta.filename) {
    throw new VideoUnderstandingError('Video filename is required.', 'INVALID_VIDEO_METADATA', 400);
  }

  const mime = (meta.mimeType || '').toLowerCase();
  const lowerName = meta.filename.toLowerCase();
  const isExtensionValid =
    lowerName.endsWith('.mp4') ||
    lowerName.endsWith('.mov') ||
    lowerName.endsWith('.webm') ||
    lowerName.endsWith('.m4v');

  const isMimeValid =
    mime === '' ||
    SUPPORTED_VIDEO_MIME_TYPES.some((supported) => mime.includes(supported) || mime.startsWith('video/'));

  if (!isExtensionValid && !isMimeValid) {
    throw new VideoUnderstandingError(
      `Unsupported video format (${meta.mimeType || 'unknown'}). Supported formats are MP4, QuickTime (MOV), and WebM.`,
      'UNSUPPORTED_VIDEO_FORMAT',
      400
    );
  }

  if (meta.size && meta.size > MAX_VIDEO_FILE_SIZE_BYTES) {
    const sizeMb = (meta.size / (1024 * 1024)).toFixed(1);
    throw new VideoUnderstandingError(
      `Video size (${sizeMb} MB) exceeds the maximum allowed limit of 100 MB.`,
      'VIDEO_TOO_LARGE',
      400
    );
  }

  if (meta.duration && meta.duration > MAX_VIDEO_DURATION_SECONDS) {
    throw new VideoUnderstandingError(
      `Video duration (${Math.round(meta.duration)} seconds) exceeds the maximum allowed limit of 15 minutes.`,
      'VIDEO_TOO_LONG',
      400
    );
  }
}

/**
 * Normalizes and sanitizes a list of hashtags
 */
export function normalizeHashtags(rawHashtags: any): string[] {
  if (!rawHashtags) return [];

  let list: string[] = [];
  if (Array.isArray(rawHashtags)) {
    list = rawHashtags.map((h) => String(h || ''));
  } else if (typeof rawHashtags === 'string') {
    list = rawHashtags.split(/[,\s]+/);
  }

  const cleaned = list
    .map((tag) => tag.trim())
    .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`))
    .map((tag) => '#' + tag.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, ''))
    .filter((tag) => tag.length > 1);

  return Array.from(new Set(cleaned));
}

/**
 * Normalizes and sanitizes a list of keywords
 */
export function normalizeKeywords(rawKeywords: any): string[] {
  if (!rawKeywords) return [];

  let list: string[] = [];
  if (Array.isArray(rawKeywords)) {
    list = rawKeywords.map((k) => String(k || ''));
  } else if (typeof rawKeywords === 'string') {
    list = rawKeywords.split(/[,\n]+/);
  }

  return Array.from(
    new Set(
      list
        .map((k) => k.trim().replace(/^[#\-\*\d\.]+\s*/, '').trim())
        .filter((k) => k.length >= 2)
    )
  );
}

/**
 * Parses and validates raw LLM output into structured GeneratedVideoContent
 */
export function parseAndValidateVideoAiResponse(
  rawOutput: string,
  platform: VideoCaptionPlatform
): GeneratedVideoContent {
  if (!rawOutput || rawOutput.trim().length === 0) {
    throw new VideoUnderstandingError('AI provider returned an empty response.', 'AI_EMPTY_RESPONSE', 502);
  }

  let cleaned = rawOutput.trim();

  // Strip code block fences if present
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        parsed = JSON.parse(jsonMatch[0]);
      } catch {
        throw new VideoUnderstandingError(
          'Failed to parse AI video understanding output as JSON.',
          'AI_MALFORMED_JSON',
          502
        );
      }
    } else {
      throw new VideoUnderstandingError(
        'AI response was not in the required JSON format.',
        'AI_MALFORMED_JSON',
        502
      );
    }
  }

  let title = (parsed.title || parsed.videoTitle || parsed.headline || '').trim();
  let description = (parsed.description || parsed.videoDescription || '').trim();
  let caption = (parsed.caption || parsed.socialMediaCaption || '').trim();
  let hashtags = normalizeHashtags(parsed.hashtags || parsed.tags);
  let keywords = normalizeKeywords(parsed.keywords || parsed.seoKeywords || parsed.topics);
  let visualSummary = (parsed.visualSummary || parsed.summary || '').trim();

  if (!caption && description) {
    caption = description;
  }
  if (!title && caption) {
    title = caption.split('\n')[0].slice(0, 80).trim();
  }
  if (!description && caption) {
    description = caption;
  }

  caption = caption.replace(/#\w+/g, '').replace(/\s{2,}/g, ' ').trim();

  const platformLimit = PLATFORM_LIMITS[platform as AiPlatform] || { captionMax: 2200, recommendedHashtags: 5 };

  if (platform === 'X') {
    const hashtagsStr = hashtags.slice(0, 3).join(' ');
    const maxCaptionChars = 280 - (hashtagsStr ? hashtagsStr.length + 1 : 0);
    if (caption.length > maxCaptionChars) {
      caption = caption.slice(0, Math.max(20, maxCaptionChars - 3)).trim() + '...';
    }
    hashtags = hashtags.slice(0, 3);
  } else if (caption.length > platformLimit.captionMax) {
    caption = caption.slice(0, platformLimit.captionMax - 3).trim() + '...';
  }

  if (platform === 'YOUTUBE') {
    if (title.length > 100) {
      title = title.slice(0, 97).trim() + '...';
    }
  } else if (platform === 'PINTEREST') {
    if (title.length > 100) {
      title = title.slice(0, 97).trim() + '...';
    }
    if (description.length > 500) {
      description = description.slice(0, 497).trim() + '...';
    }
  }

  return {
    title: title || 'Untitled Video',
    description: description || caption,
    caption: caption || title,
    hashtags: hashtags.length > 0 ? hashtags : ['#video', '#content', '#socialmedia'],
    keywords: keywords.length > 0 ? keywords : ['video content', 'social media', 'creator'],
    platform,
    visualSummary: visualSummary || undefined,
    characterCount: caption.length,
  };
}
