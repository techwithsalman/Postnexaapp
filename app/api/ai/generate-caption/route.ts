import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSession } from '@/lib/auth';
import { verifyCsrfOrigin } from '@/lib/csrf';
import { PlanLimitError, createPlanLimitResponse } from '@/lib/billing/plan-limits';
import {
  AiPlatform,
  AiTone,
  AiLanguage,
  AiServiceError,
  GenerateCaptionsInput,
  CaptionLengthType,
} from '@/lib/ai/types';
import {
  executeAiCaptionGeneration,
  resolveAiProvider,
} from '@/lib/ai/service';
import {
  checkDistributedAiRateLimit,
  assertAiCreditsAvailable,
  reserveAiCreditBeforeGeneration,
  releaseAiCreditReservation,
  finalizeAiCreditCharge,
  getAiCreditBalance,
  getGeminiQuotaStatus,
} from '@/lib/ai/credits';
import { isSuperAdminUser } from '@/lib/super-admin';
import { getEnv } from '@/lib/env';

const VALID_PLATFORMS: AiPlatform[] = [
  'TIKTOK',
  'INSTAGRAM',
  'FACEBOOK',
  'YOUTUBE',
  'LINKEDIN',
  'X',
  'PINTEREST',
];

const VALID_TONES: AiTone[] = [
  'PROFESSIONAL',
  'CASUAL',
  'FRIENDLY',
  'EDUCATIONAL',
  'VIRAL',
  'FUNNY',
  'SALES',
];

const VALID_LANGUAGES: AiLanguage[] = [
  'ENGLISH',
  'URDU',
  'SPANISH',
  'ARABIC',
  'FRENCH',
  'GERMAN',
];

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const balance = await getAiCreditBalance(session.workspaceId);

    let providerConfigured = false;
    let providerName = 'none';
    let modelName = '';
    try {
      const config = resolveAiProvider();
      providerConfigured = true;
      providerName = config.provider;
      modelName = config.model;
    } catch {
      providerConfigured = false;
    }

    const quotaStatus = await getGeminiQuotaStatus();
    const adminOnlyEnforced = getEnv('AI_ADMIN_ONLY', 'true').toLowerCase() === 'true';
    const isUserAdmin = await isSuperAdminUser(session.userId, session.email);

    return NextResponse.json({
      creditsRemaining: balance.remaining,
      creditLimit: balance.limit,
      creditsUsed: balance.used,
      planCode: balance.planCode,
      providerConfigured,
      provider: providerName,
      model: modelName,
      dailyLimit: quotaStatus.dailyLimit,
      dailyUsed: quotaStatus.dailyUsed,
      dailyRemaining: quotaStatus.dailyRemaining,
      rpmLimit: quotaStatus.rpmLimit,
      resetsAt: quotaStatus.resetsAt,
      adminOnly: adminOnlyEnforced,
      isAdmin: isUserAdmin,
    });
  } catch (error: any) {
    console.error('[AI GET Balance Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch AI credit balance' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    // 1. CSRF Protection
    if (!verifyCsrfOrigin(req)) {
      return NextResponse.json(
        { error: 'CSRF token missing or invalid' },
        { status: 403 }
      );
    }

    // 2. Authentication check
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2b. Temporary admin-only access restriction for initial live testing
    const adminOnlyEnforced = getEnv('AI_ADMIN_ONLY', 'true').toLowerCase() === 'true';
    if (adminOnlyEnforced) {
      const isUserAdmin = await isSuperAdminUser(session.userId, session.email);
      if (!isUserAdmin) {
        return NextResponse.json(
          {
            error: 'AI Caption Generator is currently restricted to administrators during initial live testing.',
            code: 'ADMIN_ACCESS_REQUIRED',
          },
          { status: 403 }
        );
      }
    }

    // 3. Parse and validate payload
    const body = await req.json().catch(() => ({}));
    const {
      topic,
      description,
      platform,
      tone,
      language,
      includeEmojis,
      includeCallToAction,
      hashtagCount,
      idempotencyKey: providedKey,
      targetLength,
    } = body;

    const validLengths = ['SHORT', 'MEDIUM', 'LONG'];
    const normalizedTargetLength: CaptionLengthType | undefined =
      typeof targetLength === 'string' && validLengths.includes(targetLength.toUpperCase())
        ? (targetLength.toUpperCase() as CaptionLengthType)
        : undefined;

    if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
      return NextResponse.json(
        { error: 'Topic is required and must be at least 2 characters long.' },
        { status: 400 }
      );
    }

    if (topic.length > 500) {
      return NextResponse.json(
        { error: 'Topic cannot exceed 500 characters.' },
        { status: 400 }
      );
    }

    if (description && typeof description === 'string' && description.length > 2000) {
      return NextResponse.json(
        { error: 'Description cannot exceed 2000 characters.' },
        { status: 400 }
      );
    }

    const normalizedPlatform = (platform?.toString().toUpperCase() || 'INSTAGRAM') as AiPlatform;
    if (!VALID_PLATFORMS.includes(normalizedPlatform)) {
      return NextResponse.json(
        { error: `Invalid platform. Supported platforms: ${VALID_PLATFORMS.join(', ')}` },
        { status: 400 }
      );
    }

    const normalizedTone = (tone?.toString().toUpperCase() || 'FRIENDLY') as AiTone;
    if (!VALID_TONES.includes(normalizedTone)) {
      return NextResponse.json(
        { error: `Invalid tone. Supported tones: ${VALID_TONES.join(', ')}` },
        { status: 400 }
      );
    }

    const normalizedLang = (language?.toString().toUpperCase() || 'ENGLISH') as AiLanguage;
    if (!VALID_LANGUAGES.includes(normalizedLang)) {
      return NextResponse.json(
        { error: `Invalid language. Supported languages: ${VALID_LANGUAGES.join(', ')}` },
        { status: 400 }
      );
    }

    const idempotencyKey =
      providedKey && typeof providedKey === 'string' && providedKey.trim().length > 0
        ? providedKey.trim()
        : crypto.randomUUID();

    const providerConfig = resolveAiProvider();

    // 4. Cloudflare-compatible in-memory rate limiter filter
    await checkDistributedAiRateLimit(session.workspaceId);

    // 5. Pre-check & Atomic Reservation before invoking external AI API
    // Enforces provider 10 RPM & 20 RPD across all workspaces and prevents workspace quota overruns
    const reservation = await reserveAiCreditBeforeGeneration(
      session.workspaceId,
      session.userId,
      idempotencyKey,
      providerConfig.provider,
      providerConfig.model
    );

    const input: GenerateCaptionsInput = {
      topic: topic.trim(),
      description: description ? description.trim() : undefined,
      platform: normalizedPlatform,
      tone: normalizedTone,
      language: normalizedLang,
      includeEmojis: includeEmojis !== false,
      includeCallToAction: includeCallToAction !== false,
      hashtagCount: typeof hashtagCount === 'number' ? Math.min(Math.max(hashtagCount, 1), 30) : undefined,
      idempotencyKey,
      targetLength: normalizedTargetLength,
    };

    let aiResult;
    try {
      // 6. Execute external AI generation (Gemini / OpenAI)
      aiResult = await executeAiCaptionGeneration(input);
    } catch (genErr) {
      // Release reservation on failure so user is NEVER charged for failed API calls
      await releaseAiCreditReservation(session.workspaceId, idempotencyKey);
      throw genErr;
    }

    // 7. Concurrency-safe final credit deduction executed STRICTLY AFTER success
    const chargeResult = await finalizeAiCreditCharge(
      session.workspaceId,
      session.userId,
      idempotencyKey,
      {
        platform: normalizedPlatform,
        language: normalizedLang,
        tone: normalizedTone,
        provider: aiResult.provider,
        model: aiResult.model,
        variationsCount: aiResult.variations.length,
      }
    );

    const quotaStatus = await getGeminiQuotaStatus();

    return NextResponse.json({
      success: true,
      variations: aiResult.variations,
      provider: aiResult.provider,
      model: aiResult.model,
      creditsRemaining: chargeResult.remaining,
      creditsCharged: chargeResult.charged ? 1 : 0,
      dailyRemaining: quotaStatus.dailyRemaining,
      dailyLimit: quotaStatus.dailyLimit,
      idempotencyKey,
    });
  } catch (error: any) {
    if (error instanceof PlanLimitError) {
      return createPlanLimitResponse(error);
    }

    if (error instanceof AiServiceError) {
      console.warn(`[AI Service Error: ${error.code}] ${error.message}`);
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
        },
        { status: error.status }
      );
    }

    console.error('[AI Caption Generation Route Error]', error);
    return NextResponse.json(
      {
        error: error?.message || 'An unexpected error occurred while generating captions.',
        code: 'INTERNAL_ERROR',
      },
      { status: 500 }
    );
  }
}
