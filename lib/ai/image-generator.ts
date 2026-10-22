/**
 * PostNexa AI Visual Copilot — Optional AI Image Generation Engine
 *
 * SAFETY GUARD: Image generation is gated behind ENABLE_AI_IMAGE_GENERATION=true.
 * It is DISABLED by default to prevent any accidental paid usage or unexpected API costs.
 */

import { getEnv } from '@/lib/env';
import { AiImageGenerateInput, AiImageGenerateResult } from './studio-copilot-types';

export const CLOUDFLARE_IMAGE_MODELS = {
  FLUX_SCHNELL: '@cf/black-forest-labs/flux-1-schnell',
  SDXL_BASE: '@cf/stabilityai/stable-diffusion-xl-base-1.0',
} as const;

export interface ImageProviderStatus {
  enabled: boolean;
  provider: string;
  model: string;
  estimatedCostPerImage: string;
  freeTierStatus: string;
}

/**
 * Returns the current configuration and pricing status for AI image generation
 */
export function getImageProviderStatus(): ImageProviderStatus {
  const isEnabled = getEnv('ENABLE_AI_IMAGE_GENERATION', 'false').toLowerCase() === 'true';

  return {
    enabled: isEnabled,
    provider: 'Cloudflare Workers AI',
    model: CLOUDFLARE_IMAGE_MODELS.FLUX_SCHNELL,
    estimatedCostPerImage: '$0.003 (approx. 1,100 Neurons)',
    freeTierStatus: '10,000 Neurons/day free allocation on Cloudflare Workers',
  };
}

/**
 * Generates an image using Cloudflare Workers AI (if enabled) or Google Imagen
 */
export async function generateAiImage(
  input: AiImageGenerateInput,
  cfContext?: any
): Promise<AiImageGenerateResult> {
  const isEnabled = getEnv('ENABLE_AI_IMAGE_GENERATION', 'false').toLowerCase() === 'true';

  // Strict Cost Protection Guard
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
      steps: 4, // Flux schnell is optimized for 4-step generation
    });

    if (!response) {
      throw new Error('No response returned from Cloudflare Workers AI image model.');
    }

    // Workers AI returns an ArrayBuffer or binary stream of the generated JPEG/PNG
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
