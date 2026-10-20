import { AiPlatform, CaptionVariation, PLATFORM_LIMITS, AiServiceError } from './types';

export function parseAndValidateAiResponse(
  rawText: string,
  platform: AiPlatform
): CaptionVariation[] {
  if (!rawText || typeof rawText !== 'string') {
    throw new AiServiceError('Empty response received from AI provider.', 'AI_EMPTY_RESPONSE', 502);
  }

  // 1. Clean markdown code fences if provider wraps response in ```json ... ```
  let cleanJson = rawText.trim();
  cleanJson = cleanJson.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();

  // Find the outermost JSON object bounds if there is leading/trailing conversational text
  const firstBrace = cleanJson.indexOf('{');
  const lastBrace = cleanJson.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    cleanJson = cleanJson.slice(firstBrace, lastBrace + 1);
  }

  let parsed: any;
  try {
    parsed = JSON.parse(cleanJson);
  } catch (err: any) {
    // Graceful fallback: attempt to extract plain text and hashtags if AI returned raw text
    const extractedTags = cleanJson.match(/#[\w\u0600-\u06FF]+/g) || [];
    const plainCaption = cleanJson
      .replace(/#[\w\u0600-\u06FF]+/g, '')
      .replace(/^(here (is|are)[^:]*:|sure[^:]*:|caption:|post:)/i, '')
      .trim();

    if (plainCaption.length >= 10) {
      parsed = {
        variations: [
          {
            caption: plainCaption,
            hashtags: extractedTags,
          },
        ],
      };
    } else {
      console.error('[AI Validator Error] Failed to parse JSON response:', rawText);
      throw new AiServiceError(
        'AI provider returned an unparseable response. Please try again.',
        'AI_MALFORMED_JSON',
        502
      );
    }
  }

  const rawVariations = Array.isArray(parsed?.variations)
    ? parsed.variations
    : Array.isArray(parsed)
    ? parsed
    : null;

  if (!rawVariations || rawVariations.length === 0) {
    throw new AiServiceError(
      'AI provider response did not contain valid caption variations.',
      'AI_INVALID_STRUCTURE',
      502
    );
  }

  const limits = PLATFORM_LIMITS[platform] || { captionMax: 2200, recommendedHashtags: 10 };

  const validatedVariations: CaptionVariation[] = rawVariations.slice(0, 3).map((item: any, idx: number) => {
    let caption = typeof item.caption === 'string' ? item.caption.trim() : '';
    const headline = typeof item.headline === 'string' ? item.headline.trim() : undefined;
    const callToAction = typeof item.callToAction === 'string' ? item.callToAction.trim() : undefined;

    // Normalize hashtags
    let hashtags: string[] = [];
    if (Array.isArray(item.hashtags)) {
      hashtags = item.hashtags
        .map((tag: any) => {
          if (typeof tag !== 'string') return '';
          let cleaned = tag.trim();
          if (!cleaned.startsWith('#')) cleaned = `#${cleaned}`;
          // Remove spaces and punctuation within tag
          return cleaned.replace(/[^\w\u0600-\u06FF#]/g, '');
        })
        .filter((tag: string) => tag.length > 1);
      // Deduplicate
      hashtags = Array.from(new Set(hashtags));
    }

    // Platform constraint enforcement
    if (platform === 'X') {
      let hashtagsStr = hashtags.length > 0 ? ` ${hashtags.join(' ')}` : '';
      let totalLen = caption.length + hashtagsStr.length;
      if (totalLen > limits.captionMax) {
        // If hashtags alone take more than 80 chars, prune hashtags
        while (hashtags.length > 1 && hashtagsStr.length > 80) {
          hashtags.pop();
          hashtagsStr = hashtags.length > 0 ? ` ${hashtags.join(' ')}` : '';
        }
        const allowedCaptionLen = Math.max(0, limits.captionMax - hashtagsStr.length - 3);
        caption = (caption.slice(0, allowedCaptionLen).trim() + '...').slice(
          0,
          Math.max(10, limits.captionMax - hashtagsStr.length)
        );
      }
    } else {
      if (caption.length > limits.captionMax) {
        caption = caption.slice(0, limits.captionMax - 3).trim() + '...';
      }
    }

    return {
      id: `var_${Date.now()}_${idx + 1}`,
      headline: headline || undefined,
      caption,
      hashtags,
      characterCount: caption.length,
      callToAction: callToAction || undefined,
    };
  });

  return validatedVariations;
}
