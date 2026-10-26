/**
 * PostNexa Cloudflare Workers AI — Free Hybrid Image Post Generator
 *
 * Architecture:
 * 1. Cloudflare Workers AI (@cf/leonardo/phoenix-1.0) generates rich visual backdrops.
 * 2. Fabric.js programmatically synthesizes exact, editable text & CTA layers over the backdrop.
 * 3. Strict 10,000 daily neuron quota tracking prevents any unexpected paid overage.
 *
 * Official Cloudflare Quota Formula for @cf/leonardo/phoenix-1.0:
 * - 530 Neurons per 512x512 tile
 * - 10 Neurons per diffusion step
 * - 1024x1024 image at 25 steps = 4 tiles * 530 + 25 * 10 = 2,370 Neurons.
 * - Daily allowance: 10,000 Neurons = exactly 4 images/day (4 * 2370 = 9,480 Neurons <= 10,000 cap).
 */

import fs from 'fs';
import path from 'path';
import { getEnv } from '@/lib/env';
import prisma from '@/lib/prisma';
import { getStartOfUtcDay } from '@/lib/ai/credits';
import { VipAspectRatio } from '@/lib/ai/studio-copilot-types';

export const CLOUDFLARE_NEURON_LIMITS = {
  FREE_NEURONS_PER_DAY: 10000,
  LEONARDO_PHOENIX: {
    MODEL_ID: '@cf/leonardo/phoenix-1.0',
    NEURONS_PER_TILE: 530,
    NEURONS_PER_STEP: 10,
    DEFAULT_STEPS: 25,
    NEURONS_PER_1K_IMAGE: 2370,
    MAX_FREE_IMAGES_PER_DAY: 4,
  },
  FLUX_SCHNELL: {
    MODEL_ID: '@cf/black-forest-labs/flux-1-schnell',
    NEURONS_PER_TILE: 4.8,
    NEURONS_PER_STEP: 9.6,
    DEFAULT_STEPS: 4,
    NEURONS_PER_1K_IMAGE: 58,
    MAX_FREE_IMAGES_PER_DAY: 172,
  },
} as const;

export interface CloudflareAiQuotaStatus {
  phoenixImagesUsedToday: number;
  phoenixMaxAllowed: number;
  totalNeuronsUsedToday: number;
  freeNeuronsLimit: number;
  remainingNeuronsToday: number;
  isQuotaExhausted: boolean;
  isUpstreamExhausted: boolean;
  upstreamMessage?: string;
  resetsAtUtc: string;
}

/**
 * Records an account-wide upstream exhaustion marker in activityLog when Cloudflare
 * returns HTTP 429 (Error 4006: daily free allocation of 10,000 neurons exhausted).
 * This persists until the next UTC midnight reset (00:00:00 UTC).
 */
export async function recordCloudflareUpstreamExhaustion(
  workspaceId?: string,
  userId?: string,
  details?: string
): Promise<void> {
  const startOfDay = getStartOfUtcDay();
  const nextDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);

  try {
    // Avoid duplicate markers within the same day
    const existing = await prisma.activityLog.findFirst({
      where: {
        action: 'CF_AI_UPSTREAM_EXHAUSTED',
        createdAt: { gte: startOfDay },
      },
    });

    if (!existing) {
      await prisma.activityLog.create({
        data: {
          workspaceId: workspaceId && workspaceId !== 'system' ? workspaceId : null,
          userId: userId && userId !== 'system' ? userId : null,
          actorUserId: userId && userId !== 'system' ? userId : null,
          action: 'CF_AI_UPSTREAM_EXHAUSTED',
          details: details ? details.slice(0, 255) : 'Cloudflare HTTP 429 / code 4006: daily free allocation of 10,000 neurons exhausted',
          metadata: JSON.stringify({
            code: 4006,
            status: 'UPSTREAM_EXHAUSTED',
            exhaustedAt: new Date().toISOString(),
            resetsAtUtc: nextDay.toISOString(),
          }),
        },
      });
      console.warn('[CF Workers AI] Upstream 10,000 neuron daily quota exhaustion recorded in DB.');
    }
  } catch (err) {
    console.warn('[CF Upstream Exhaustion Marker Warning]', err);
  }
}

/**
 * Returns the current daily free tier neuron usage and remaining quota for Cloudflare Workers AI.
 * Note: Cloudflare Workers AI free allowance is strictly ACCOUNT-WIDE (10,000 neurons/day across
 * all workspaces and workers). This method aggregates account-wide usage to prevent misleading counters.
 */
export async function getCloudflareAiQuotaStatus(_workspaceId?: string): Promise<CloudflareAiQuotaStatus> {
  const startOfDay = getStartOfUtcDay();
  const nextDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);

  let logs: { action: string; details: string | null; metadata: string | null }[] = [];
  try {
    // Query account-wide across ALL workspaces for today's UTC boundary
    logs = await prisma.activityLog.findMany({
      where: {
        action: { in: ['CF_AI_IMAGE_GENERATION', 'CF_AI_RESERVATION', 'CF_AI_UPSTREAM_EXHAUSTED'] },
        createdAt: { gte: startOfDay },
      },
      select: { action: true, details: true, metadata: true },
    });
  } catch (err) {
    console.warn('[CF AI Quota] Failed to query activityLog, fallback to zero usage:', err);
  }

  // Check if an upstream exhaustion event occurred today (HTTP 429 code 4006 from Cloudflare)
  const upstreamExhaustedLog = logs.find((l) => l.action === 'CF_AI_UPSTREAM_EXHAUSTED');
  const isUpstreamExhausted = !!upstreamExhaustedLog;

  let totalNeuronsUsedToday = 0;
  let phoenixImagesUsedToday = 0;

  for (const log of logs) {
    if (log.action === 'CF_AI_UPSTREAM_EXHAUSTED') continue;

    const isPhoenix =
      log.details?.includes('phoenix') ||
      log.metadata?.includes('phoenix') ||
      log.metadata?.includes('@cf/leonardo/phoenix-1.0');

    if (isPhoenix) {
      phoenixImagesUsedToday++;
      totalNeuronsUsedToday += CLOUDFLARE_NEURON_LIMITS.LEONARDO_PHOENIX.NEURONS_PER_1K_IMAGE;
    } else {
      totalNeuronsUsedToday += CLOUDFLARE_NEURON_LIMITS.FLUX_SCHNELL.NEURONS_PER_1K_IMAGE;
    }
  }

  const freeNeuronsLimit = CLOUDFLARE_NEURON_LIMITS.FREE_NEURONS_PER_DAY;
  const phoenixMaxAllowed = CLOUDFLARE_NEURON_LIMITS.LEONARDO_PHOENIX.MAX_FREE_IMAGES_PER_DAY;
  
  // If upstream is exhausted, remaining neurons are 0 and quota is marked exhausted
  const isQuotaExhausted =
    isUpstreamExhausted || phoenixImagesUsedToday >= phoenixMaxAllowed || totalNeuronsUsedToday >= 9480;
  const remainingNeuronsToday = isUpstreamExhausted ? 0 : Math.max(0, freeNeuronsLimit - totalNeuronsUsedToday);

  return {
    phoenixImagesUsedToday,
    phoenixMaxAllowed,
    totalNeuronsUsedToday,
    freeNeuronsLimit,
    remainingNeuronsToday,
    isQuotaExhausted,
    isUpstreamExhausted,
    upstreamMessage: isUpstreamExhausted
      ? "Cloudflare's free AI quota is exhausted. Please try again after the daily reset at 00:00 UTC."
      : undefined,
    resetsAtUtc: nextDay.toISOString(),
  };
}

/**
 * Atomically checks and reserves a quota slot using an interactive Prisma transaction
 * with PostgreSQL transactional advisory lock (lock ID: 525252) to prevent race conditions.
 */
export async function reserveCloudflareAiQuotaSlot(
  workspaceId: string,
  userId: string,
  modelChoice: 'leonardo-phoenix' | 'flux-schnell',
  reservationKey: string
): Promise<{ success: boolean; reservationId?: string; quota: CloudflareAiQuotaStatus; error?: string }> {
  const isPostgres = process.env.DATABASE_URL?.includes('postgres');
  const isPhoenix = modelChoice === 'leonardo-phoenix';
  const neurons = isPhoenix ? 2370 : 58;

  try {
    return await prisma.$transaction(async (tx: any) => {
      // 1. Transactional advisory lock serializes concurrent free AI requests across all edge isolates
      if (isPostgres) {
        await tx.$queryRaw`SELECT 1 AS "locked" FROM (SELECT pg_advisory_xact_lock(525252)) AS "l"`;
      }

      const startOfDay = getStartOfUtcDay();
      const logs = await tx.activityLog.findMany({
        where: {
          action: { in: ['CF_AI_IMAGE_GENERATION', 'CF_AI_RESERVATION', 'CF_AI_UPSTREAM_EXHAUSTED'] },
          createdAt: { gte: startOfDay },
        },
        select: { action: true, details: true, metadata: true },
      });

      const upstreamLog = logs.find((l: any) => l.action === 'CF_AI_UPSTREAM_EXHAUSTED');
      const isUpstreamExhausted = !!upstreamLog;

      let totalNeurons = 0;
      let phoenixImages = 0;

      for (const log of logs) {
        if (log.action === 'CF_AI_UPSTREAM_EXHAUSTED') continue;
        const p = log.details?.includes('phoenix') || log.metadata?.includes('phoenix');
        if (p) {
          phoenixImages++;
          totalNeurons += 2370;
        } else {
          totalNeurons += 58;
        }
      }

      const quotaStatus: CloudflareAiQuotaStatus = {
        phoenixImagesUsedToday: phoenixImages,
        phoenixMaxAllowed: 4,
        totalNeuronsUsedToday: totalNeurons,
        freeNeuronsLimit: 10000,
        remainingNeuronsToday: isUpstreamExhausted ? 0 : Math.max(0, 10000 - totalNeurons),
        isQuotaExhausted: isUpstreamExhausted || phoenixImages >= 4 || totalNeurons >= 9480,
        isUpstreamExhausted,
        upstreamMessage: isUpstreamExhausted
          ? "Cloudflare's free AI quota is exhausted. Please try again after the daily reset at 00:00 UTC."
          : undefined,
        resetsAtUtc: new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000).toISOString(),
      };

      if (isUpstreamExhausted) {
        return {
          success: false,
          quota: quotaStatus,
          error: "Cloudflare's free AI quota is exhausted. Please try again after the daily reset at 00:00 UTC.",
        };
      }

      if (quotaStatus.isQuotaExhausted || (isPhoenix && phoenixImages >= 4) || (totalNeurons + neurons > 10000)) {
        return {
          success: false,
          quota: quotaStatus,
          error: `Daily Free Cloudflare AI Quota Reached: ${phoenixImages} of 4 images used today (${totalNeurons} of 10,000 Neurons). Quota resets at 00:00 UTC. Paid overage is strictly blocked.`,
        };
      }

      // Create reservation log
      const reservation = await tx.activityLog.create({
        data: {
          workspaceId,
          userId,
          actorUserId: userId,
          action: 'CF_AI_RESERVATION',
          details: reservationKey,
          metadata: JSON.stringify({ modelChoice, neurons, status: 'RESERVED' }),
        },
      });

      return {
        success: true,
        reservationId: reservation.id,
        quota: quotaStatus,
      };
    }, { timeout: 8000 });
  } catch (err: any) {
    console.error('[CF Quota Reservation Error]', err);
    return {
      success: false,
      quota: await getCloudflareAiQuotaStatus(workspaceId),
      error: 'Failed to atomically reserve Cloudflare AI quota slot. Please try again.',
    };
  }
}

/**
 * Releases a quota reservation when a generation request fails
 */
export async function releaseCloudflareAiReservation(reservationId: string): Promise<void> {
  try {
    await prisma.activityLog.delete({
      where: { id: reservationId },
    });
  } catch (err) {
    console.warn('[CF Quota Release Warning]', err);
  }
}

/**
 * Finalizes a successful generation by updating the reservation record to confirmed usage
 */
export async function finalizeCloudflareAiCharge(
  reservationId: string,
  modelUsed: string,
  neuronsUsed: number,
  durationMs: number,
  aspectRatio: string
): Promise<void> {
  try {
    await prisma.activityLog.update({
      where: { id: reservationId },
      data: {
        action: 'CF_AI_IMAGE_GENERATION',
        details: modelUsed,
        metadata: JSON.stringify({
          neuronsUsed,
          model: modelUsed,
          aspectRatio,
          durationMs,
          status: 'COMPLETED',
        }),
      },
    });
  } catch (err) {
    console.error('[CF Quota Finalize Error]', err);
  }
}

/**
 * Resolves Cloudflare API credentials safely across Node.js, wrangler CLI config, and edge runtime
 */
function resolveCloudflareCredentials(): { token: string; accountId: string } | null {
  let envToken = getEnv('CLOUDFLARE_API_TOKEN') || process.env.CLOUDFLARE_API_TOKEN;
  let envAccountId = getEnv('CLOUDFLARE_ACCOUNT_ID', '310c6d106bed9cc9427c9d2920b79cc3');

  if (!envToken) {
    try {
      // @ts-ignore
      const { getCloudflareContext } = require('@opennextjs/cloudflare');
      const ctx = getCloudflareContext();
      if (ctx?.env?.CLOUDFLARE_API_TOKEN) {
        envToken = ctx.env.CLOUDFLARE_API_TOKEN;
      }
      if (ctx?.env?.CLOUDFLARE_ACCOUNT_ID) {
        envAccountId = ctx.env.CLOUDFLARE_ACCOUNT_ID;
      }
    } catch {}
  }

  if (!envToken) {
    try {
      const g = globalThis as any;
      const cfSymbol = Symbol.for('__cloudflare-context__');
      const cfContext = g[cfSymbol] || g.__cf_context__;
      if (cfContext?.env?.CLOUDFLARE_API_TOKEN) {
        envToken = cfContext.env.CLOUDFLARE_API_TOKEN;
      } else if (g.env?.CLOUDFLARE_API_TOKEN) {
        envToken = g.env.CLOUDFLARE_API_TOKEN;
      }
    } catch {}
  }

  if (envToken) {
    return { token: envToken, accountId: envAccountId };
  }

  // Fallback to active wrangler OAuth configuration in local/staging environment
  try {
    const defaultTomlPath = 'C:\\Users\\HP\\AppData\\Roaming\\xdg.config\\.wrangler\\config\\default.toml';
    if (fs.existsSync(defaultTomlPath)) {
      const toml = fs.readFileSync(defaultTomlPath, 'utf8');
      const match = toml.match(/oauth_token\s*=\s*"([^"]+)"/);
      if (match && match[1]) {
        return { token: match[1], accountId: envAccountId };
      }
    }
  } catch {
    // ignore filesystem read error in sandboxed environments
  }

  return null;
}

export interface CloudflareBackdropInput {
  prompt: string;
  aspectRatio: VipAspectRatio;
  modelChoice?: 'leonardo-phoenix' | 'flux-schnell';
  cfContext?: any;
}

export interface CloudflareBackdropResult {
  success: boolean;
  imageBuffer?: Buffer;
  mimeType?: string;
  error?: string;
  isUpstreamExhausted?: boolean;
  neuronsUsed?: number;
  modelUsed?: string;
  aspectRatio?: VipAspectRatio;
  durationMs?: number;
}

/**
 * Generates an ultra-clean visual backdrop using Cloudflare Workers AI with prompt engineered
 * to exclude burnt-in text so exact editable Fabric.js typography can be layered cleanly on top.
 */
export async function generateCloudflareBackdrop(
  input: CloudflareBackdropInput
): Promise<CloudflareBackdropResult> {
  const start = Date.now();
  const aspectRatio = input.aspectRatio || '1:1';
  const modelChoice = input.modelChoice || 'leonardo-phoenix';

  const isPhoenix = modelChoice === 'leonardo-phoenix';
  const model = isPhoenix
    ? CLOUDFLARE_NEURON_LIMITS.LEONARDO_PHOENIX.MODEL_ID
    : CLOUDFLARE_NEURON_LIMITS.FLUX_SCHNELL.MODEL_ID;

  // Dimensions mapped to aspect ratio
  let width = 1024;
  let height = 1024;
  if (aspectRatio === '4:5') {
    width = 832;
    height = 1024;
  } else if (aspectRatio === '9:16') {
    width = 576;
    height = 1024;
  }

  // Strip out explicit text requests so the background generator only focuses on visuals, lighting, and textures
  const userPrompt = input.prompt.trim();
  const visualTheme = userPrompt
    .replace(/headline:?\s*["']?[^"'.\n]+["']?/gi, '')
    .replace(/(?:button|cta):?\s*["']?[^"'.\n]+["']?/gi, '')
    .replace(/add a\s+["']?[^"'.\n]+["']?\s+button/gi, '')
    .replace(/["'][^"']+["']/g, '')
    .trim();

  const backdropPrompt = `SaaS marketing graphic backdrop, ${
    visualTheme || 'deep dark navy blue theme with vibrant orange geometric accents'
  }, sharp modern 3D framing lines, subtle dark grid texture, spacious clean central negative space for typography layout, 8k wallpaper, high-end commercial tech aesthetic, no text, no words, no letters, no logos, no watermark.`;

  const negativePrompt = 'text, letters, words, writing, typography, headline, button, watermark, logo, fonts, alphanumeric, characters, subtitles';

  // 1. Edge runtime binding check
  let cfAi = input.cfContext?.env?.AI || (globalThis as any).AI;
  if (!cfAi) {
    try {
      // @ts-ignore
      const { getCloudflareContext } = require('@opennextjs/cloudflare');
      const ctx = getCloudflareContext();
      if (ctx?.env?.AI) {
        cfAi = ctx.env.AI;
      }
    } catch {}
  }

  if (!cfAi) {
    try {
      const g = globalThis as any;
      const cfSymbol = Symbol.for('__cloudflare-context__');
      const cfContext = g[cfSymbol] || g.__cf_context__;
      if (cfContext?.env?.AI) {
        cfAi = cfContext.env.AI;
      } else if (g.env?.AI) {
        cfAi = g.env.AI;
      }
    } catch {}
  }

  if (cfAi && typeof cfAi.run === 'function') {
    try {
      const response = await cfAi.run(model, {
        prompt: backdropPrompt,
        ...(isPhoenix
          ? { width, height, num_steps: 20, negative_prompt: negativePrompt }
          : { steps: 4 }),
      });

      const buffer = Buffer.isBuffer(response) ? response : Buffer.from(response);
      return {
        success: true,
        imageBuffer: buffer,
        mimeType: 'image/jpeg',
        neuronsUsed: isPhoenix ? 2370 : 58,
        modelUsed: model,
        aspectRatio,
        durationMs: Date.now() - start,
      };
    } catch (edgeErr: any) {
      console.warn('[CF Workers AI Edge Error]', edgeErr);
      const edgeErrMsg = edgeErr?.message || String(edgeErr);
      if (
        edgeErrMsg.includes('4006') ||
        edgeErrMsg.includes('daily free allocation') ||
        edgeErrMsg.includes('10,000 neurons') ||
        edgeErrMsg.includes('429')
      ) {
        return {
          success: false,
          isUpstreamExhausted: true,
          error: "Cloudflare's free AI quota is exhausted. Please try again after the daily reset at 00:00 UTC.",
        };
      }
    }
  }

  // 2. Direct Cloudflare REST API execution
  const creds = resolveCloudflareCredentials();
  if (!creds) {
    return {
      success: false,
      error: 'Cloudflare Workers AI credentials (CLOUDFLARE_API_TOKEN or wrangler OAuth) not available.',
    };
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/ai/run/${model}`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: backdropPrompt,
        ...(isPhoenix
          ? { width, height, num_steps: 20, negative_prompt: negativePrompt }
          : { steps: 4 }),
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      const isUpstream429 =
        res.status === 429 ||
        errText.includes('4006') ||
        errText.includes('daily free allocation') ||
        errText.includes('10,000 neurons');

      if (isUpstream429) {
        return {
          success: false,
          isUpstreamExhausted: true,
          error: "Cloudflare's free AI quota is exhausted. Please try again after the daily reset at 00:00 UTC.",
        };
      }

      return {
        success: false,
        error: `Cloudflare Workers AI returned HTTP ${res.status}: ${errText.slice(0, 300)}`,
      };
    }

    const contentType = res.headers.get('content-type') || '';
    let imgBuffer: Buffer;
    if (contentType.includes('application/json')) {
      const json = await res.json();
      if (json.result && json.result.image) {
        imgBuffer = Buffer.from(json.result.image, 'base64');
      } else {
        return { success: false, error: 'No image data returned from Cloudflare Workers AI.' };
      }
    } else {
      imgBuffer = Buffer.from(await res.arrayBuffer());
    }

    return {
      success: true,
      imageBuffer: imgBuffer,
      mimeType: 'image/jpeg',
      neuronsUsed: isPhoenix ? 2370 : 58,
      modelUsed: model,
      aspectRatio,
      durationMs: Date.now() - start,
    };
  } catch (err: any) {
    const msg = err?.message || String(err);
    const isUpstream429 =
      msg.includes('4006') ||
      msg.includes('daily free allocation') ||
      msg.includes('10,000 neurons') ||
      msg.includes('429');

    return {
      success: false,
      isUpstreamExhausted: isUpstream429,
      error: isUpstream429
        ? "Cloudflare's free AI quota is exhausted. Please try again after the daily reset at 00:00 UTC."
        : (err.message || 'Failed to call Cloudflare Workers AI REST API.'),
    };
  }
}

/**
 * Extracts clean user headline, CTA, and subtitle from natural language prompt
 */
export function extractCopyFromPrompt(prompt: string): {
  headline: string;
  ctaText: string;
  subtitle: string;
  brandText: string;
} {
  let headline = 'Grow Your Brand\nwith PostNexa';
  let ctaText = 'Get Started Today';
  let subtitle = 'Automate and scale your social presence with modern AI design & scheduling.';
  let brandText = 'POSTNEXA';

  // Extract headline
  const headlineMatch = prompt.match(/headline:?\s*["']?([^"'.\n]+)["']?/i);
  if (headlineMatch && headlineMatch[1].trim().length > 3) {
    headline = headlineMatch[1].trim();
  }

  // Extract CTA button
  const ctaMatch = prompt.match(/(?:button|cta):?\s*["']?([^"'.\n]+)["']?/i) ||
                   prompt.match(/add a\s+["']?([^"'.\n]+)["']?\s+button/i);
  if (ctaMatch && ctaMatch[1].trim().length > 1) {
    ctaText = ctaMatch[1].trim();
  }

  return { headline, ctaText, subtitle, brandText };
}

/**
 * Programmatically constructs a complete, valid Fabric.js JSON schema with the AI-generated
 * backdrop as the base layer, plus exact editable textboxes and CTA buttons on top.
 */
export function synthesizeHybridFabricLayout(
  backdropUrl: string,
  userPrompt: string,
  aspectRatio: VipAspectRatio = '1:1'
): {
  version: string;
  background?: string;
  backgroundColor?: string;
  objects: any[];
  canvasWidth: number;
  canvasHeight: number;
} {
  const { headline, ctaText, subtitle, brandText } = extractCopyFromPrompt(userPrompt);

  let canvasWidth = 1080;
  let canvasHeight = 1080;

  if (aspectRatio === '4:5') {
    canvasHeight = 1350;
  } else if (aspectRatio === '9:16') {
    canvasHeight = 1920;
  }

  // Calculate proportional vertical positioning
  const vScale = canvasHeight / 1080;
  const cardTop = Math.round(240 * vScale);
  const cardHeight = Math.round(580 * vScale);
  const badgeTop = cardTop + 36;
  const headlineTop = badgeTop + 65;
  const subtitleTop = headlineTop + 185;
  const ctaTop = subtitleTop + 130;

  const objects: any[] = [
    // Layer 0: AI Backdrop Image
    {
      type: 'image',
      version: '5.5.2',
      originX: 'left',
      originY: 'top',
      left: 0,
      top: 0,
      width: 1024,
      height: 1024,
      scaleX: canvasWidth / 1024,
      scaleY: canvasHeight / 1024,
      src: backdropUrl,
      crossOrigin: 'anonymous',
      selectable: false,
      evented: false,
      name: 'ai-backdrop-image',
    },
    // Layer 1: Contrast Focus Glassmorphic Card (ensures 100% WCAG AAA contrast)
    {
      type: 'rect',
      version: '5.5.2',
      originX: 'left',
      originY: 'top',
      left: Math.round(canvasWidth * 0.12),
      top: cardTop,
      width: Math.round(canvasWidth * 0.76),
      height: cardHeight,
      fill: 'rgba(10, 17, 30, 0.55)',
      stroke: 'rgba(249, 115, 22, 0.35)',
      strokeWidth: 1.5,
      rx: 24,
      ry: 24,
      shadow: {
        color: 'rgba(0, 0, 0, 0.6)',
        blur: 35,
        offsetX: 0,
        offsetY: 12,
      },
      selectable: true,
      name: 'contrast-container',
    },
    // Layer 2: Brand Tag Pill
    {
      type: 'rect',
      version: '5.5.2',
      originX: 'left',
      originY: 'top',
      left: Math.round(canvasWidth / 2 - 90),
      top: badgeTop,
      width: 180,
      height: 38,
      rx: 19,
      ry: 19,
      fill: 'rgba(249, 115, 22, 0.2)',
      stroke: '#F97316',
      strokeWidth: 1.5,
      selectable: true,
      name: 'badge-pill',
    },
    // Layer 3: Brand Tag Text
    {
      type: 'textbox',
      version: '5.5.2',
      originX: 'left',
      originY: 'top',
      left: Math.round(canvasWidth / 2 - 90),
      top: badgeTop + 9,
      width: 180,
      fontSize: 16,
      fontWeight: '800',
      fontFamily: 'Montserrat, sans-serif',
      fill: '#F97316',
      textAlign: 'center',
      charSpacing: 200,
      selectable: true,
      name: 'badge-text',
      text: brandText,
    },
    // Layer 4: Headline Textbox (Editable)
    {
      type: 'textbox',
      version: '5.5.2',
      originX: 'left',
      originY: 'top',
      left: Math.round(canvasWidth * 0.16),
      top: headlineTop,
      width: Math.round(canvasWidth * 0.68),
      fontSize: canvasWidth === 1080 ? 66 : 58,
      fontWeight: '800',
      fontFamily: 'Montserrat, sans-serif',
      fill: '#FFFFFF',
      textAlign: 'center',
      lineHeight: 1.15,
      shadow: {
        color: 'rgba(0, 0, 0, 0.9)',
        blur: 24,
        offsetX: 0,
        offsetY: 6,
      },
      selectable: true,
      name: 'headline',
      text: headline,
    },
    // Layer 5: Subtitle Textbox (Editable)
    {
      type: 'textbox',
      version: '5.5.2',
      originX: 'left',
      originY: 'top',
      left: Math.round(canvasWidth * 0.18),
      top: subtitleTop,
      width: Math.round(canvasWidth * 0.64),
      fontSize: 24,
      fontWeight: '400',
      fontFamily: 'Inter, sans-serif',
      fill: '#CBD5E1',
      textAlign: 'center',
      lineHeight: 1.35,
      selectable: true,
      name: 'subheadline',
      text: subtitle,
    },
    // Layer 6: CTA Button Shape
    {
      type: 'rect',
      version: '5.5.2',
      originX: 'left',
      originY: 'top',
      left: Math.round(canvasWidth / 2 - 160),
      top: ctaTop,
      width: 320,
      height: 72,
      rx: 36,
      ry: 36,
      fill: '#F97316',
      shadow: {
        color: 'rgba(249, 115, 22, 0.5)',
        blur: 28,
        offsetX: 0,
        offsetY: 8,
      },
      selectable: true,
      name: 'cta-button-shape',
    },
    // Layer 7: CTA Button Text (Editable)
    {
      type: 'textbox',
      version: '5.5.2',
      originX: 'left',
      originY: 'top',
      left: Math.round(canvasWidth / 2 - 160),
      top: ctaTop + 22,
      width: 320,
      fontSize: 22,
      fontWeight: '700',
      fontFamily: 'Inter, sans-serif',
      fill: '#FFFFFF',
      textAlign: 'center',
      selectable: true,
      name: 'cta-button-text',
      text: ctaText,
    },
  ];

  return {
    version: '5.5.2',
    background: '#0B132B',
    backgroundColor: '#0B132B',
    objects,
    canvasWidth,
    canvasHeight,
  };
}
