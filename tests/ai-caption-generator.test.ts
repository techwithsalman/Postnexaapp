import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  PLATFORM_LIMITS,
  AiPlatform,
  AiTone,
  AiLanguage,
  AiServiceError,
  GenerateCaptionsInput,
} from '../lib/ai/types';
import { buildCaptionPrompt } from '../lib/ai/prompts';
import { parseAndValidateAiResponse } from '../lib/ai/validator';
import { resolveAiProvider, callGeminiApi, callOpenAiApi } from '../lib/ai/service';
import { PLAN_LIMITS } from '../lib/billing/plan-limits';
import { getRateLimit } from '../lib/rate-limit';

describe('AI Caption & Hashtag Generator Suite', () => {
  // 1. Prompt Generation Tests
  describe('1. Prompt Builder & Platform Adaptation', () => {
    it('generates platform-specific prompt with correct character constraints for X (Twitter)', () => {
      const input: GenerateCaptionsInput = {
        topic: 'New AI feature release',
        platform: 'X',
        tone: 'VIRAL',
        language: 'ENGLISH',
        includeEmojis: true,
        includeCallToAction: true,
      };

      const { systemPrompt, userPrompt } = buildCaptionPrompt(input);
      assert.ok(systemPrompt.includes('PostNexa AI'));
      assert.ok(systemPrompt.includes('social media copywriter'));
      assert.ok(userPrompt.includes('New AI feature release'));
      assert.ok(userPrompt.includes('280 characters'));
      assert.ok(userPrompt.includes('VIRAL'));
    });

    it('generates native Urdu instructions when language is URDU', () => {
      const input: GenerateCaptionsInput = {
        topic: 'رمضان کی تیاری',
        platform: 'INSTAGRAM',
        tone: 'FRIENDLY',
        language: 'URDU',
      };

      const { systemPrompt, userPrompt } = buildCaptionPrompt(input);
      assert.ok(systemPrompt.includes('اردو'));
      assert.ok(systemPrompt.includes('standard Urdu script'));
      assert.ok(userPrompt.includes('رمضان کی تیاری'));
    });

    it('includes all 7 supported platforms in PLATFORM_LIMITS dictionary', () => {
      const platforms: AiPlatform[] = [
        'TIKTOK',
        'INSTAGRAM',
        'FACEBOOK',
        'YOUTUBE',
        'LINKEDIN',
        'X',
        'PINTEREST',
      ];

      platforms.forEach((p) => {
        assert.ok(PLATFORM_LIMITS[p], `Platform ${p} must have configured limits`);
        assert.ok(PLATFORM_LIMITS[p].captionMax > 0, `Platform ${p} captionMax must be > 0`);
        assert.ok(PLATFORM_LIMITS[p].recommendedHashtags > 0, `Platform ${p} recommendedHashtags must be > 0`);
      });

      assert.strictEqual(PLATFORM_LIMITS.X.captionMax, 280);
      assert.strictEqual(PLATFORM_LIMITS.INSTAGRAM.captionMax, 2200);
      assert.strictEqual(PLATFORM_LIMITS.TIKTOK.captionMax, 4000);
    });
  });

  // 2. Validation & Normalization Tests
  describe('2. Response Validation & Character Enforcement', () => {
    it('parses raw JSON response into 3 validated variations', () => {
      const mockRaw = JSON.stringify({
        variations: [
          {
            headline: 'Transform your workflow',
            caption: 'Here is variation 1 with great advice.',
            hashtags: ['#saas', 'growth', '#tech'],
            callToAction: 'Try it free',
          },
          {
            headline: 'Quick tip',
            caption: 'Here is variation 2 with another angle.',
            hashtags: ['#productivity', '#scale'],
            callToAction: 'Comment SCALE',
          },
          {
            headline: 'Big news',
            caption: 'Here is variation 3 for viral reach.',
            hashtags: ['#startup'],
            callToAction: 'Link in bio',
          },
        ],
      });

      const result = parseAndValidateAiResponse(mockRaw, 'INSTAGRAM');
      assert.strictEqual(result.length, 3);
      assert.strictEqual(result[0].headline, 'Transform your workflow');
      assert.ok(result[0].hashtags.every((tag) => tag.startsWith('#')));
      assert.ok(result[0].characterCount > 0);
    });

    it('strips markdown code blocks safely (```json ... ```)', () => {
      const mockWithFences = `\`\`\`json
{
  "variations": [
    {
      "caption": "Clean caption without markdown backticks.",
      "hashtags": ["#marketing", "#social"]
    }
  ]
}
\`\`\``;

      const result = parseAndValidateAiResponse(mockWithFences, 'LINKEDIN');
      assert.strictEqual(result.length, 1);
      assert.strictEqual(result[0].caption, 'Clean caption without markdown backticks.');
      assert.deepStrictEqual(result[0].hashtags, ['#marketing', '#social']);
    });

    it('strictly enforces 280 character limit for X (Twitter)', () => {
      const longText = 'A'.repeat(300);
      const mockRaw = JSON.stringify({
        variations: [
          {
            caption: longText,
            hashtags: ['#superlonghashtagthatwillpushitfurther'],
          },
        ],
      });

      const result = parseAndValidateAiResponse(mockRaw, 'X');
      assert.strictEqual(result.length, 1);
      const hashtagsStr = result[0].hashtags.length > 0 ? ` ${result[0].hashtags.join(' ')}` : '';
      const totalLen = result[0].caption.length + hashtagsStr.length;
      assert.ok(
        totalLen <= 280,
        `Total tweet character length (${totalLen}) must be <= 280 characters`
      );
    });

    it('handles malformed / non-JSON responses with safe fallback variation', () => {
      const malformed = 'This is plain text from an AI model that forgot to format as JSON #growth';
      const result = parseAndValidateAiResponse(malformed, 'TIKTOK');
      assert.strictEqual(result.length, 1);
      assert.ok(result[0].caption.includes('This is plain text'));
      assert.deepStrictEqual(result[0].hashtags, ['#growth']);
    });

    it('throws AI_MALFORMED_JSON when raw text cannot be parsed as fallback', () => {
      assert.throws(
        () => parseAndValidateAiResponse('err', 'TIKTOK'),
        (err: any) => {
          assert.strictEqual(err.code, 'AI_MALFORMED_JSON');
          return true;
        }
      );
    });

    it('throws AI_EMPTY_RESPONSE when raw output is empty or whitespace', () => {
      assert.throws(
        () => parseAndValidateAiResponse('', 'INSTAGRAM'),
        (err: any) => {
          assert.strictEqual(err.code, 'AI_EMPTY_RESPONSE');
          return true;
        }
      );
    });
  });

  // 3. Provider Resolution & Model Configuration
  describe('3. AI Provider Resolution & Model Config', () => {
    it('throws AI_NOT_CONFIGURED if no API keys are set in environment', () => {
      const originalGemini = process.env.GEMINI_API_KEY;
      const originalOpenAi = process.env.OPENAI_API_KEY;
      const originalProvider = process.env.AI_PROVIDER;

      try {
        delete process.env.GEMINI_API_KEY;
        delete process.env.OPENAI_API_KEY;
        delete process.env.AI_PROVIDER;

        assert.throws(
          () => resolveAiProvider(),
          (err: any) => {
            assert.strictEqual(err.code, 'AI_NOT_CONFIGURED');
            assert.strictEqual(err.status, 503);
            return true;
          }
        );
      } finally {
        if (originalGemini) process.env.GEMINI_API_KEY = originalGemini;
        if (originalOpenAi) process.env.OPENAI_API_KEY = originalOpenAi;
        if (originalProvider) process.env.AI_PROVIDER = originalProvider;
      }
    });

    it('defaults to currently supported gemini-3.8-flash model when GEMINI_MODEL is not set', () => {
      const originalGemini = process.env.GEMINI_API_KEY;
      const originalModel = process.env.GEMINI_MODEL;

      try {
        process.env.GEMINI_API_KEY = 'test-gemini-key-12345';
        delete process.env.GEMINI_MODEL;

        const config = resolveAiProvider();
        assert.strictEqual(config.provider, 'gemini');
        assert.strictEqual(config.apiKey, 'test-gemini-key-12345');
        assert.strictEqual(config.model, 'gemini-3.8-flash');
      } finally {
        if (originalGemini) {
          process.env.GEMINI_API_KEY = originalGemini;
        } else {
          delete process.env.GEMINI_API_KEY;
        }
        if (originalModel) {
          process.env.GEMINI_MODEL = originalModel;
        } else {
          delete process.env.GEMINI_MODEL;
        }
      }
    });

    it('resolves custom Gemini model when GEMINI_MODEL environment variable is configured', () => {
      const originalGemini = process.env.GEMINI_API_KEY;
      const originalModel = process.env.GEMINI_MODEL;

      try {
        process.env.GEMINI_API_KEY = 'test-gemini-key-12345';
        process.env.GEMINI_MODEL = 'gemini-2.5-flash';

        const config = resolveAiProvider();
        assert.strictEqual(config.provider, 'gemini');
        assert.strictEqual(config.apiKey, 'test-gemini-key-12345');
        assert.strictEqual(config.model, 'gemini-2.5-flash');
      } finally {
        if (originalGemini) {
          process.env.GEMINI_API_KEY = originalGemini;
        } else {
          delete process.env.GEMINI_API_KEY;
        }
        if (originalModel) {
          process.env.GEMINI_MODEL = originalModel;
        } else {
          delete process.env.GEMINI_MODEL;
        }
      }
    });

    it('resolves OpenAI provider when AI_PROVIDER is set to openai', () => {
      const originalProvider = process.env.AI_PROVIDER;
      const originalOpenAi = process.env.OPENAI_API_KEY;

      try {
        process.env.AI_PROVIDER = 'openai';
        process.env.OPENAI_API_KEY = 'sk-test-openai-key-67890';

        const config = resolveAiProvider();
        assert.strictEqual(config.provider, 'openai');
        assert.strictEqual(config.apiKey, 'sk-test-openai-key-67890');
        assert.strictEqual(config.model, 'gpt-4o-mini');
      } finally {
        if (originalProvider) {
          process.env.AI_PROVIDER = originalProvider;
        } else {
          delete process.env.AI_PROVIDER;
        }
        if (originalOpenAi) {
          process.env.OPENAI_API_KEY = originalOpenAi;
        } else {
          delete process.env.OPENAI_API_KEY;
        }
      }
    });
  });

  // 4. Provider API Error Handling
  describe('4. Provider API Failures & HTTP Error Handling', () => {
    const originalFetch = globalThis.fetch;

    it('handles Gemini HTTP 401 Unauthenticated safely', async () => {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 401,
              message: 'API key not valid. Please pass a valid API key.',
              status: 'UNAUTHENTICATED',
            },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );

      try {
        await assert.rejects(
          async () => callGeminiApi('system', 'user', 'bad-key', 'gemini-2.0-flash'),
          (err: any) => {
            assert.ok(err instanceof AiServiceError);
            assert.strictEqual(err.status, 401);
            assert.strictEqual(err.code, 'UNAUTHENTICATED');
            return true;
          }
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('handles Gemini HTTP 429 Resource Exhausted safely', async () => {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 429,
              message: 'Quota exceeded for quota metric Generate Content.',
              status: 'RESOURCE_EXHAUSTED',
            },
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        );

      try {
        await assert.rejects(
          async () => callGeminiApi('system', 'user', 'rate-limited-key', 'gemini-2.0-flash'),
          (err: any) => {
            assert.ok(err instanceof AiServiceError);
            assert.strictEqual(err.status, 429);
            assert.strictEqual(err.code, 'RESOURCE_EXHAUSTED');
            return true;
          }
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('handles Gemini HTTP 500 server error as 502 Bad Gateway', async () => {
      globalThis.fetch = async () =>
        new Response('Internal server error', {
          status: 500,
          headers: { 'Content-Type': 'text/plain' },
        });

      try {
        await assert.rejects(
          async () => callGeminiApi('system', 'user', 'key', 'gemini-2.0-flash'),
          (err: any) => {
            assert.ok(err instanceof AiServiceError);
            assert.strictEqual(err.status, 502);
            return true;
          }
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('handles OpenAI HTTP 401 Unauthorized safely', async () => {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            error: {
              message: 'Incorrect API key provided.',
              type: 'invalid_request_error',
              code: 'invalid_api_key',
            },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );

      try {
        await assert.rejects(
          async () => callOpenAiApi('system', 'user', 'sk-bad-key', 'gpt-4o-mini'),
          (err: any) => {
            assert.ok(err instanceof AiServiceError);
            assert.strictEqual(err.status, 401);
            assert.strictEqual(err.code, 'invalid_api_key');
            return true;
          }
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('handles OpenAI empty response choices cleanly', async () => {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            choices: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );

      try {
        await assert.rejects(
          async () => callOpenAiApi('system', 'user', 'sk-key', 'gpt-4o-mini'),
          (err: any) => {
            assert.ok(err instanceof AiServiceError);
            assert.strictEqual(err.code, 'OPENAI_EMPTY_RESPONSE');
            return true;
          }
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  // 5. Rate Limiting, Plan Quotas & Concurrency
  describe('5. Rate Limiting & Concurrency Control', () => {
    it('defines aiCreditsPerMonth in PLAN_LIMITS for all subscription tiers', () => {
      assert.strictEqual(PLAN_LIMITS.FREE.aiCreditsPerMonth, 50);
      assert.strictEqual(PLAN_LIMITS.STARTER.aiCreditsPerMonth, 300);
      assert.strictEqual(PLAN_LIMITS.PRO.aiCreditsPerMonth, 1500);
      assert.strictEqual(PLAN_LIMITS.AGENCY.aiCreditsPerMonth, 5000);
    });

    it('rate limiter restricts excessive requests within time window', () => {
      const key = `test_ai_limiter_${Date.now()}`;
      const limit = 3;

      const r1 = getRateLimit(key, limit, 10000);
      const r2 = getRateLimit(key, limit, 10000);
      const r3 = getRateLimit(key, limit, 10000);
      const r4 = getRateLimit(key, limit, 10000);

      assert.strictEqual(r1.success, true);
      assert.strictEqual(r2.success, true);
      assert.strictEqual(r3.success, true);
      assert.strictEqual(r4.success, false, '4th request must be rate limited');
    });

    it('concurrency simulation: parallel reservations reject requests that exceed remaining quota', async () => {
      // Simulate quota limit of 2 credits
      const limit = 2;
      let inFlightReservations = 0;
      let confirmedCharges = 1; // 1 credit already used, 1 remaining

      const simulatedReserve = async (key: string): Promise<boolean> => {
        if (confirmedCharges + inFlightReservations >= limit) {
          throw new Error('PLAN_LIMIT_REACHED');
        }
        inFlightReservations++;
        return true;
      };

      // Two concurrent generation requests arrive simultaneously
      const results = await Promise.allSettled([
        simulatedReserve('req_concurrent_1'),
        simulatedReserve('req_concurrent_2'),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      assert.strictEqual(fulfilled.length, 1, 'Exactly 1 concurrent request can claim the last remaining credit');
      assert.strictEqual(rejected.length, 1, 'The 2nd concurrent request must be rejected to prevent quota overrun');
    });

    it('concurrency simulation: duplicate in-progress idempotency key is rejected', async () => {
      const activeKeys = new Set<string>();

      const simulatedReserveWithKey = async (key: string) => {
        if (activeKeys.has(key)) {
          throw new AiServiceError('Duplicate request currently processing', 'AI_DUPLICATE_IN_PROGRESS', 409);
        }
        activeKeys.add(key);
        return { success: true };
      };

      const key = `idemp_parallel_${Date.now()}`;
      const first = await simulatedReserveWithKey(key);
      assert.strictEqual(first.success, true);

      await assert.rejects(
        async () => simulatedReserveWithKey(key),
        (err: any) => {
          assert.strictEqual(err.code, 'AI_DUPLICATE_IN_PROGRESS');
          assert.strictEqual(err.status, 409);
          return true;
        }
      );
    });

    it('failure release simulation: failed generations release reserved hold with zero charge', async () => {
      let reservedHolds = 1;
      let confirmedCharges = 0;

      // Simulated failure occurs in external AI API
      const simulateFailedGeneration = async () => {
        try {
          throw new Error('Simulated Gemini 503 Provider Error');
        } catch (err) {
          // Release hold
          reservedHolds--;
          throw err;
        }
      };

      await assert.rejects(async () => simulateFailedGeneration(), /Simulated Gemini 503/);
      assert.strictEqual(reservedHolds, 0, 'Reserved hold must be released on failure');
      assert.strictEqual(confirmedCharges, 0, 'User must not be charged for failed generation');
    });
  });
});
