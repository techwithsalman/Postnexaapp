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
import { buildDesignGenerationPrompt, hasMediaAssetIntent } from '@/lib/ai/studio-copilot-prompts';
import { parseAndValidateDesignConcepts } from '@/lib/ai/studio-copilot-validator';
import { PromptToDesignInput } from '@/lib/ai/studio-copilot-types';
import prisma from '@/lib/prisma';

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

    // 6. Check if prompt explicitly requests user/product assets or screenshots
    const userRequestsMedia = hasMediaAssetIntent(prompt);

    let workspaceMediaAssets: any[] = [];
    if (userRequestsMedia) {
      try {
        const potentialAssets = await prisma.mediaAsset.findMany({
          where: { workspaceId: session.workspaceId },
          take: 6,
          orderBy: { createdAt: 'desc' },
          select: { id: true, url: true, originalName: true, thumbnailUrl: true },
        });

        // Filter by relevance keywords
        const promptLower = prompt.toLowerCase();
        workspaceMediaAssets = potentialAssets.filter((asset) => {
          const name = (asset.originalName || '').toLowerCase();
          if (promptLower.includes('logo') && (name.includes('logo') || name.includes('icon') || name.includes('brand'))) return true;
          if (promptLower.includes('screenshot') && (name.includes('screenshot') || name.includes('dashboard') || name.includes('screen') || name.includes('app'))) return true;
          // Exclude clearly irrelevant images (e.g. conference photos, audience) unless explicitly requested
          if (name.includes('audience') || name.includes('conference') || name.includes('crowd')) {
            return promptLower.includes('conference') || promptLower.includes('audience') || promptLower.includes('event');
          }
          return true;
        }).slice(0, 2);
      } catch {
        // Non-blocking fallback
      }
    }

    const copilotInput: PromptToDesignInput = {
      prompt: prompt.trim(),
      platform,
      style,
      useBrandKit,
      brandKit,
      targetWidth,
      targetHeight,
      workspaceMedia: workspaceMediaAssets,
    };

    const { systemPrompt, userPrompt } = buildDesignGenerationPrompt(copilotInput);

    // Gemini free-tier can take 20-28s for multi-concept JSON on flash-lite.
    // We enforce a 25-second AbortController timeout to surface a clear error
    // before Cloudflare's 30-second gateway timeout fires an opaque HTTP 524.
    const GEMINI_TIMEOUT_MS = 25_000;
    const RETRY_DELAY_MS = 2_000;

    async function callWithTimeout(attempt: number): Promise<string> {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
      try {
        if (providerConfig.provider === 'gemini') {
          return await callGeminiApi(systemPrompt, userPrompt, providerConfig.apiKey, providerConfig.model, {
            signal: controller.signal,
            // Increase token budget: 3 concepts × ~5-7 objects × ~150 tokens each ≈ 3200 tokens needed
            maxOutputTokens: 4096,
          });
        } else {
          return await callOpenAiApi(systemPrompt, userPrompt, providerConfig.apiKey, providerConfig.model);
        }
      } finally {
        clearTimeout(timeoutId);
      }
    }

    let rawOutput = '';
    try {
      rawOutput = await callWithTimeout(1);
    } catch (firstErr: any) {
      const isRetryable =
        firstErr?.code === 'GEMINI_TIMEOUT' ||
        firstErr?.status === 504 ||
        firstErr?.status === 503 ||
        firstErr?.status === 502;

      if (isRetryable) {
        // One retry after short delay — reuse same idempotencyKey (no double-charge)
        console.warn('[AI Copilot] First attempt timed out or 5xx, retrying once after delay…', firstErr?.code);
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        // Will throw through to the outer catch if it fails again, releasing credit
        rawOutput = await callWithTimeout(2);
      } else {
        throw firstErr;
      }
    }

    // 7. Parse and validate 3 distinct concepts
    const concepts = parseAndValidateDesignConcepts(rawOutput, targetWidth, targetHeight, prompt);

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
