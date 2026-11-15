import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSession } from '@/lib/auth';
import { verifyCsrfOrigin } from '@/lib/csrf';
import { resolveAiProvider } from '@/lib/ai/service';
import { AiServiceError } from '@/lib/ai/types';
import {
  checkDistributedAiRateLimit,
  reserveAiCreditBeforeGeneration,
  releaseAiCreditReservation,
  finalizeAiCreditCharge,
  getAiCreditBalance,
  getGeminiQuotaStatus,
} from '@/lib/ai/credits';
import { isSuperAdminUser } from '@/lib/super-admin';
import { getEnv } from '@/lib/env';
import {
  VideoCaptionPlatform,
  VideoAnalysisInput,
  VideoUnderstandingMetadata,
  SampledFrame,
} from '@/lib/video-understanding/types';
import { validateVideoProperties, VideoUnderstandingError } from '@/lib/video-understanding/validator';
import { executeVideoCaptionGeneration } from '@/lib/video-understanding/service';

const VALID_VIDEO_PLATFORMS: VideoCaptionPlatform[] = [
  'YOUTUBE',
  'INSTAGRAM',
  'FACEBOOK',
  'TIKTOK',
  'LINKEDIN',
  'PINTEREST',
  'X',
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
    console.error('[AI Video Caption GET Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch AI Video Caption balance' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    // 1. CSRF Protection
    if (!verifyCsrfOrigin(req)) {
      return NextResponse.json({ error: 'CSRF token missing or invalid' }, { status: 403 });
    }

    // 2. Authentication check
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2b. Temporary admin check if enabled
    const adminOnlyEnforced = getEnv('AI_ADMIN_ONLY', 'true').toLowerCase() === 'true';
    if (adminOnlyEnforced) {
      const isUserAdmin = await isSuperAdminUser(session.userId, session.email);
      if (!isUserAdmin) {
        return NextResponse.json(
          {
            error: 'AI Video Caption Generator is currently restricted to administrators during initial rollout.',
            code: 'ADMIN_ACCESS_REQUIRED',
          },
          { status: 403 }
        );
      }
    }

    // 3. Parse and validate body
    const body = await req.json().catch(() => ({}));
    const {
      videoMetadata,
      frames,
      platform,
      audioTranscript,
      mode = 'FAST',
      contextPrompt,
      idempotencyKey: providedKey,
    } = body;

    if (!videoMetadata || typeof videoMetadata !== 'object') {
      return NextResponse.json(
        { error: 'Video metadata is required (filename, mimeType, size).' },
        { status: 400 }
      );
    }

    // Validate video properties
    try {
      validateVideoProperties(videoMetadata as Partial<VideoUnderstandingMetadata>);
    } catch (valErr: any) {
      return NextResponse.json({ error: valErr.message, code: valErr.code }, { status: 400 });
    }

    // Validate frames
    if (!Array.isArray(frames) || frames.length === 0) {
      return NextResponse.json(
        { error: 'At least 1 representative video frame is required for AI video understanding.' },
        { status: 400 }
      );
    }

    const normalizedPlatform = (platform?.toString().toUpperCase() || 'INSTAGRAM') as VideoCaptionPlatform;
    if (!VALID_VIDEO_PLATFORMS.includes(normalizedPlatform)) {
      return NextResponse.json(
        { error: `Invalid platform. Supported platforms: ${VALID_VIDEO_PLATFORMS.join(', ')}` },
        { status: 400 }
      );
    }

    const idempotencyKey =
      providedKey && typeof providedKey === 'string' && providedKey.trim().length > 0
        ? providedKey.trim()
        : crypto.randomUUID();

    const providerConfig = resolveAiProvider();

    // 4. Rate limiting check
    await checkDistributedAiRateLimit(session.workspaceId);

    // 5. Atomic reservation of credits
    await reserveAiCreditBeforeGeneration(
      session.workspaceId,
      session.userId,
      idempotencyKey,
      providerConfig.provider,
      providerConfig.model
    );

    const input: VideoAnalysisInput = {
      videoMetadata: videoMetadata as VideoUnderstandingMetadata,
      frames: frames.slice(0, 6) as SampledFrame[],
      platform: normalizedPlatform,
      audioTranscript: typeof audioTranscript === 'string' ? audioTranscript.slice(0, 3000) : undefined,
      mode: mode === 'DEEP' ? 'DEEP' : 'FAST',
      contextPrompt: typeof contextPrompt === 'string' ? contextPrompt.slice(0, 1000) : undefined,
      idempotencyKey,
    };

    let result;
    try {
      // 6. Execute Video Analysis
      result = await executeVideoCaptionGeneration(input);
    } catch (genErr) {
      // Release reservation on failure so user is NEVER charged for failed API calls
      await releaseAiCreditReservation(session.workspaceId, idempotencyKey);
      throw genErr;
    }

    // 7. Deduct credit strictly on success
    const chargeResult = await finalizeAiCreditCharge(
      session.workspaceId,
      session.userId,
      idempotencyKey,
      {
        platform: normalizedPlatform,
        language: 'ENGLISH',
        tone: 'VIRAL',
        provider: result.provider,
        model: result.model,
        variationsCount: 1,
      }
    );

    return NextResponse.json({
      success: true,
      result: result.content,
      provider: result.provider,
      model: result.model,
      processingTimeMs: result.processingTimeMs,
      creditsRemaining: chargeResult.remaining,
      idempotencyKey,
    });
  } catch (error: any) {
    console.error('[AI Video Caption Error]', error);
    if (error instanceof VideoUnderstandingError || error instanceof AiServiceError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json(
      { error: error?.message || 'Video analysis failed. Please try again.', code: error?.code },
      { status: error?.status || 500 }
    );
  }
}
