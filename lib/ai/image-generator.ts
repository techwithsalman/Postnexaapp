/**
 * PostNexa AI Visual Copilot — Dedicated VIP AI Image Post Generator
 *
 * SAFETY GUARD: Image generation is gated behind ENABLE_AI_IMAGE_GENERATION=true.
 * It is DISABLED by default to prevent any accidental paid usage or unexpected API costs.
 * Models:
 * - Default: gemini-3.1-flash-image (Nano Banana 2, ~$0.067/img, 3 credits)
 * - VIP Tier: gemini-3-pro-image (Nano Banana Pro, ~$0.134/img, 6 credits)
 */

import { getEnv } from '@/lib/env';
import {
  AiImageGenerateInput,
  AiImageGenerateResult,
  VipImageGenerateInput,
  VipImageGenerateResult,
  VipAspectRatio,
} from './studio-copilot-types';

export const GEMINI_IMAGE_MODELS = {
  FLASH: 'gemini-3.1-flash-image',
  PRO: 'gemini-3-pro-image',
  FLASH_LITE: 'gemini-3.1-flash-lite-image',
} as const;

export const CLOUDFLARE_IMAGE_MODELS = {
  FLUX_SCHNELL: '@cf/black-forest-labs/flux-1-schnell',
  SDXL_BASE: '@cf/stabilityai/stable-diffusion-xl-base-1.0',
} as const;

export interface ImageProviderStatus {
  enabled: boolean;
  provider: string;
  defaultModel: string;
  vipModel: string;
  models: {
    flash: { name: string; costPerImage: string; credits: number };
    pro: { name: string; costPerImage: string; credits: number };
  };
  supportedAspectRatios: VipAspectRatio[];
  freeTierStatus: string;
}

/**
 * Returns the current configuration, model tiers, and pricing status for AI image generation
 */
export function getImageProviderStatus(): ImageProviderStatus {
  const isEnabled = getEnv('ENABLE_AI_IMAGE_GENERATION', 'false').toLowerCase() === 'true';

  return {
    enabled: isEnabled,
    provider: 'Google Gemini Image API',
    defaultModel: GEMINI_IMAGE_MODELS.FLASH,
    vipModel: GEMINI_IMAGE_MODELS.PRO,
    models: {
      flash: {
        name: GEMINI_IMAGE_MODELS.FLASH,
        costPerImage: '$0.067 (1,120 output tokens @ $60/1M tokens)',
        credits: 3,
      },
      pro: {
        name: GEMINI_IMAGE_MODELS.PRO,
        costPerImage: '$0.134 (1,120 output tokens @ $120/1M tokens)',
        credits: 6,
      },
    },
    supportedAspectRatios: ['1:1', '4:5', '9:16', '16:9'],
    freeTierStatus: 'Requires active Google Cloud billing or promotional image quota in Google AI Studio',
  };
}

/**
 * Generates a complete marketing poster as a raster image using Google's Gemini Image API
 */
export async function generateGeminiRasterImage(
  input: VipImageGenerateInput,
  options?: { apiKey?: string; signal?: AbortSignal }
): Promise<VipImageGenerateResult> {
  const isEnabled = getEnv('ENABLE_AI_IMAGE_GENERATION', 'false').toLowerCase() === 'true';

  // Strict Cost Protection Guard
  if (!isEnabled) {
    return {
      success: false,
      gated: true,
      error:
        'VIP AI Image Generation is currently gated. Set ENABLE_AI_IMAGE_GENERATION=true to activate once billing and cost approval are confirmed.',
    };
  }

  const apiKey = options?.apiKey || getEnv('GEMINI_API_KEY');
  if (!apiKey) {
    return {
      success: false,
      error: 'GEMINI_API_KEY is not configured in environment variables.',
    };
  }

  const qualityTier = input.qualityTier || 'flash';
  const model = qualityTier === 'pro' ? GEMINI_IMAGE_MODELS.PRO : GEMINI_IMAGE_MODELS.FLASH;
  const aspectRatio: VipAspectRatio = input.aspectRatio || '1:1';

  // Build high-converting commercial marketing prompt
  const userPrompt = input.prompt.trim();
  const enhancedPrompt = `${userPrompt}. Professional marketing poster for social media advertising, vibrant lighting, crisp commercial typography, sleek modern graphic design aesthetic, 8k resolution, clean composition, high visual balance, no blurry elements, no distorted text.`;

  const parts: any[] = [{ text: enhancedPrompt }];

  // Attach optional user brand logo or reference image
  if (input.logoBase64 && input.logoBase64.length > 50) {
    const cleanBase64 = input.logoBase64.replace(/^data:[^;]+;base64,/, '');
    const mime = input.logoMimeType || 'image/png';
    parts.push({
      inlineData: {
        mimeType: mime,
        data: cleanBase64,
      },
    });
  }

  const cleanModel = model.replace(/^models\//, '').trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;

  const payload = {
    contents: [
      {
        role: 'user',
        parts,
      },
    ],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: {
        aspectRatio,
        imageSize: '1K',
      },
    },
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
      signal: options?.signal,
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const errMsg =
        errData?.error?.message || `Google Gemini API returned HTTP ${response.status}: ${response.statusText}`;
      return {
        success: false,
        error: errMsg,
      };
    }

    const data = await response.json();
    const candidates = data?.candidates || [];
    const candidateParts = candidates[0]?.content?.parts || [];

    let base64Image: string | null = null;
    for (const part of candidateParts) {
      if (part?.inlineData?.data) {
        base64Image = part.inlineData.data;
        break;
      }
    }

    if (!base64Image) {
      return {
        success: false,
        error: 'No image data returned from Gemini image model. Please try a different prompt.',
      };
    }

    return {
      success: true,
      imageUrl: `data:image/png;base64,${base64Image}`,
      aspectRatio,
      modelUsed: model,
    };
  } catch (err: any) {
    console.error('[Gemini Image Generation Error]:', err);
    return {
      success: false,
      error: err.message || 'Failed to communicate with Google Gemini Image API.',
    };
  }
}

/**
 * Backward compatibility wrapper for existing Cloudflare Workers AI / test suite
 */
export async function generateAiImage(
  input: AiImageGenerateInput,
  cfContext?: any
): Promise<AiImageGenerateResult> {
  const isEnabled = getEnv('ENABLE_AI_IMAGE_GENERATION', 'false').toLowerCase() === 'true';

  if (!isEnabled) {
    return {
      success: false,
      error:
        'AI Image Generation is currently in preview and gated. Set ENABLE_AI_IMAGE_GENERATION=true to activate once approved.',
    };
  }

  try {
    const ai = cfContext?.env?.AI || (globalThis as any).AI;
    if (!ai || typeof ai.run !== 'function') {
      return {
        success: false,
        error: 'Cloudflare Workers AI binding (env.AI) is not available in the current environment.',
      };
    }

    const response = await ai.run(CLOUDFLARE_IMAGE_MODELS.FLUX_SCHNELL, {
      prompt: input.prompt.trim(),
      steps: 4,
    });

    if (!response) {
      throw new Error('No response returned from Cloudflare Workers AI image model.');
    }

    const buffer = Buffer.isBuffer(response) ? response : Buffer.from(response);
    const base64Data = `data:image/png;base64,${buffer.toString('base64')}`;

    return {
      success: true,
      imageUrl: base64Data,
    };
  } catch (err: any) {
    console.error('[AI Image Generator Error]', err);
    return {
      success: false,
      error: err.message || 'Failed to generate AI image asset.',
    };
  }
}
