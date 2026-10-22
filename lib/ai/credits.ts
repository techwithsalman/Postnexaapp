import prisma, { getDatabaseUrl } from '@/lib/prisma';
import { getEffectivePlan } from '@/lib/billing';
import { PLAN_LIMITS, PlanType, PlanLimitError } from '@/lib/billing/plan-limits';
import { getRateLimit } from '@/lib/rate-limit';
import { AiServiceError } from './types';

/**
 * Cloudflare-compatible dual-tier rate limiter:
 * 1. Fast in-memory filter per worker isolate
 * 2. Persistent distributed timestamp count in Neon Postgres across all edge POPs
 */
export async function checkDistributedAiRateLimit(
  workspaceId: string,
  maxPerMinute = 12
): Promise<void> {
  // 1. In-memory check
  const inMemory = getRateLimit(`ai:${workspaceId}`, maxPerMinute, 60000);
  if (!inMemory.success) {
    throw new AiServiceError(
      'Too many AI requests. Please wait a few seconds before trying again.',
      'AI_RATE_LIMIT_EXCEEDED',
      429
    );
  }

  // 2. Distributed edge check using database timestamps in last 60 seconds
  const oneMinuteAgo = new Date(Date.now() - 60000);
  const recentCount = await prisma.activityLog.count({
    where: {
      workspaceId,
      action: 'AI_CREDIT_CHARGE',
      createdAt: { gte: oneMinuteAgo },
    },
  });

  if (recentCount >= maxPerMinute) {
    throw new AiServiceError(
      'Workspace AI generation rate limit reached. Please wait a minute before generating again.',
      'AI_RATE_LIMIT_EXCEEDED',
      429
    );
  }
}

function getStartOfMonth(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0));
}

export const DEFAULT_GEMINI_RPM = 10;
export const DEFAULT_GEMINI_RPD = 20;

export function getGeminiLimits(): { rpm: number; rpd: number } {
  const envRpm = parseInt(process.env.GEMINI_RPM_LIMIT || `${DEFAULT_GEMINI_RPM}`, 10);
  const envRpd = parseInt(process.env.GEMINI_RPD_LIMIT || `${DEFAULT_GEMINI_RPD}`, 10);
  return {
    rpm: Number.isFinite(envRpm) && envRpm > 0 ? envRpm : DEFAULT_GEMINI_RPM,
    rpd: Number.isFinite(envRpd) && envRpd > 0 ? envRpd : DEFAULT_GEMINI_RPD,
  };
}

export function getStartOfUtcDay(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0));
}

export function getNextUtcDay(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 0, 0, 0));
}

/**
 * Acquires row-level exclusive lock on the workspace record in PostgreSQL
 * to strictly serialize concurrent quota-checking and reservation transactions.
 */
async function lockWorkspaceRow(tx: any, workspaceId: string): Promise<void> {
  try {
    const envUrl = getDatabaseUrl();
    const isPostgres = envUrl.startsWith('postgres://') || envUrl.startsWith('postgresql://');
    if (isPostgres) {
      await tx.$queryRaw`SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE`;
    }
  } catch (err: any) {
    console.warn('[AI Credits Lock Warning]', err?.message);
  }
}

/**
 * Dual atomic lock:
 * 1. Transactional advisory lock (424242) in PostgreSQL serializes provider-wide quota
 *    checks across ALL workspaces and Cloudflare Worker instances.
 * 2. Row-level exclusive lock on Workspace serializes workspace credit accounting.
 */
async function lockProviderAndWorkspace(tx: any, workspaceId: string): Promise<void> {
  try {
    const envUrl = getDatabaseUrl();
    const isPostgres = envUrl.startsWith('postgres://') || envUrl.startsWith('postgresql://');
    if (isPostgres) {
      // Wrap in a subquery so Prisma receives a typed row (OID integer) instead of
      // pg's void return type (OID 2278), which Prisma cannot deserialise.
      await tx.$queryRaw`SELECT 1 AS "locked" FROM (SELECT pg_advisory_xact_lock(424242)) AS "l"`;
      await tx.$queryRaw`SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE`;
    }
  } catch (err: any) {
    console.warn('[AI Provider Lock Warning]', err?.message);
  }
}

/**
 * Reservation TTL: 5 minutes (300,000 ms).
 * Prevents in-flight requests from losing their reservation before completion,
 * while safely purging orphaned reservations after Worker timeouts or failures.
 */
export const RESERVATION_TTL_MS = 5 * 60 * 1000;

export async function getAiCreditBalance(workspaceId: string): Promise<{
  limit: number;
  used: number;
  remaining: number;
  planCode: string;
}> {
  const { plan } = await getEffectivePlan(workspaceId);
  const planCode = (plan.code || 'FREE').toUpperCase() as PlanType;
  const limits = PLAN_LIMITS[planCode] || PLAN_LIMITS.FREE;
  const limit = limits.aiCreditsPerMonth || 50;

  const startOfMonth = getStartOfMonth();
  const activeReservationThreshold = new Date(Date.now() - RESERVATION_TTL_MS);

  const [confirmedCharges, activeReservations] = await Promise.all([
    prisma.activityLog.count({
      where: {
        workspaceId,
        action: 'AI_CREDIT_CHARGE',
        createdAt: { gte: startOfMonth },
      },
    }),
    prisma.activityLog.count({
      where: {
        workspaceId,
        action: 'AI_CREDIT_RESERVATION',
        createdAt: { gte: activeReservationThreshold },
      },
    }),
  ]);

  const totalUsed = confirmedCharges + activeReservations;

  return {
    limit,
    used: totalUsed,
    remaining: Math.max(0, limit - totalUsed),
    planCode,
  };
}

export async function assertAiCreditsAvailable(workspaceId: string): Promise<{
  limit: number;
  used: number;
  remaining: number;
}> {
  const balance = await getAiCreditBalance(workspaceId);

  if (balance.used >= balance.limit) {
    throw new PlanLimitError(
      'aiCreditsPerMonth',
      balance.limit,
      balance.used,
      balance.planCode,
      `You have used all ${balance.limit} AI credits for this billing month on the ${balance.planCode} plan.`
    );
  }

  return {
    limit: balance.limit,
    used: balance.used,
    remaining: balance.remaining,
  };
}

export async function getGeminiQuotaStatus(): Promise<{
  dailyLimit: number;
  dailyUsed: number;
  dailyRemaining: number;
  rpmLimit: number;
  resetsAt: string;
}> {
  const { rpm, rpd } = getGeminiLimits();
  const startOfDay = getStartOfUtcDay();

  const dailyUsed = await prisma.activityLog.count({
    where: {
      action: 'AI_PROVIDER_ATTEMPT',
      createdAt: { gte: startOfDay },
      details: { contains: 'gemini' },
    },
  });

  return {
    dailyLimit: rpd,
    dailyUsed,
    dailyRemaining: Math.max(0, rpd - dailyUsed),
    rpmLimit: rpm,
    resetsAt: getNextUtcDay().toISOString(),
  };
}

/**
 * Concurrency-Safe Atomic Reservation executed BEFORE invoking external AI API.
 * 1. Serializes under dual lock: provider-wide transactional advisory lock (424242) + workspace row lock.
 * 2. Enforces shared Google project limits: 10 RPM (sliding 60s) and 20 RPD (UTC day).
 * 3. Purges stale reservations older than 5 minutes.
 * 4. Checks idempotency to prevent duplicate processing.
 * 5. Enforces workspace monthly quotas.
 * 6. Tracks provider API attempts separately from workspace credit charges.
 */
export async function reserveAiCreditBeforeGeneration(
  workspaceId: string,
  userId: string,
  idempotencyKey: string,
  provider: 'gemini' | 'openai' = 'gemini',
  model: string = 'gemini-2.5-flash-lite'
): Promise<{ isAlreadyCharged: boolean; reservationId: string | null }> {
  return prisma.$transaction(async (tx) => {
    // 1. Dual Lock: Provider-wide transactional advisory lock + Workspace row lock
    await lockProviderAndWorkspace(tx, workspaceId);

    // 2. Atomic Provider-Wide Quota Check (across all workspaces & worker instances)
    if (provider === 'gemini') {
      const { rpm, rpd } = getGeminiLimits();
      const now = Date.now();
      const oneMinuteAgo = new Date(now - 60 * 1000);
      const startOfUtcDay = getStartOfUtcDay(new Date(now));

      const recentAttempts = await tx.activityLog.count({
        where: {
          action: 'AI_PROVIDER_ATTEMPT',
          createdAt: { gte: oneMinuteAgo },
          details: { contains: 'gemini' },
        },
      });

      if (recentAttempts >= rpm) {
        throw new AiServiceError(
          `Gemini API rate limit reached (${rpm} requests/min). Please wait a few seconds before trying again.`,
          'AI_RATE_LIMIT_EXCEEDED',
          429
        );
      }

      const dailyAttempts = await tx.activityLog.count({
        where: {
          action: 'AI_PROVIDER_ATTEMPT',
          createdAt: { gte: startOfUtcDay },
          details: { contains: 'gemini' },
        },
      });

      if (dailyAttempts >= rpd) {
        throw new AiServiceError(
          `Daily quota limit of ${rpd} requests reached for Gemini Free Tier today. Quota resets at 00:00 UTC.`,
          'AI_DAILY_QUOTA_EXCEEDED',
          429
        );
      }
    }

    const activeReservationThreshold = new Date(Date.now() - RESERVATION_TTL_MS);

    // 3. Clear stale expired reservations (> 5 mins old)
    await tx.activityLog.deleteMany({
      where: {
        workspaceId,
        action: 'AI_CREDIT_RESERVATION',
        createdAt: { lt: activeReservationThreshold },
      },
    });

    // 4. Idempotency Check: Was this exact key already finalized/charged?
    const alreadyCharged = await tx.activityLog.findFirst({
      where: {
        workspaceId,
        action: 'AI_CREDIT_CHARGE',
        details: { contains: idempotencyKey },
      },
    });

    if (alreadyCharged) {
      return { isAlreadyCharged: true, reservationId: null };
    }

    // 5. Duplicate In-Progress Check: Is this exact key currently generating?
    const inProgress = await tx.activityLog.findFirst({
      where: {
        workspaceId,
        action: 'AI_CREDIT_RESERVATION',
        details: { contains: idempotencyKey },
        createdAt: { gte: activeReservationThreshold },
      },
    });

    if (inProgress) {
      throw new AiServiceError(
        'A generation request with this idempotency key is already in progress.',
        'AI_DUPLICATE_IN_PROGRESS',
        409
      );
    }

    // 6. Atomic Quota Check: Confirmed charges + active in-flight holds for workspace
    const startOfMonth = getStartOfMonth();
    const confirmedCount = await tx.activityLog.count({
      where: {
        workspaceId,
        action: 'AI_CREDIT_CHARGE',
        createdAt: { gte: startOfMonth },
      },
    });

    const pendingCount = await tx.activityLog.count({
      where: {
        workspaceId,
        action: 'AI_CREDIT_RESERVATION',
        createdAt: { gte: activeReservationThreshold },
      },
    });

    const workspace = await tx.workspace.findUnique({
      where: { id: workspaceId },
      select: { plan: true },
    });
    const planCode = ((workspace?.plan || 'FREE').toUpperCase()) as PlanType;
    const limit = PLAN_LIMITS[planCode]?.aiCreditsPerMonth || 50;

    if (confirmedCount + pendingCount >= limit) {
      throw new PlanLimitError(
        'aiCreditsPerMonth',
        limit,
        confirmedCount + pendingCount,
        planCode,
        `Credit limit of ${limit} reached. Parallel generation blocked.`
      );
    }

    // 7. Track Provider API Attempt SEPARATELY from Workspace Credit Charge
    // This records the attempt against Google AI Studio Free Tier limits (10 RPM, 20 RPD)
    // even if the provider eventually fails or errors out.
    await tx.activityLog.create({
      data: {
        workspaceId,
        userId,
        action: 'AI_PROVIDER_ATTEMPT',
        details: `AI Provider Attempt [${provider}:${model}] [Key: ${idempotencyKey}]`,
        metadata: JSON.stringify({
          provider,
          model,
          idempotencyKey,
          attemptedAt: new Date().toISOString(),
        }),
      },
    });

    // 8. Record temporary workspace reservation hold
    const reservation = await tx.activityLog.create({
      data: {
        workspaceId,
        userId,
        action: 'AI_CREDIT_RESERVATION',
        details: `AI Credit Hold [Key: ${idempotencyKey}]`,
        metadata: JSON.stringify({
          idempotencyKey,
          reservedAt: new Date().toISOString(),
        }),
      },
    });

    return {
      isAlreadyCharged: false,
      reservationId: reservation.id,
    };
  });
}

/**
 * Releases reservation hold if external AI API fails (ensuring ZERO charges on failure).
 */
export async function releaseAiCreditReservation(
  workspaceId: string,
  idempotencyKey: string
): Promise<void> {
  try {
    await prisma.activityLog.deleteMany({
      where: {
        workspaceId,
        action: 'AI_CREDIT_RESERVATION',
        details: { contains: idempotencyKey },
      },
    });
  } catch (err: any) {
    console.warn('[AI Credits] Failed to release reservation:', err?.message);
  }
}

/**
 * Concurrency-safe final credit deduction executed STRICTLY AFTER successful generation.
 * Converts reservation into permanent charge inside transaction.
 * Safely handles expired requests and late completions without quota corruption.
 */
export async function finalizeAiCreditCharge(
  workspaceId: string,
  userId: string,
  idempotencyKey: string,
  details: {
    platform: string;
    language: string;
    tone: string;
    provider: string;
    model: string;
    variationsCount: number;
  }
): Promise<{ remaining: number; charged: boolean }> {
  return prisma.$transaction(async (tx) => {
    // 1. Lock workspace row to serialize
    await lockWorkspaceRow(tx, workspaceId);

    // 2. Remove in-flight reservation
    const deletedReservation = await tx.activityLog.deleteMany({
      where: {
        workspaceId,
        action: 'AI_CREDIT_RESERVATION',
        details: { contains: idempotencyKey },
      },
    });

    const isLateCompletion = deletedReservation.count === 0;

    // 3. Idempotency Check: Was this exact key already charged?
    const existing = await tx.activityLog.findFirst({
      where: {
        workspaceId,
        action: 'AI_CREDIT_CHARGE',
        details: { contains: idempotencyKey },
      },
    });

    const startOfMonth = getStartOfMonth();
    const currentUsage = await tx.activityLog.count({
      where: {
        workspaceId,
        action: 'AI_CREDIT_CHARGE',
        createdAt: { gte: startOfMonth },
      },
    });

    const workspace = await tx.workspace.findUnique({
      where: { id: workspaceId },
      select: { plan: true },
    });
    const planCode = ((workspace?.plan || 'FREE').toUpperCase()) as PlanType;
    const limit = PLAN_LIMITS[planCode]?.aiCreditsPerMonth || 50;

    if (existing) {
      console.log(`[AI Credits] IdempotencyKey ${idempotencyKey} already charged.`);
      return {
        remaining: Math.max(0, limit - currentUsage),
        charged: false,
      };
    }

    // 4. Strict monthly limit check (prevents late completions or race conditions from bypassing monthly credits)
    if (currentUsage >= limit) {
      if (isLateCompletion) {
        console.warn(
          `[AI Credits Late Completion] Hold expired and monthly quota of ${limit} is now full for ${idempotencyKey}. Delivery blocked to prevent quota bypass.`
        );
      }
      throw new PlanLimitError(
        'aiCreditsPerMonth',
        limit,
        currentUsage,
        planCode,
        `Credit limit of ${limit} reached for this billing month. Generation cannot bypass quota.`
      );
    }

    // 5. Atomically record the 1 credit charge
    await tx.activityLog.create({
      data: {
        workspaceId,
        userId,
        action: 'AI_CREDIT_CHARGE',
        details: `AI Caption Generated [Key: ${idempotencyKey}]`,
        metadata: JSON.stringify({
          cost: 1,
          idempotencyKey,
          platform: details.platform,
          language: details.language,
          tone: details.tone,
          provider: details.provider,
          model: details.model,
          variationsCount: details.variationsCount,
          isLateCompletion,
          timestamp: new Date().toISOString(),
        }),
      },
    });

    const newUsage = currentUsage + 1;
    return {
      remaining: Math.max(0, limit - newUsage),
      charged: true,
    };
  });
}

/**
 * Backward-compatible wrapper for finalizeAiCreditCharge.
 */
export async function chargeAiCreditAfterSuccess(
  workspaceId: string,
  userId: string,
  idempotencyKey: string,
  details: {
    platform: string;
    language: string;
    tone: string;
    provider: string;
    model: string;
    variationsCount: number;
  }
): Promise<{ remaining: number; charged: boolean }> {
  return finalizeAiCreditCharge(workspaceId, userId, idempotencyKey, details);
}
