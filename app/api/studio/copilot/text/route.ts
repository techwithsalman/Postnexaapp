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
import { buildTextTransformPrompt } from '@/lib/ai/studio-copilot-prompts';
import { parseAndValidateTextTransform } from '@/lib/ai/studio-copilot-validator';
import { TextTransformInput, TextTransformType } from '@/lib/ai/studio-copilot-types';

export const dynamic = 'force-dynamic';

const VALID_ACTIONS: TextTransformType[] = [
  'REWRITE',
  'SHORTEN',
  'EXPAND',
  'PROFESSIONAL',
  'CATCHY',
  'CTA',
  'TRANSLATE',
];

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
            error: 'AI Smart Text Copilot is currently restricted to administrators during initial live testing.',
            code: 'ADMIN_ACCESS_REQUIRED',
          },
          { status: 403 }
        );
      }
    }

    // 2. Parse payload
    const body = await req.json().catch(() => ({}));
    const { text, action, targetLanguage, platform, idempotencyKey: providedKey } = body;

    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      return NextResponse.json(
        { error: 'Text is required.' },
        { status: 400 }
      );
    }

    if (text.length > 2000) {
      return NextResponse.json(
        { error: 'Text cannot exceed 2000 characters.' },
        { status: 400 }
      );
    }

    const normalizedAction = (action?.toString().toUpperCase() || 'REWRITE') as TextTransformType;
    if (!VALID_ACTIONS.includes(normalizedAction)) {
      return NextResponse.json(
        { error: `Invalid action. Supported: ${VALID_ACTIONS.join(', ')}` },
        { status: 400 }
      );
    }

    idempotencyKey =
      providedKey && typeof providedKey === 'string' && providedKey.trim().length > 0
        ? providedKey.trim()
        : crypto.randomUUID();

    // 3. Resolve AI Provider
    const providerConfig = resolveAiProvider();

    // 4. Rate limiting check
    await checkDistributedAiRateLimit(session.workspaceId);

    // 5. Reserve credit
    const reservation = await reserveAiCreditBeforeGeneration(
      session.workspaceId,
      session.userId,
      idempotencyKey,
      providerConfig.provider,
      providerConfig.model
    );
    reservationId = reservation.reservationId;

    // 6. Build prompt & execute Gemini
    const transformInput: TextTransformInput = {
      text: text.trim(),
      action: normalizedAction,
      targetLanguage,
      platform,
    };

    const { systemPrompt, userPrompt } = buildTextTransformPrompt(transformInput);

    let rawOutput = '';
    if (providerConfig.provider === 'gemini') {
      rawOutput = await callGeminiApi(systemPrompt, userPrompt, providerConfig.apiKey, providerConfig.model);
    } else {
      rawOutput = await callOpenAiApi(systemPrompt, userPrompt, providerConfig.apiKey, providerConfig.model);
    }

    // 7. Parse and clean transformed text
    const transformedText = parseAndValidateTextTransform(rawOutput, text.trim());

    // 8. Finalize credit charge
    await finalizeAiCreditCharge(
      session.workspaceId,
      session.userId,
      idempotencyKey,
      {
        platform: platform || 'INSTAGRAM',
        language: targetLanguage || 'ENGLISH',
        tone: normalizedAction,
        provider: providerConfig.provider,
        model: providerConfig.model,
        variationsCount: 1,
      }
    );

    const balance = await getAiCreditBalance(session.workspaceId);

    return NextResponse.json({
      success: true,
      transformedText,
      action: normalizedAction,
      creditsRemaining: balance.remaining,
    });
  } catch (error: any) {
    console.error('[AI Copilot Text Transform Error]', error);

    if (workspaceId && idempotencyKey) {
      try {
        await releaseAiCreditReservation(workspaceId, idempotencyKey);
      } catch (refundErr) {
        console.error('[AI Copilot Refund Error]', refundErr);
      }
    }

    return NextResponse.json(
      {
        error: error?.message || 'Failed to transform text.',
        code: error?.code || 'TEXT_TRANSFORM_FAILED',
      },
      { status: error?.status || 500 }
    );
  }
}
