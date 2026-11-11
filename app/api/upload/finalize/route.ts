import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { recordUploadedBytes } from '@/lib/billing';
import { resolveMediaAccessUrl, r2ObjectExists } from '@/lib/storage/r2';

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session || !session.workspaceId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { objectKey, filename, mimeType, size, thumbnailKey, duration } = body;
    const parsedDuration =
      typeof duration === 'number' && isFinite(duration) && duration > 0
        ? duration
        : typeof duration === 'string' && duration.trim() !== '' && isFinite(Number(duration)) && Number(duration) > 0
        ? Number(duration)
        : null;

    if (!objectKey || !filename || !mimeType) {
      return NextResponse.json({ error: 'Missing required parameters.' }, { status: 400 });
    }

    if (!objectKey.startsWith(`workspaces/${session.workspaceId}/`)) {
      return NextResponse.json({ error: 'Unauthorized object key.' }, { status: 403 });
    }
    if (thumbnailKey && !thumbnailKey.startsWith(`workspaces/${session.workspaceId}/`)) {
      return NextResponse.json({ error: 'Unauthorized thumbnail key.' }, { status: 403 });
    }

    // Verify R2 object existence to prevent corrupt / incomplete database records
    const exists = await r2ObjectExists(objectKey);
    if (!exists) {
      return NextResponse.json(
        { error: 'Media file was not found in storage. Upload may have been interrupted or cancelled.' },
        { status: 400 }
      );
    }

    // Idempotency: Check if this MediaAsset was already finalized
    const existing = await prisma.mediaAsset.findFirst({
      where: {
        workspaceId: session.workspaceId,
        filename: objectKey,
      },
    });

    const playbackUrl = await resolveMediaAccessUrl(objectKey, session.workspaceId);
    const resolvedThumbnailUrl = thumbnailKey ? await resolveMediaAccessUrl(thumbnailKey, session.workspaceId) : null;

    if (existing) {
      return NextResponse.json({
        success: true,
        media: {
          ...existing,
          url: playbackUrl,
          thumbnailUrl: resolvedThumbnailUrl,
        },
      });
    }

    // Save single-copy MediaAsset to database
    const mediaAsset = await prisma.mediaAsset.create({
      data: {
        workspaceId: session.workspaceId,
        filename: objectKey,
        originalName: filename,
        mimeType: mimeType,
        size: size || 0,
        duration: parsedDuration,
        url: objectKey, // Authoritative R2 storage key
        thumbnailUrl: thumbnailKey || null,
      },
    });

    // Record billing usage once
    if (size) {
      await recordUploadedBytes(session.workspaceId, size).catch((err) => {
        console.warn('[Usage Record Warning]:', err?.message);
      });
    }

    return NextResponse.json({
      success: true,
      media: {
        ...mediaAsset,
        url: playbackUrl,
        thumbnailUrl: resolvedThumbnailUrl,
      },
    });
  } catch (error: any) {
    console.error('Finalize Upload Error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to finalize media upload' },
      { status: 500 }
    );
  }
}
