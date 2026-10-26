import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSession } from '@/lib/auth';
import { getEnv } from '@/lib/env';
import {
  checkDistributedAiRateLimit,
  reserveAiCreditBeforeGeneration,
  releaseAiCreditReservation,
  finalizeAiCreditCharge,
} from '@/lib/ai/credits';
import {
  generateGeminiRasterImage,
  getImageProviderStatus,
  GEMINI_IMAGE_MODELS,
} from '@/lib/ai/image-generator';
import { VipAspectRatio, VipQualityTier } from '@/lib/ai/studio-copilot-types';
import { uploadMediaAsset } from '@/lib/storage/r2';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * GET /api/studio/vip-post/generate
 * Returns provider configuration, supported aspect ratios, model pricing, and enabled status.
 */
export async function GET() {
  try {
    const status = getImageProviderStatus();
    return NextResponse.json(status);
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch image provider status' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/studio/vip-post/generate
 * Generates a complete marketing poster as a raster graphic via Google's Gemini Image API,
 * uploads to Cloudflare R2, registers a MediaAsset, and manages AI credits.
 */
export async function POST(req: NextRequest) {
  let reservationId: string | null = null;
  let workspaceId: string | null = null;
  let idempotencyKey: string | null = null;

  try {
    // 1. Authenticate user session
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    workspaceId = session.workspaceId;

    // 2. Parse and validate request payload
    const body = await req.json().catch(() => ({}));
    const {
      prompt,
      aspectRatio: rawAspect = '1:1',
      qualityTier: rawTier = 'flash',
      logoBase64,
      logoMimeType = 'image/png',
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

    const validAspectRatios: VipAspectRatio[] = ['1:1', '4:5', '9:16', '16:9'];
    const aspectRatio: VipAspectRatio = validAspectRatios.includes(rawAspect) ? rawAspect : '1:1';

    const qualityTier: VipQualityTier = rawTier === 'pro' ? 'pro' : 'flash';
    const model = qualityTier === 'pro' ? GEMINI_IMAGE_MODELS.PRO : GEMINI_IMAGE_MODELS.FLASH;
    const requiredCredits = qualityTier === 'pro' ? 6 : 3;

    // 3. Strict Safety & Cost Gate Check
    const isEnabled = getEnv('ENABLE_AI_IMAGE_GENERATION', 'false').toLowerCase() === 'true';
    if (!isEnabled) {
      return NextResponse.json(
        {
          error:
            'VIP AI Image Generation is currently gated. Set ENABLE_AI_IMAGE_GENERATION=true to activate once approved.',
          gated: true,
          model,
          estimatedCostPerImage: qualityTier === 'pro' ? '$0.134' : '$0.067',
        },
        { status: 403 }
      );
    }

    // 4. Rate limiting check
    await checkDistributedAiRateLimit(session.workspaceId);

    // 5. Reserve AI credits
    idempotencyKey = crypto.randomUUID();
    const reservation = await reserveAiCreditBeforeGeneration(
      session.workspaceId,
      session.userId,
      idempotencyKey,
      'gemini',
      model
    );
    reservationId = reservation.reservationId;

    // 6. Execute Gemini Raster Image Generation
    const result = await generateGeminiRasterImage({
      prompt: prompt.trim(),
      aspectRatio,
      qualityTier,
      logoBase64,
      logoMimeType,
    });

    if (!result.success || !result.imageUrl) {
      // Automatic 100% credit refund on failure
      if (idempotencyKey && workspaceId) {
        await releaseAiCreditReservation(workspaceId, idempotencyKey);
      }
      return NextResponse.json(
        { error: result.error || 'Failed to generate VIP image asset.' },
        { status: 500 }
      );
    }

    // 7. Decode binary image and upload to Cloudflare R2 storage
    const base64Data = result.imageUrl.replace(/^data:image\/[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    const fileName = `postnexa-vip-post-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.png`;

    const uploadRes = await uploadMediaAsset(
      session.workspaceId,
      fileName,
      buffer,
      'image/png'
    );

    // 8. Register in workspace MediaAsset database
    const mediaAsset = await prisma.mediaAsset.create({
      data: {
        workspaceId: session.workspaceId,
        filename: fileName,
        originalName: `VIP Post — ${prompt.trim().slice(0, 32)}.png`,
        mimeType: 'image/png',
        size: buffer.length,
        url: uploadRes.url,
        thumbnailUrl: uploadRes.url,
      },
    });

    // 9. Finalize AI credit charge
    await finalizeAiCreditCharge(
      session.workspaceId,
      session.userId,
      idempotencyKey,
      {
        platform: 'INSTAGRAM',
        language: 'ENGLISH',
        tone: qualityTier,
        provider: 'gemini',
        model,
        variationsCount: 1,
      }
    );

    return NextResponse.json({
      success: true,
      mediaAssetId: mediaAsset.id,
      url: uploadRes.url,
      dataUrl: result.imageUrl,
      aspectRatio,
      modelUsed: result.modelUsed,
      prompt: prompt.trim(),
    });
  } catch (error: any) {
    // Ensure credit refund on any unexpected unhandled crash
    if (workspaceId && idempotencyKey) {
      try {
        await releaseAiCreditReservation(workspaceId, idempotencyKey);
      } catch (refundErr) {
        console.error('[Credit Refund Failed]', refundErr);
      }
    }

    return NextResponse.json(
      {
        error: error?.message || 'Failed to execute VIP AI image generation.',
        code: error?.code || 'VIP_IMAGE_GENERATION_FAILED',
      },
      { status: error?.status && error.status >= 400 && error.status < 600 ? error.status : 500 }
    );
  }
}
