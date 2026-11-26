import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getPresignedUploadUrl, isR2Configured, resolveMimeType } from '@/lib/storage/r2';
import { EntitlementError } from '@/lib/billing';
import { PlanLimitError, createPlanLimitResponse, getPlanLimits } from '@/lib/billing/plan-limits';
import prisma from '@/lib/prisma';

const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/quicktime',
  'video/webm',
];

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!isR2Configured()) {
      return NextResponse.json(
        { error: 'Cloudflare R2 storage is not configured on server.' },
        { status: 503 }
      );
    }

    const body = await req.json();
    const { filename, mimeType, size } = body;

    if (!filename) {
      return NextResponse.json(
        { error: 'Missing required parameter: filename' },
        { status: 400 }
      );
    }

    const normalizedMimeType = resolveMimeType(filename, mimeType);

    if (!ALLOWED_MIME_TYPES.includes(normalizedMimeType)) {
      return NextResponse.json(
        { error: `Invalid file type (${mimeType || normalizedMimeType}). Supported formats: JPG, PNG, WEBP, GIF, MP4, MOV, WEBM.` },
        { status: 400 }
      );
    }

    const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB maximum supported by Cloudflare Worker streaming uploads
    const fileSize = size || 10 * 1024 * 1024; // Default 10MB check if unprovided

    if (fileSize > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: 'File size exceeds the 100 MB upload limit supported by the streaming server. Please upload videos up to 100 MB.' },
        { status: 413 }
      );
    }

    const now = new Date();
    const isVideo = normalizedMimeType.startsWith('video/');
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));

    // Streamlined entitlement & quota verification in a single concurrent query round-trip
    const [workspace, storageAggregate, videoCount] = await Promise.all([
      prisma.workspace.findUnique({
        where: { id: session.workspaceId },
        select: {
          id: true,
          plan: true,
          status: true,
          suspendedReason: true,
          subscriptions: {
            where: { status: { in: ['ACTIVE', 'TRIALING', 'MANUAL'] } },
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { plan: true },
          },
          planOverrides: {
            where: {
              revokedAt: null,
              startsAt: { lte: now },
              OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
            },
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { plan: true },
          },
          members: {
            where: { userId: session.userId },
            select: { role: true, user: { select: { systemRole: true } } },
            take: 1,
          },
        },
      }),
      prisma.mediaAsset.aggregate({
        where: {
          workspaceId: session.workspaceId,
          NOT: {
            url: { startsWith: 'archived' },
          },
        },
        _sum: { size: true },
      }),
      isVideo
        ? prisma.mediaAsset.count({
            where: {
              workspaceId: session.workspaceId,
              mimeType: { startsWith: 'video/' },
              createdAt: { gte: periodStart },
              NOT: {
                url: { startsWith: 'archived' },
              },
            },
          })
        : Promise.resolve(0),
    ]);

    if (!workspace) {
      return NextResponse.json(
        { error: 'Workspace not found.', code: 'WORKSPACE_NOT_FOUND' },
        { status: 404 }
      );
    }

    if (workspace.status === 'SUSPENDED') {
      return NextResponse.json(
        {
          error: workspace.suspendedReason
            ? `This workspace is suspended: ${workspace.suspendedReason}`
            : 'This workspace is suspended. Publishing and uploads are unavailable.',
          code: 'WORKSPACE_SUSPENDED',
        },
        { status: 403 }
      );
    }

    // Determine effective plan and storage limit
    const isSuperAdmin =
      workspace.members[0]?.user?.systemRole === 'SUPER_ADMIN' ||
      (Boolean(process.env.SUPER_ADMIN_EMAIL) &&
        session.email?.trim().toLowerCase() === process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase());
    const activeOverride = workspace.planOverrides[0];
    const activeSub = workspace.subscriptions[0];
    const effectivePlanCode = isSuperAdmin
      ? 'AGENCY'
      : (activeOverride?.plan?.code || activeSub?.plan?.code || activeSub?.planTier || workspace.plan || 'FREE');
    const effectiveStorageLimitMB = isSuperAdmin
      ? 51200
      : (activeOverride?.plan?.storageLimitMB ??
         activeSub?.plan?.storageLimitMB ??
         (workspace.plan === 'AGENCY' ? 51200 : workspace.plan === 'PRO' ? 10240 : workspace.plan === 'STARTER' ? 2048 : 500));

    const storageUsedBytes = storageAggregate._sum.size || 0;
    if (effectiveStorageLimitMB !== null && effectiveStorageLimitMB !== undefined) {
      const limitBytes = effectiveStorageLimitMB * 1024 * 1024;
      if (storageUsedBytes + fileSize > limitBytes) {
        const storageUsedMB = (storageUsedBytes / (1024 * 1024)).toFixed(1);
        return NextResponse.json(
          {
            error: `You have reached your storage limit. Storage Used: ${storageUsedMB} MB / ${effectiveStorageLimitMB} MB.`,
            code: 'STORAGE_LIMIT_REACHED',
          },
          { status: 403 }
        );
      }
    }

    // Video monthly bulk limit verification
    if (isVideo) {
      const planLimits = getPlanLimits(effectivePlanCode);
      const bulkLimit = planLimits.bulkUploadVideos ?? 20;
      if (videoCount + 1 > bulkLimit) {
        return createPlanLimitResponse(
          new PlanLimitError(
            'bulkUploadVideos',
            bulkLimit,
            videoCount,
            effectivePlanCode,
            `Monthly video upload limit reached (${videoCount}/${bulkLimit} videos used on ${effectivePlanCode} plan). Upgrade your plan for higher limits.`
          )
        );
      }
    }

    const presignResult = await getPresignedUploadUrl(
      session.workspaceId,
      filename,
      normalizedMimeType,
      900 // 15 minutes validity
    );

    return NextResponse.json({
      success: true,
      uploadUrl: presignResult.uploadUrl,
      objectKey: presignResult.objectKey,
      mimeType: presignResult.mimeType,
      workspaceId: session.workspaceId,
      expiresInSeconds: 900,
    });
  } catch (error: any) {
    console.error('Presigned Upload Error:', error);
    if (error instanceof EntitlementError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json(
      { error: error.message || 'Failed to generate presigned upload URL' },
      { status: 500 }
    );
  }
}
