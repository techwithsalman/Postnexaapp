import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSession } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { uploadMediaAsset } from '@/lib/storage/r2';
import { isSuperAdminUser } from '@/lib/super-admin';
import {
  getCloudflareAiQuotaStatus,
  reserveCloudflareAiQuotaSlot,
  releaseCloudflareAiReservation,
  finalizeCloudflareAiCharge,
  recordCloudflareUpstreamExhaustion,
  generateCloudflareBackdrop,
  synthesizeHybridFabricLayout,
  CLOUDFLARE_NEURON_LIMITS,
} from '@/lib/ai/cloudflare-ai';
import { VipAspectRatio } from '@/lib/ai/studio-copilot-types';

export const dynamic = 'force-dynamic';

/**
 * GET /api/studio/free-post/generate
 * Returns current daily free tier neuron usage and quota allowance for Cloudflare Workers AI.
 * Gated strictly to verified Super Admin during initial production rollout.
 */
export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isSuperAdmin = await isSuperAdminUser(session.userId, session.email);
    if (!isSuperAdmin) {
      return NextResponse.json(
        {
          error: 'PostNexa Free AI Image Generator is currently restricted to verified Super Administrators during initial rollout.',
          code: 'FEATURE_RESTRICTED_SUPER_ADMIN_ONLY',
          isRestricted: true,
        },
        { status: 403 }
      );
    }

    const status = await getCloudflareAiQuotaStatus();
    return NextResponse.json({
      success: true,
      provider: 'Cloudflare Workers AI',
      model: CLOUDFLARE_NEURON_LIMITS.LEONARDO_PHOENIX.MODEL_ID,
      ...status,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch Cloudflare AI quota status' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/studio/free-post/generate
 * Generates an AI visual backdrop with Cloudflare Workers AI (@cf/leonardo/phoenix-1.0),
 * uploads to R2, registers in MediaAsset, and synthesizes 100% editable Fabric.js text layers.
 *
 * Strict Concurrency, Super Admin Guard & Quota Guard:
 * - Restricted server-side to verified Super Admin only.
 * - Atomically serializes quota reservation via PostgreSQL transactional advisory locks.
 * - Enforces hard daily cap of 4 images (9,480 / 10,000 Neurons).
 * - Automatic reservation release on generation failure.
 */
export async function POST(req: NextRequest) {
  let reservationId: string | null = null;

  try {
    // 1. Session authentication
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2. Strict Super Admin server-side guard
    const isSuperAdmin = await isSuperAdminUser(session.userId, session.email);
    if (!isSuperAdmin) {
      return NextResponse.json(
        {
          error: 'PostNexa Free AI Image Generator is currently restricted to verified Super Administrators during initial rollout.',
          code: 'FEATURE_RESTRICTED_SUPER_ADMIN_ONLY',
        },
        { status: 403 }
      );
    }

    // 2. Parse request payload
    const body = await req.json().catch(() => ({}));
    const {
      prompt,
      aspectRatio: rawAspect = '1:1',
      modelChoice = 'leonardo-phoenix',
    } = body;

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 3) {
      return NextResponse.json(
        { error: 'Prompt is required and must be at least 3 characters long.' },
        { status: 400 }
      );
    }

    const validAspectRatios: VipAspectRatio[] = ['1:1', '4:5', '9:16', '16:9'];
    const aspectRatio: VipAspectRatio = validAspectRatios.includes(rawAspect) ? rawAspect : '1:1';

    // 3. Atomic Quota Reservation with Concurrency Lock
    const reservationKey = `res_cf_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const reservation = await reserveCloudflareAiQuotaSlot(
      session.workspaceId,
      session.userId,
      modelChoice === 'flux-schnell' ? 'flux-schnell' : 'leonardo-phoenix',
      reservationKey
    );

    if (!reservation.success) {
      return NextResponse.json(
        {
          error: reservation.error || 'Daily Free Cloudflare AI Quota Reached.',
          code: reservation.quota?.isUpstreamExhausted
            ? 'CF_UPSTREAM_QUOTA_EXHAUSTED'
            : 'CF_AI_QUOTA_EXHAUSTED',
          isUpstreamExhausted: !!reservation.quota?.isUpstreamExhausted,
          quota: reservation.quota,
        },
        { status: 429 }
      );
    }
    reservationId = reservation.reservationId || null;

    // 4. Generate high-resolution visual backdrop
    const result = await generateCloudflareBackdrop({
      prompt: prompt.trim(),
      aspectRatio,
      modelChoice,
    });

    if (!result.success || !result.imageBuffer) {
      // If upstream Cloudflare returned HTTP 429 / 4006 quota exhaustion
      if (result.isUpstreamExhausted) {
        await recordCloudflareUpstreamExhaustion(
          session.workspaceId,
          session.userId,
          result.error
        );

        // Release the reservation since Cloudflare rejected prior to inference
        if (reservationId) {
          await releaseCloudflareAiReservation(reservationId);
          reservationId = null;
        }

        const updatedQuota = await getCloudflareAiQuotaStatus();
        return NextResponse.json(
          {
            error: "Cloudflare's free AI quota is exhausted. Please try again after the daily reset at 00:00 UTC.",
            code: 'CF_UPSTREAM_QUOTA_EXHAUSTED',
            isUpstreamExhausted: true,
            quota: updatedQuota,
          },
          { status: 429 }
        );
      }

      // Other generation failure prior to inference: release reservation
      if (reservationId) {
        await releaseCloudflareAiReservation(reservationId);
        reservationId = null;
      }
      return NextResponse.json(
        { error: result.error || 'Failed to generate visual backdrop with Cloudflare Workers AI.' },
        { status: 500 }
      );
    }

    // 5. Finalize confirmed quota record immediately upon successful inference
    // This guarantees that subsequent storage/R2 network issues never undercount consumed neurons.
    if (reservationId) {
      await finalizeCloudflareAiCharge(
        reservationId,
        result.modelUsed || modelChoice,
        result.neuronsUsed || 2370,
        result.durationMs || 0,
        aspectRatio
      );
      reservationId = null; // Cleared so catch block won't delete/refund an already consumed model execution
    }

    // 6. Upload backdrop to Cloudflare R2 / storage
    const fileName = `cf-free-post-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.png`;
    const uploadRes = await uploadMediaAsset(
      session.workspaceId,
      fileName,
      result.imageBuffer,
      'image/png'
    );

    // 7. Register in workspace MediaAsset database
    const mediaAsset = await prisma.mediaAsset.create({
      data: {
        workspaceId: session.workspaceId,
        filename: fileName,
        originalName: `Free AI Post — ${prompt.trim().slice(0, 32)}.png`,
        mimeType: 'image/png',
        size: result.imageBuffer.length,
        url: uploadRes.url,
        thumbnailUrl: uploadRes.url,
      },
    });

    // 8. Synthesize 100% exact, editable Fabric.js schema with AI backdrop + text layers
    const fabricSchema = synthesizeHybridFabricLayout(uploadRes.url, prompt.trim(), aspectRatio);

    // 9. Fetch updated quota across all workspaces
    const updatedQuota = await getCloudflareAiQuotaStatus();

    return NextResponse.json({
      success: true,
      backdropUrl: uploadRes.url,
      mediaAssetId: mediaAsset.id,
      fabricSchema,
      aspectRatio,
      modelUsed: result.modelUsed,
      durationMs: result.durationMs,
      neuronsUsed: result.neuronsUsed,
      quota: updatedQuota,
      prompt: prompt.trim(),
    });
  } catch (error: any) {
    console.error('[CF Free Post Generation Error]', error);
    // Release reservation on unexpected crash
    if (reservationId) {
      try {
        await releaseCloudflareAiReservation(reservationId);
      } catch {}
    }
    return NextResponse.json(
      {
        error: error?.message || 'Failed to execute Cloudflare AI image generation.',
        code: 'CF_IMAGE_GENERATION_FAILED',
      },
      { status: 500 }
    );
  }
}
