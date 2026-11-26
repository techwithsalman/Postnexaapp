import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { 
  initiateR2MultipartUpload, 
  getPresignedPartUploadUrl, 
  completeR2MultipartUpload, 
  abortR2MultipartUpload, 
  isR2Configured 
} from '@/lib/storage/r2';
import { EntitlementError, assertCanUploadFile } from '@/lib/billing';
import { checkPlanLimit, PlanLimitError, createPlanLimitResponse } from '@/lib/billing/plan-limits';
import prisma from '@/lib/prisma';

const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
];

const MAX_FILE_SIZE = 500 * 1024 * 1024; // 500 MB maximum

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session || !session.workspaceId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!isR2Configured()) {
      return NextResponse.json(
        { error: 'Cloudflare R2 storage is not configured on server.' },
        { status: 503 }
      );
    }

    const body = await req.json();
    const { action } = body;

    switch (action) {
      case 'initiate': {
        const { filename, mimeType, size } = body;

        if (!filename || !mimeType) {
          return NextResponse.json(
            { error: 'Missing required parameters: filename, mimeType' },
            { status: 400 }
          );
        }

        if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
          return NextResponse.json(
            { error: `Invalid file type (${mimeType}). Supported formats: JPG, PNG, WEBP, MP4, MOV.` },
            { status: 400 }
          );
        }

        const fileSize = Number(size) || 10 * 1024 * 1024;
        if (fileSize > MAX_FILE_SIZE) {
          return NextResponse.json(
            { error: 'File is too large. Maximum size is 500 MB.' },
            { status: 413 }
          );
        }

        await assertCanUploadFile(session.workspaceId, fileSize);

        if (mimeType.startsWith('video/')) {
          const now = new Date();
          const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
          
          const videoCount = await prisma.mediaAsset.count({
            where: {
              workspaceId: session.workspaceId,
              mimeType: { startsWith: 'video/' },
              createdAt: { gte: periodStart },
              NOT: { url: { startsWith: 'archived' } },
            }
          });
          try {
            await checkPlanLimit(session.workspaceId, 'bulkUploadVideos', videoCount);
          } catch (error: any) {
            if (error instanceof PlanLimitError) return createPlanLimitResponse(error);
          }
        }

        const { uploadId, objectKey } = await initiateR2MultipartUpload(
          session.workspaceId,
          filename,
          mimeType
        );

        return NextResponse.json({
          success: true,
          uploadId,
          objectKey,
          workspaceId: session.workspaceId,
        });
      }

      case 'getPartUrl': {
        const { objectKey, uploadId, partNumber } = body;

        if (!objectKey || !uploadId || !partNumber) {
          return NextResponse.json(
            { error: 'Missing required parameters: objectKey, uploadId, partNumber' },
            { status: 400 }
          );
        }

        const partNum = Number(partNumber);
        if (isNaN(partNum) || partNum < 1 || partNum > 10000) {
          return NextResponse.json({ error: 'Invalid partNumber' }, { status: 400 });
        }

        const uploadUrl = await getPresignedPartUploadUrl(
          session.workspaceId,
          objectKey,
          uploadId,
          partNum,
          900
        );

        return NextResponse.json({
          success: true,
          uploadUrl,
          partNumber: partNum,
        });
      }

      case 'complete': {
        const { objectKey, uploadId, parts } = body;

        if (!objectKey || !uploadId || !Array.isArray(parts) || parts.length === 0) {
          return NextResponse.json(
            { error: 'Missing required parameters: objectKey, uploadId, parts array' },
            { status: 400 }
          );
        }

        const result = await completeR2MultipartUpload(
          session.workspaceId,
          objectKey,
          uploadId,
          parts
        );

        return NextResponse.json({
          success: true,
          objectKey: result.objectKey,
        });
      }

      case 'abort': {
        const { objectKey, uploadId } = body;

        if (!objectKey || !uploadId) {
          return NextResponse.json(
            { error: 'Missing required parameters: objectKey, uploadId' },
            { status: 400 }
          );
        }

        const result = await abortR2MultipartUpload(
          session.workspaceId,
          objectKey,
          uploadId
        );

        return NextResponse.json({
          success: result.success,
        });
      }

      default:
        return NextResponse.json(
          { error: `Invalid action '${action}'. Expected: initiate, getPartUrl, complete, abort.` },
          { status: 400 }
        );
    }
  } catch (error: any) {
    console.error('Multipart Upload Error:', error);
    if (error instanceof EntitlementError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json(
      { error: error.message || 'Multipart upload operation failed' },
      { status: 500 }
    );
  }
}
