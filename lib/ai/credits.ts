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

/**
 * Acquires row-level exclusive lock on the workspace record in PostgreSQL
 * to strictly serialize concurrent quota-checking and reservation transactions.
 */
async function lockWorkspaceRow(tx: any, workspaceId: string): Promise<void> {
  try {
    const envUrl = getDatabaseUrl();
    const isPostgres = envUrl.startsWith('postgres://') || envUrl.startsWith('postgresql://');
    if (isPostgres) {
      await tx.$executeRaw`SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE`;
    }
  } catch (err: any) {
    console.warn('[AI Credits Lock Warning]', err?.message);
  }
}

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
  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);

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
        createdAt: { gte: twoMinutesAgo },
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

/**
 * Concurrency-Safe Atomic Reservation executed BEFORE invoking external AI API.
 * 1. Serializes under workspace row lock.
 * 2. Purges stale reservations older than 2 minutes.
 * 3. Enforces that concurrent requests cannot exceed workspace quotas.
 * 4. Checks idempotency to prevent duplicate processing.
 */
export async function reserveAiCreditBeforeGeneration(
  workspaceId: string,
  userId: string,
  idempotencyKey: string
): Promise<{ isAlreadyCharged: boolean; reservationId: string | null }> {
  return prisma.$transaction(async (tx) => {
    // 1. Lock workspace row to serialize parallel requests for this workspace
    await lockWorkspaceRow(tx, workspaceId);

    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);

    // 2. Clear stale expired reservations (> 2 mins old)
    await tx.activityLog.deleteMany({
      where: {
        workspaceId,
        action: 'AI_CREDIT_RESERVATION',
        createdAt: { lt: twoMinutesAgo },
      },
    });

    // 3. Idempotency Check: Was this exact key already finalized/charged?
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

    // 4. Duplicate In-Progress Check: Is this exact key currently generating?
    const inProgress = await tx.activityLog.findFirst({
      where: {
        workspaceId,
        action: 'AI_CREDIT_RESERVATION',
        details: { contains: idempotencyKey },
        createdAt: { gte: twoMinutesAgo },
      },
    });

    if (inProgress) {
      throw new AiServiceError(
        'A generation request with this idempotency key is already in progress.',
        'AI_DUPLICATE_IN_PROGRESS',
        409
      );
    }

    // 5. Atomic Quota Check: Confirmed charges + active in-flight holds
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
        createdAt: { gte: twoMinutesAgo },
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

    // 6. Record temporary reservation hold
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
    await tx.activityLog.deleteMany({
      where: {
        workspaceId,
        action: 'AI_CREDIT_RESERVATION',
        details: { contains: idempotencyKey },
      },
    });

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

    // 4. Strict limit check
    if (currentUsage >= limit) {
      throw new PlanLimitError(
        'aiCreditsPerMonth',
        limit,
        currentUsage,
        planCode,
        `Credit limit reached during concurrent processing.`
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
