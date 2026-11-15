import {
  resolveAiProvider,
  callGeminiApi,
  callOpenAiApi,
  DEFAULT_GEMINI_MODEL,
} from '@/lib/ai/service';
import { AiServiceError } from '@/lib/ai/types';
import {
  VideoAnalysisInput,
  VideoCaptionGenerationResult,
} from './types';
import { buildVideoUnderstandingPrompt } from './prompts';
import { parseAndValidateVideoAiResponse, VideoUnderstandingError } from './validator';

export const DEFAULT_GEMINI_VIDEO_MODEL = DEFAULT_GEMINI_MODEL;

/**
 * Multimodal Gemini call that delegates directly to the central existing Gemini client in lib/ai/service
 */
export async function callGeminiMultimodalApi(
  systemPrompt: string,
  userPrompt: string,
  frames: { base64: string; mimeType: string }[],
  apiKey: string,
  model: string,
  options?: { signal?: AbortSignal }
): Promise<string> {
  try {
    return await callGeminiApi(systemPrompt, userPrompt, apiKey, model, {
      signal: options?.signal,
      inlineParts: frames,
      temperature: 0.6,
    });
  } catch (err: any) {
    if (err instanceof AiServiceError) {
      throw new VideoUnderstandingError(err.message, err.code, err.status);
    }
    throw err;
  }
}

/**
 * Vision OpenAI call that delegates directly to the central existing OpenAI client in lib/ai/service
 */
export async function callOpenAiVisionApi(
  systemPrompt: string,
  userPrompt: string,
  frames: { base64: string; mimeType: string }[],
  apiKey: string,
  model: string,
  options?: { signal?: AbortSignal }
): Promise<string> {
  try {
    return await callOpenAiApi(systemPrompt, userPrompt, apiKey, model, {
      signal: options?.signal,
      inlineParts: frames,
      temperature: 0.6,
    });
  } catch (err: any) {
    if (err instanceof AiServiceError) {
      throw new VideoUnderstandingError(err.message, err.code, err.status);
    }
    throw err;
  }
}

/**
 * Main execution function for AI Video Caption Generation
 * Reuses the central existing Gemini integration
 */
export async function executeVideoCaptionGeneration(
  input: VideoAnalysisInput,
  options?: { signal?: AbortSignal }
): Promise<VideoCaptionGenerationResult> {
  const startTime = Date.now();
  const config = resolveAiProvider();
  const { systemPrompt, userPrompt } = buildVideoUnderstandingPrompt(input);

  let rawOutput = '';
  if (config.provider === 'gemini') {
    rawOutput = await callGeminiMultimodalApi(
      systemPrompt,
      userPrompt,
      input.frames,
      config.apiKey,
      config.model,
      options
    );
  } else if (config.provider === 'openai') {
    rawOutput = await callOpenAiVisionApi(
      systemPrompt,
      userPrompt,
      input.frames,
      config.apiKey,
      config.model,
      options
    );
  }

  const content = parseAndValidateVideoAiResponse(rawOutput, input.platform);
  const processingTimeMs = Date.now() - startTime;

  return {
    content,
    provider: config.provider,
    model: config.model,
    processingTimeMs,
    idempotencyKey: input.idempotencyKey || `vcap_${Date.now()}`,
  };
}
