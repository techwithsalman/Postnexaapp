import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { getR2Client, getR2Bucket, getR2BucketName, resolveMediaAccessUrl } from '@/lib/storage/r2';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = params;
    if (!id) {
      return NextResponse.json({ error: 'Missing media asset ID' }, { status: 400 });
    }

    const asset = await prisma.mediaAsset.findFirst({
      where: {
        id,
        workspaceId: session.workspaceId,
      },
    });

    if (!asset || (asset.url && asset.url.startsWith('archived'))) {
      return NextResponse.json({ error: 'Media asset not found' }, { status: 404 });
    }

    let playbackUrl = asset.url;
    if (playbackUrl) {
      playbackUrl = await resolveMediaAccessUrl(playbackUrl, session.workspaceId);
    }
    let thumbnailUrl = asset.thumbnailUrl;
    if (thumbnailUrl) {
      thumbnailUrl = await resolveMediaAccessUrl(thumbnailUrl, session.workspaceId);
    }

    return NextResponse.json({
      success: true,
      media: {
        ...asset,
        url: playbackUrl,
        thumbnailUrl: thumbnailUrl || playbackUrl,
      },
    });
  } catch (error: any) {
    console.error('[Media API GET Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to retrieve media asset' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = params;
    if (!id) {
      return NextResponse.json({ error: 'Missing media asset ID' }, { status: 400 });
    }

    // Find asset within this workspace
    const asset = await prisma.mediaAsset.findFirst({
      where: {
        id,
        workspaceId: session.workspaceId,
      },
      include: {
        posts: {
          where: { status: 'SCHEDULED' },
          select: { id: true, title: true, scheduledFor: true },
        },
      },
    });

    if (!asset) {
      return NextResponse.json({ error: 'Media asset not found' }, { status: 404 });
    }

    // Safety guard: prevent deleting an asset that is attached to a pending scheduled post
    if (asset.posts && asset.posts.length > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete media asset because it is attached to ${asset.posts.length} pending scheduled post(s). Please reschedule or remove the media from those posts first.`,
          code: 'MEDIA_IN_USE',
        },
        { status: 400 }
      );
    }

    // Attempt deletion from Cloudflare R2
    const objectKey = asset.filename || asset.url;
    if (objectKey) {
      try {
        const bucket = getR2Bucket();
        if (bucket && typeof bucket.delete === 'function') {
          await bucket.delete(objectKey);
        } else {
          const s3Client = getR2Client();
          await s3Client.send(
            new DeleteObjectCommand({
              Bucket: getR2BucketName(),
              Key: objectKey,
            })
          );
        }
      } catch (storageErr) {
        console.warn('[Media Deletion R2 Warning] Could not remove object from R2:', storageErr);
        // We continue so the database reference doesn't remain orphaned
      }
    }

    // Delete record from PostgreSQL
    await prisma.mediaAsset.delete({
      where: { id },
    });

    return NextResponse.json({
      success: true,
      message: 'Media asset deleted successfully',
    });
  } catch (error: any) {
    console.error('[Media API DELETE Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to delete media asset' },
      { status: 500 }
    );
  }
}
