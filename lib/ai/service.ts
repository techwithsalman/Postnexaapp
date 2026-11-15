import { getEnv } from '@/lib/env';
import { GenerateCaptionsInput, GenerateCaptionsResult, AiServiceError } from './types';
import { buildCaptionPrompt } from './prompts';
import { parseAndValidateAiResponse } from './validator';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash-lite';

export interface ProviderConfig {
  provider: 'gemini' | 'openai';
  apiKey: string;
  model: string;
}

export interface GeminiMultimodalInlinePart {
  base64: string;
  mimeType?: string;
}

export function resolveAiProvider(): ProviderConfig {
  const explicitProvider = getEnv('AI_PROVIDER', '').toLowerCase();

  // If explicit provider is requested, honor it strictly (no automatic surprise fallback to other provider)
  if (explicitProvider === 'gemini') {
    const apiKey = getEnv('GEMINI_API_KEY');
    if (!apiKey) {
      throw new AiServiceError(
        'Gemini API is selected but GEMINI_API_KEY is not configured in environment variables.',
        'AI_NOT_CONFIGURED',
        503
      );
    }
    const model = getEnv('GEMINI_MODEL', DEFAULT_GEMINI_MODEL).replace(/^models\//, '');
    return { provider: 'gemini', apiKey, model };
  }

  if (explicitProvider === 'openai') {
    const apiKey = getEnv('OPENAI_API_KEY');
    if (!apiKey) {
      throw new AiServiceError(
        'OpenAI is selected but OPENAI_API_KEY is not configured in environment variables.',
        'AI_NOT_CONFIGURED',
        503
      );
    }
    const model = getEnv('OPENAI_MODEL', 'gpt-4o-mini');
    return { provider: 'openai', apiKey, model };
  }

  // Automatic selection when AI_PROVIDER is not set: prefer Gemini, then OpenAI
  const geminiKey = getEnv('GEMINI_API_KEY');
  if (geminiKey) {
    const model = getEnv('GEMINI_MODEL', DEFAULT_GEMINI_MODEL).replace(/^models\//, '');
    return { provider: 'gemini', apiKey: geminiKey, model };
  }

  const openaiKey = getEnv('OPENAI_API_KEY');
  if (openaiKey) {
    const model = getEnv('OPENAI_MODEL', 'gpt-4o-mini');
    return { provider: 'openai', apiKey: openaiKey, model };
  }

  throw new AiServiceError(
    'AI Caption Generator is unconfigured. Please configure GEMINI_API_KEY or OPENAI_API_KEY in your environment.',
    'AI_NOT_CONFIGURED',
    503
  );
}

export async function callGeminiApi(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  model: string,
  options?: {
    /** AbortSignal for timeout / cancellation support */
    signal?: AbortSignal;
    /** Override max output tokens (default: 2048) */
    maxOutputTokens?: number;
    /** Multimodal image / video frame inline parts */
    inlineParts?: GeminiMultimodalInlinePart[];
    /** Custom temperature override (default: 0.7) */
    temperature?: number;
  }
): Promise<string> {
  // Use secure authentication header (x-goog-api-key) rather than URL query parameters to avoid logging secrets
  const cleanModel = model.replace(/^models\//, '').trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;

  const parts: any[] = [{ text: userPrompt }];

  if (options?.inlineParts && Array.isArray(options.inlineParts)) {
    for (const part of options.inlineParts) {
      if (part.base64 && part.base64.trim().length > 0) {
        parts.push({
          inline_data: {
            mime_type: part.mimeType || 'image/jpeg',
            data: part.base64.trim(),
          },
        });
      }
    }
  }

  const payload: any = {
    contents: [
      {
        role: 'user',
        parts,
      },
    ],
    generationConfig: {
      temperature: options?.temperature ?? 0.7,
      topP: 0.95,
      maxOutputTokens: options?.maxOutputTokens ?? 2048,
      responseMimeType: 'application/json',
    },
  };

  if (systemPrompt && systemPrompt.trim().length > 0) {
    payload.system_instruction = {
      parts: [{ text: systemPrompt.trim() }],
    };
  }

  let res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(payload),
    signal: options?.signal,
  }).catch((err: any) => {
    // AbortError is thrown when AbortController.abort() fires (e.g. our 25s timeout)
    if (err?.name === 'AbortError' || options?.signal?.aborted) {
      throw new AiServiceError(
        'Gemini API timed out. The request took too long. Try a shorter or simpler prompt.',
        'GEMINI_TIMEOUT',
        504
      );
    }
    throw err;
  });

  let data = await res.json().catch(() => ({}));

  // Automatic Fallback: If 400 is returned mentioning system_instruction, retry with combined prompt and valid role: 'user'
  if (
    res.status === 400 &&
    payload.system_instruction &&
    typeof data?.error?.message === 'string' &&
    data.error.message.toLowerCase().includes('system_instruction')
  ) {
    const fallbackPayload = {
      contents: [
        {
          role: 'user',
          parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }],
        },
      ],
      generationConfig: payload.generationConfig,
    };
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(fallbackPayload),
    });
    data = await res.json().catch(() => ({}));
  }

  // Automatic Model Migration Fallback:
  // If the configured model is retired/not found (HTTP 404), try Google's active flash models
  if (res.status === 404) {
    const candidateFallbacks = ['gemini-flash-lite-latest', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'].filter((m) => m !== cleanModel);
    for (const altModel of candidateFallbacks) {
      const altUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(altModel)}:generateContent`;
      const altRes = await fetch(altUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
      });
      if (altRes.ok) {
        res = altRes;
        data = await altRes.json().catch(() => ({}));
        break;
      }
    }
  }

  if (!res.ok) {
    const errMsg = data?.error?.message || `Gemini API returned HTTP ${res.status}`;
    console.error('[Gemini API Error]', res.status, errMsg, data?.error?.details || '');
    throw new AiServiceError(
      `Gemini generation failed: ${errMsg}`,
      data?.error?.status || 'GEMINI_ERROR',
      res.status >= 500 ? 502 : res.status
    );
  }

  const responseParts = data?.candidates?.[0]?.content?.parts || [];
  // Ensure we extract the actual output text and skip reasoning/thought parts (where thought: true)
  const answerPart = responseParts.find((p: any) => !p.thought && typeof p.text === 'string') || responseParts[0];
  const candidateText = answerPart?.text;
  if (!candidateText) {
    throw new AiServiceError('Gemini returned an empty response candidate.', 'GEMINI_EMPTY_RESPONSE', 502);
  }

  return candidateText;
}

export async function callOpenAiApi(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  model: string,
  options?: {
    signal?: AbortSignal;
    inlineParts?: GeminiMultimodalInlinePart[];
    temperature?: number;
  }
): Promise<string> {
  const url = 'https://api.openai.com/v1/chat/completions';

  let userContent: any;
  if (options?.inlineParts && options.inlineParts.length > 0) {
    userContent = [{ type: 'text', text: userPrompt }];
    for (const part of options.inlineParts) {
      if (part.base64 && part.base64.trim().length > 0) {
        userContent.push({
          type: 'image_url',
          image_url: {
            url: `data:${part.mimeType || 'image/jpeg'};base64,${part.base64.trim()}`,
            detail: 'low',
          },
        });
      }
    }
  } else {
    userContent = userPrompt;
  }

  const payload = {
    model: model || 'gpt-4o-mini',
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
    response_format: { type: 'json_object' },
    temperature: options?.temperature ?? 0.7,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: options?.signal,
  }).catch((err: any) => {
    if (err?.name === 'AbortError' || options?.signal?.aborted) {
      throw new AiServiceError(
        'OpenAI API timed out.',
        'OPENAI_TIMEOUT',
        504
      );
    }
    throw err;
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const errMsg = data?.error?.message || `OpenAI API returned HTTP ${res.status}`;
    console.error('[OpenAI API Error]', res.status, errMsg);
    throw new AiServiceError(
      `OpenAI generation failed: ${errMsg}`,
      data?.error?.code || 'OPENAI_ERROR',
      res.status >= 500 ? 502 : res.status
    );
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new AiServiceError('OpenAI returned an empty response choice.', 'OPENAI_EMPTY_RESPONSE', 502);
  }

  return content;
}

export async function executeAiCaptionGeneration(
  input: GenerateCaptionsInput
): Promise<{ variations: any[]; provider: 'gemini' | 'openai'; model: string }> {
  const config = resolveAiProvider();
  const { systemPrompt, userPrompt } = buildCaptionPrompt(input);

  let rawOutput = '';
  if (config.provider === 'gemini') {
    rawOutput = await callGeminiApi(systemPrompt, userPrompt, config.apiKey, config.model);
  } else if (config.provider === 'openai') {
    rawOutput = await callOpenAiApi(systemPrompt, userPrompt, config.apiKey, config.model);
  }

  const variations = parseAndValidateAiResponse(rawOutput, input.platform, input.targetLength);

  return {
    variations,
    provider: config.provider,
    model: config.model,
  };
}
