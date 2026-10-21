import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSession } from '@/lib/auth';
import { getEnv } from '@/lib/env';
import { isSuperAdminUser } from '@/lib/super-admin';
import { resolveAiProvider, callGeminiApi, callOpenAiApi } from '@/lib/ai/service';
import {
  checkDistributedAiRateLimit,
  reserveAiCreditBeforeGeneration,
  releaseAiCreditReservation,
  finalizeAiCreditCharge,
  getAiCreditBalance,
} from '@/lib/ai/credits';
import { buildDesignGenerationPrompt } from '@/lib/ai/studio-copilot-prompts';
import { parseAndValidateDesignConcepts } from '@/lib/ai/studio-copilot-validator';
import { PromptToDesignInput } from '@/lib/ai/studio-copilot-types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  let reservationId: string | null = null;
  let workspaceId: string | null = null;
  let idempotencyKey: string | null = null;

  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    workspaceId = session.workspaceId;

    // 1. Enforce AI_ADMIN_ONLY guard if active
    const adminOnly = getEnv('AI_ADMIN_ONLY', 'true').toLowerCase() === 'true';
    if (adminOnly) {
      const isAdmin = await isSuperAdminUser(session.userId, session.email);
      if (!isAdmin) {
        return NextResponse.json(
          {
            error: 'AI Visual Copilot is currently restricted to administrators during initial live testing.',
            code: 'ADMIN_ACCESS_REQUIRED',
          },
          { status: 403 }
        );
      }
    }

    // 2. Parse request payload
    const body = await req.json().catch(() => ({}));
    const {
      prompt,
      platform = 'INSTAGRAM_POST',
      style = 'BOLD',
      useBrandKit = false,
      brandKit = null,
      targetWidth = 1080,
      targetHeight = 1080,
      idempotencyKey: providedKey,
    } = body;

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 3) {
      return NextResponse.json(
        { error: 'Prompt is required and must be at least 3 characters long.' },
        { status: 400 }
      );
    }

    if (prompt.length > 1000) {
      return NextResponse.json(
        { error: 'Prompt cannot exceed 1000 characters.' },
        { status: 400 }
      );
    }

    idempotencyKey =
      providedKey && typeof providedKey === 'string' && providedKey.trim().length > 0
        ? providedKey.trim()
        : crypto.randomUUID();

    // 3. Resolve AI Provider (Gemini / OpenAI)
    const providerConfig = resolveAiProvider();

    // 4. Rate limiting check
    await checkDistributedAiRateLimit(session.workspaceId);

    // 5. Reserve credit for design generation
    const reservation = await reserveAiCreditBeforeGeneration(
      session.workspaceId,
      session.userId,
      idempotencyKey,
      providerConfig.provider,
      providerConfig.model
    );
    reservationId = reservation.reservationId;

    // 6. Build prompts & execute Gemini API call
    const copilotInput: PromptToDesignInput = {
      prompt: prompt.trim(),
      platform,
      style,
      useBrandKit,
      brandKit,
      targetWidth,
      targetHeight,
    };

    const { systemPrompt, userPrompt } = buildDesignGenerationPrompt(copilotInput);

    let rawOutput = '';
    if (providerConfig.provider === 'gemini') {
      rawOutput = await callGeminiApi(systemPrompt, userPrompt, providerConfig.apiKey, providerConfig.model);
    } else {
      rawOutput = await callOpenAiApi(systemPrompt, userPrompt, providerConfig.apiKey, providerConfig.model);
    }

    // 7. Parse and validate 3 distinct concepts
    const concepts = parseAndValidateDesignConcepts(rawOutput, targetWidth, targetHeight);

    // 8. Finalize credit charge
    await finalizeAiCreditCharge(
      session.workspaceId,
      session.userId,
      idempotencyKey,
      {
        platform,
        language: 'ENGLISH',
        tone: style,
        provider: providerConfig.provider,
        model: providerConfig.model,
        variationsCount: concepts.length,
      }
    );

    const balance = await getAiCreditBalance(session.workspaceId);

    return NextResponse.json({
      success: true,
      concepts,
      provider: providerConfig.provider,
      model: providerConfig.model,
      creditsRemaining: balance.remaining,
    });
  } catch (error: any) {
    console.error('[AI Copilot Generate Error]', error);

    // Release held credit reservation with zero charge
    if (workspaceId && idempotencyKey) {
      try {
        await releaseAiCreditReservation(workspaceId, idempotencyKey);
      } catch (refundErr) {
        console.error('[AI Copilot Refund Error]', refundErr);
      }
    }

    return NextResponse.json(
      {
        error: error?.message || 'Failed to generate visual design concepts.',
        code: error?.code || 'COPILOT_GENERATION_FAILED',
      },
      { status: error?.status || 500 }
    );
  }
}
