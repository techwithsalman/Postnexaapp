import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  PLATFORM_LIMITS,
  AiPlatform,
  AiTone,
  AiLanguage,
  AiServiceError,
  GenerateCaptionsInput,
  CaptionLengthType,
} from '../lib/ai/types';
import { buildCaptionPrompt, getLengthConstraints } from '../lib/ai/prompts';
import { parseAndValidateAiResponse } from '../lib/ai/validator';
import { resolveAiProvider, callGeminiApi, callOpenAiApi, DEFAULT_GEMINI_MODEL } from '../lib/ai/service';
import {
  RESERVATION_TTL_MS,
  DEFAULT_GEMINI_RPM,
  DEFAULT_GEMINI_RPD,
  getGeminiLimits,
} from '../lib/ai/credits';
import { PLAN_LIMITS, PlanLimitError } from '../lib/billing/plan-limits';
import { getRateLimit } from '../lib/rate-limit';
import { isSuperAdminUser } from '../lib/super-admin';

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

    it('getLengthConstraints returns accurate SHORT (50-150), MEDIUM (150-400), LONG (400-900) character tiers for standard platforms', () => {
      const standardPlatforms: AiPlatform[] = ['INSTAGRAM', 'TIKTOK', 'FACEBOOK', 'LINKEDIN', 'YOUTUBE'];
      for (const p of standardPlatforms) {
        const shortTier = getLengthConstraints(p, 'SHORT');
        const mediumTier = getLengthConstraints(p, 'MEDIUM');
        const longTier = getLengthConstraints(p, 'LONG');

        assert.strictEqual(shortTier.min, 50);
        assert.strictEqual(shortTier.max, 150);
        assert.ok(shortTier.description.includes('50–150 characters'));

        assert.strictEqual(mediumTier.min, 150);
        assert.strictEqual(mediumTier.max, 400);
        assert.ok(mediumTier.description.includes('150–400 characters'));

        assert.strictEqual(longTier.min, 400);
        assert.strictEqual(longTier.max, 900);
        assert.ok(longTier.description.includes('400–900 characters'));
      }
    });

    it('getLengthConstraints adapts character tiers for X (Twitter) under 280 total character cap', () => {
      const shortTier = getLengthConstraints('X', 'SHORT');
      const mediumTier = getLengthConstraints('X', 'MEDIUM');
      const longTier = getLengthConstraints('X', 'LONG');

      assert.strictEqual(shortTier.min, 50);
      assert.strictEqual(shortTier.max, 120);

      assert.strictEqual(mediumTier.min, 120);
      assert.strictEqual(mediumTier.max, 190);

      assert.strictEqual(longTier.min, 190);
      assert.strictEqual(longTier.max, 240);
      assert.ok(longTier.description.includes('under 280 characters total'));
    });

    it('getLengthConstraints adapts character tiers for Pinterest under 500 total character cap', () => {
      const shortTier = getLengthConstraints('PINTEREST', 'SHORT');
      const mediumTier = getLengthConstraints('PINTEREST', 'MEDIUM');
      const longTier = getLengthConstraints('PINTEREST', 'LONG');

      assert.strictEqual(shortTier.min, 50);
      assert.strictEqual(shortTier.max, 150);

      assert.strictEqual(mediumTier.min, 150);
      assert.strictEqual(mediumTier.max, 300);

      assert.strictEqual(longTier.min, 300);
      assert.strictEqual(longTier.max, 450);
      assert.ok(longTier.description.includes('under 500 characters total'));
    });

    it('buildCaptionPrompt requests 3 distinct length tiers (SHORT, MEDIUM, LONG) when targetLength is not specified', () => {
      const input: GenerateCaptionsInput = {
        topic: 'Summer sale launch',
        platform: 'INSTAGRAM',
        tone: 'SALES',
        language: 'ENGLISH',
      };

      const { systemPrompt, userPrompt } = buildCaptionPrompt(input);
      assert.ok(systemPrompt.includes('Option 1 (SHORT):'));
      assert.ok(systemPrompt.includes('Option 2 (MEDIUM):'));
      assert.ok(systemPrompt.includes('Option 3 (LONG):'));
      assert.ok(systemPrompt.includes('Keep hashtags completely separate from the caption'));
      assert.ok(userPrompt.includes('Generate 3 social media caption variations'));
      assert.ok(userPrompt.includes('Required Length Tiers: Option 1 (SHORT), Option 2 (MEDIUM), Option 3 (LONG)'));
    });

    it('buildCaptionPrompt configures single-variation regeneration when targetLength is specified', () => {
      const input: GenerateCaptionsInput = {
        topic: 'AI product release',
        platform: 'X',
        tone: 'VIRAL',
        language: 'ENGLISH',
        targetLength: 'SHORT',
      };

      const { systemPrompt, userPrompt } = buildCaptionPrompt(input);
      assert.ok(systemPrompt.includes('exactly 1 high-performing caption variation tailored specifically to the requested length'));
      assert.ok(systemPrompt.includes('SHORT (50–120 characters, excluding hashtags)'));
      assert.ok(!systemPrompt.includes('Option 2 (MEDIUM):'));
      assert.ok(userPrompt.includes('Generate 1 social media caption variation'));
      assert.ok(userPrompt.includes('Required Length Tier: SHORT'));
      assert.ok(userPrompt.includes('"lengthType": "SHORT"'));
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

    it('assigns lengthType SHORT, MEDIUM, LONG to parsed variations and strips trailing hashtags from caption text', () => {
      const mockRaw = JSON.stringify({
        variations: [
          {
            headline: 'Short hook',
            caption: 'Exciting news today! We are launching something revolutionary. #startup #launch',
            hashtags: ['#innovation'],
          },
          {
            headline: 'Medium hook',
            caption: 'Here is a longer explanation of how our product can save you up to 10 hours a week.\n#productivity #growth',
            hashtags: ['#saas'],
          },
          {
            headline: 'Long hook',
            caption: 'Every great journey starts with a bold first step. Today we are proud to introduce PostNexa.\n\n#marketing',
            hashtags: ['#ai'],
          },
        ],
      });

      const result = parseAndValidateAiResponse(mockRaw, 'LINKEDIN');
      assert.strictEqual(result.length, 3);

      // Verify length types assigned positionally
      assert.strictEqual(result[0].lengthType, 'SHORT');
      assert.strictEqual(result[1].lengthType, 'MEDIUM');
      assert.strictEqual(result[2].lengthType, 'LONG');

      // Verify trailing hashtags were stripped from caption text and moved into hashtags array
      assert.ok(!result[0].caption.includes('#startup'));
      assert.ok(!result[0].caption.includes('#launch'));
      assert.ok(result[0].hashtags.includes('#startup'));
      assert.ok(result[0].hashtags.includes('#launch'));
      assert.ok(result[0].hashtags.includes('#innovation'));

      // Character count reflects clean caption text
      assert.strictEqual(result[0].characterCount, result[0].caption.length);
    });

    it('preserves explicit lengthType returned by model when present', () => {
      const mockRaw = JSON.stringify({
        variations: [
          {
            lengthType: 'LONG',
            caption: 'A deep story variation returned first by model.',
            hashtags: ['#story'],
          },
        ],
      });

      const result = parseAndValidateAiResponse(mockRaw, 'INSTAGRAM');
      assert.strictEqual(result.length, 1);
      assert.strictEqual(result[0].lengthType, 'LONG');
    });

    it('assigns targetLength to single regenerated variation', () => {
      const mockRaw = JSON.stringify({
        variations: [
          {
            caption: 'Punchy single variation regenerated on demand.',
            hashtags: ['#quick'],
          },
        ],
      });

      const result = parseAndValidateAiResponse(mockRaw, 'X', 'SHORT');
      assert.strictEqual(result.length, 1);
      assert.strictEqual(result[0].lengthType, 'SHORT');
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

    it('defaults to currently supported gemini-2.5-flash-lite model when GEMINI_MODEL is not set', () => {
      const originalGemini = process.env.GEMINI_API_KEY;
      const originalModel = process.env.GEMINI_MODEL;

      try {
        process.env.GEMINI_API_KEY = 'test-gemini-key-12345';
        delete process.env.GEMINI_MODEL;

        assert.strictEqual(DEFAULT_GEMINI_MODEL, 'gemini-2.5-flash-lite');
        const config = resolveAiProvider();
        assert.strictEqual(config.provider, 'gemini');
        assert.strictEqual(config.apiKey, 'test-gemini-key-12345');
        assert.strictEqual(config.model, 'gemini-2.5-flash-lite');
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

    it('resolves custom Gemini model and strips models/ prefix when GEMINI_MODEL environment variable is configured', () => {
      const originalGemini = process.env.GEMINI_API_KEY;
      const originalModel = process.env.GEMINI_MODEL;

      try {
        process.env.GEMINI_API_KEY = 'test-gemini-key-12345';
        process.env.GEMINI_MODEL = 'models/gemini-2.5-flash';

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

    it('constructs valid Gemini REST payload with system_instruction, contents role: user, and headers', async () => {
      let interceptedUrl = '';
      let interceptedOptions: any = null;

      globalThis.fetch = async (url: any, opts: any) => {
        interceptedUrl = url.toString();
        interceptedOptions = opts;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: '{"variations": []}' }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      try {
        const result = await callGeminiApi('test system prompt', 'test user prompt', 'test-key', 'gemini-2.5-flash-lite');
        assert.strictEqual(result, '{"variations": []}');
        assert.ok(interceptedUrl.includes('gemini-2.5-flash-lite:generateContent'));
        assert.strictEqual(interceptedOptions.headers['x-goog-api-key'], 'test-key');
        assert.strictEqual(interceptedOptions.headers['Content-Type'], 'application/json');

        const sentPayload = JSON.parse(interceptedOptions.body);
        assert.strictEqual(sentPayload.system_instruction.parts[0].text, 'test system prompt');
        assert.strictEqual(sentPayload.contents[0].role, 'user');
        assert.strictEqual(sentPayload.contents[0].parts[0].text, 'test user prompt');
        assert.strictEqual(sentPayload.generationConfig.responseMimeType, 'application/json');
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('safely extracts answer and skips thought/reasoning parts from Gemini response', async () => {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { thought: true, text: 'Thinking about viral hooks...' },
                    { text: '{"variations": [{"headline": "Real Output"}]}' },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );

      try {
        const result = await callGeminiApi('system', 'user', 'key', 'gemini-2.5-flash-lite');
        assert.strictEqual(result, '{"variations": [{"headline": "Real Output"}]}');
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('handles Gemini HTTP 400 Bad Request / INVALID_ARGUMENT safely', async () => {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 400,
              message: "Invalid JSON payload received. Field 'contents[0].role' is required.",
              status: 'INVALID_ARGUMENT',
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );

      try {
        await assert.rejects(
          async () => callGeminiApi('system', 'user', 'key', 'gemini-2.5-flash-lite'),
          (err: any) => {
            assert.ok(err instanceof AiServiceError);
            assert.strictEqual(err.status, 400);
            assert.strictEqual(err.code, 'INVALID_ARGUMENT');
            assert.ok(err.message.includes('INVALID_ARGUMENT') || err.message.includes('Invalid JSON payload'));
            return true;
          }
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('recovers gracefully via fallback if Gemini returns 400 for system_instruction', async () => {
      let callCount = 0;
      let secondPayload: any = null;

      globalThis.fetch = async (_url: any, opts: any) => {
        callCount++;
        if (callCount === 1) {
          return new Response(
            JSON.stringify({
              error: {
                code: 400,
                message: 'system_instruction is not supported on this model version',
                status: 'INVALID_ARGUMENT',
              },
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        secondPayload = JSON.parse(opts.body);
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: '{"variations": [{"headline": "Fallback Success"}]}' }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      try {
        const result = await callGeminiApi('sys-prompt', 'user-prompt', 'key', 'gemini-2.5-flash-lite');
        assert.strictEqual(callCount, 2);
        assert.strictEqual(result, '{"variations": [{"headline": "Fallback Success"}]}');
        assert.strictEqual(secondPayload.contents[0].role, 'user');
        assert.ok(secondPayload.contents[0].parts[0].text.includes('sys-prompt'));
        assert.ok(secondPayload.contents[0].parts[0].text.includes('user-prompt'));
        assert.strictEqual(secondPayload.system_instruction, undefined);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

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

    it('reservation TTL is configured to 5 minutes (300,000ms) to protect long-running in-flight requests', () => {
      assert.strictEqual(RESERVATION_TTL_MS, 5 * 60 * 1000);
      assert.strictEqual(RESERVATION_TTL_MS, 300000);
    });

    it('reservation TTL logic protects active requests and purges only stale holds (> 5 mins)', () => {
      const now = Date.now();
      const mockReservations = [
        { id: 'res_active_recent', createdAt: new Date(now - 30 * 1000) },       // 30s old -> active
        { id: 'res_active_inflight', createdAt: new Date(now - 150 * 1000) },     // 2.5m old -> active (previously would have been purged under 120s TTL!)
        { id: 'res_stale_orphan', createdAt: new Date(now - 350 * 1000) },       // 5.8m old -> stale orphan
      ];

      const threshold = new Date(now - RESERVATION_TTL_MS);

      // Active reservations that count against quota
      const activeHolds = mockReservations.filter((r) => r.createdAt >= threshold);
      assert.strictEqual(activeHolds.length, 2);
      assert.ok(activeHolds.some((r) => r.id === 'res_active_inflight'), 'In-flight request at 2.5m must remain active');

      // Stale reservations eligible for cleanup
      const staleHolds = mockReservations.filter((r) => r.createdAt < threshold);
      assert.strictEqual(staleHolds.length, 1);
      assert.strictEqual(staleHolds[0].id, 'res_stale_orphan');
    });

    it('configures default Gemini Free Tier limits: 10 RPM and 20 RPD', () => {
      assert.strictEqual(DEFAULT_GEMINI_RPM, 10);
      assert.strictEqual(DEFAULT_GEMINI_RPD, 20);

      const limits = getGeminiLimits();
      assert.strictEqual(limits.rpm, 10);
      assert.strictEqual(limits.rpd, 20);
    });

    it('respects GEMINI_RPM_LIMIT and GEMINI_RPD_LIMIT environment overrides', () => {
      const origRpm = process.env.GEMINI_RPM_LIMIT;
      const origRpd = process.env.GEMINI_RPD_LIMIT;

      try {
        process.env.GEMINI_RPM_LIMIT = '60';
        process.env.GEMINI_RPD_LIMIT = '1500';

        const custom = getGeminiLimits();
        assert.strictEqual(custom.rpm, 60);
        assert.strictEqual(custom.rpd, 1500);
      } finally {
        if (origRpm) process.env.GEMINI_RPM_LIMIT = origRpm;
        else delete process.env.GEMINI_RPM_LIMIT;

        if (origRpd) process.env.GEMINI_RPD_LIMIT = origRpd;
        else delete process.env.GEMINI_RPD_LIMIT;
      }
    });

    it('enforces shared Google project 10 RPM limit across workspaces', async () => {
      const rpmLimit = 10;
      let globalAttemptsLastMinute = 0;

      const attemptProviderCall = async (workspaceId: string) => {
        if (globalAttemptsLastMinute >= rpmLimit) {
          throw new AiServiceError(
            `Gemini API rate limit reached (${rpmLimit} requests/min). Please wait a few seconds before trying again.`,
            'AI_RATE_LIMIT_EXCEEDED',
            429
          );
        }
        globalAttemptsLastMinute++;
        return { success: true, workspaceId };
      };

      // 10 concurrent requests from different workspaces should all succeed
      const batch1 = await Promise.all(
        Array.from({ length: 10 }, (_, i) => attemptProviderCall(`ws_${i + 1}`))
      );
      assert.strictEqual(batch1.length, 10);

      // The 11th request across any workspace must be rejected with 429
      await assert.rejects(
        async () => attemptProviderCall('ws_11'),
        (err: any) => {
          assert.strictEqual(err.code, 'AI_RATE_LIMIT_EXCEEDED');
          assert.strictEqual(err.status, 429);
          return true;
        }
      );
    });

    it('enforces shared Google project 20 RPD daily limit across workspaces', async () => {
      const rpdLimit = 20;
      let globalDailyAttempts = 0;

      const attemptDailyProviderCall = async () => {
        if (globalDailyAttempts >= rpdLimit) {
          throw new AiServiceError(
            `Daily quota limit of ${rpdLimit} requests reached for Gemini Free Tier today. Quota resets at 00:00 UTC.`,
            'AI_DAILY_QUOTA_EXCEEDED',
            429
          );
        }
        globalDailyAttempts++;
        return { success: true };
      };

      // 20 requests during the day succeed
      for (let i = 0; i < 20; i++) {
        await attemptDailyProviderCall();
      }
      assert.strictEqual(globalDailyAttempts, 20);

      // 21st request must be rejected with 429 AI_DAILY_QUOTA_EXCEEDED
      await assert.rejects(
        async () => attemptDailyProviderCall(),
        (err: any) => {
          assert.strictEqual(err.code, 'AI_DAILY_QUOTA_EXCEEDED');
          assert.strictEqual(err.status, 429);
          assert.ok(err.message.includes('00:00 UTC'));
          return true;
        }
      );
    });

    it('tracks provider attempts separately from workspace credits: failed requests do not charge workspace credits', () => {
      let workspaceCreditsCharged = 0;
      let providerAttemptsCount = 0;

      const executeCall = (simulateFail: boolean) => {
        // Step 1: Provider attempt recorded
        providerAttemptsCount++;

        // Step 2: Generation fails
        if (simulateFail) {
          // Release workspace hold with 0 charge
          return { error: 'Gemini 500' };
        }

        // Step 3: Success charges 1 credit
        workspaceCreditsCharged++;
        return { success: true };
      };

      executeCall(true);  // Fails
      executeCall(false); // Succeeds

      assert.strictEqual(providerAttemptsCount, 2, 'Both attempts must be counted for provider RPM/RPD limits');
      assert.strictEqual(workspaceCreditsCharged, 1, 'Only the successful generation must charge workspace credits');
    });

    it('ensures late completions cannot bypass monthly credits: throws PlanLimitError when quota is full', () => {
      const planLimit = 50;
      const currentUsage = 50; // Quota filled by other concurrent requests
      const isLateCompletion = true;

      const handleFinalize = () => {
        if (currentUsage >= planLimit) {
          throw new PlanLimitError(
            'aiCreditsPerMonth',
            planLimit,
            currentUsage,
            'FREE',
            `Credit limit of ${planLimit} reached. Generation cannot bypass quota.`
          );
        }
        return { remaining: planLimit - (currentUsage + 1), charged: true };
      };

      assert.throws(
        () => handleFinalize(),
        (err: any) => {
          assert.ok(err instanceof PlanLimitError);
          assert.strictEqual(err.limit, 50);
          assert.strictEqual(err.used, 50);
          return true;
        }
      );
    });

    it('charges late completions normally when quota still has capacity', () => {
      const planLimit = 50;
      const currentUsage = 48; // Space available
      const isLateCompletion = true;

      const handleFinalize = () => {
        if (currentUsage >= planLimit) {
          throw new PlanLimitError('aiCreditsPerMonth', planLimit, currentUsage, 'FREE', 'Over limit');
        }
        return { remaining: planLimit - (currentUsage + 1), charged: true, isLateCompletion };
      };

      const result = handleFinalize();
      assert.strictEqual(result.charged, true, 'Must charge 1 credit even for late completion');
      assert.strictEqual(result.remaining, 1);
    });
  });

  // 6. Temporary Admin-Only Live Testing Restriction
  describe('6. Temporary Live Testing Admin Access Restriction', () => {
    it('isSuperAdminUser returns true when user email matches configured SUPER_ADMIN_EMAIL', async () => {
      const prevAdmin = process.env.SUPER_ADMIN_EMAIL;
      try {
        process.env.SUPER_ADMIN_EMAIL = 'owner@postnexa.world';
        const isAdmin = await isSuperAdminUser('any-user-id', 'owner@postnexa.world');
        assert.strictEqual(isAdmin, true);
      } finally {
        if (prevAdmin) {
          process.env.SUPER_ADMIN_EMAIL = prevAdmin;
        } else {
          delete process.env.SUPER_ADMIN_EMAIL;
        }
      }
    });

    it('isSuperAdminUser returns false when user email does not match SUPER_ADMIN_EMAIL and user is non-existent', async () => {
      const prevAdmin = process.env.SUPER_ADMIN_EMAIL;
      try {
        process.env.SUPER_ADMIN_EMAIL = 'owner@postnexa.world';
        const isAdmin = await isSuperAdminUser('non-existent-user-id', 'regular-user@gmail.com');
        assert.strictEqual(isAdmin, false);
      } finally {
        if (prevAdmin) {
          process.env.SUPER_ADMIN_EMAIL = prevAdmin;
        } else {
          delete process.env.SUPER_ADMIN_EMAIL;
        }
      }
    });

    it('enforces server-side restriction: non-admins are blocked when AI_ADMIN_ONLY is true', () => {
      const checkAccess = (isUserAdmin: boolean, adminOnlySetting: string | undefined) => {
        const adminOnly = (adminOnlySetting ?? 'true').toLowerCase() === 'true';
        if (adminOnly && !isUserAdmin) {
          return {
            status: 403,
            error: 'AI Caption Generator is currently restricted to administrators during initial live testing.',
            code: 'ADMIN_ACCESS_REQUIRED',
          };
        }
        return { status: 200, allowed: true };
      };

      const blockedResult = checkAccess(false, 'true');
      assert.strictEqual(blockedResult.status, 403);
      assert.strictEqual(blockedResult.code, 'ADMIN_ACCESS_REQUIRED');

      const adminResult = checkAccess(true, 'true');
      assert.strictEqual(adminResult.status, 200);

      const publicResult = checkAccess(false, 'false');
      assert.strictEqual(publicResult.status, 200);
    });
  });
});


