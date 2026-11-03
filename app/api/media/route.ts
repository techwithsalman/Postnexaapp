import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { getR2Client, getR2Bucket, getR2BucketName } from '@/lib/storage/r2';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search')?.trim();
    const type = searchParams.get('type')?.trim().toLowerCase() || 'all';
    const sortBy = searchParams.get('sortBy')?.trim().toLowerCase() || 'newest';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '24', 10)));
    const skip = (page - 1) * limit;

    const where: any = {
      workspaceId: session.workspaceId,
      NOT: {
        url: {
          startsWith: 'archived',
        },
      },
    };

    if (type === 'image') {
      where.mimeType = {
        startsWith: 'image/',
      };
    } else if (type === 'video') {
      where.mimeType = {
        startsWith: 'video/',
      };
    }

    if (search) {
      where.originalName = {
        contains: search,
        mode: 'insensitive',
      };
    }

    let orderBy: any = { createdAt: 'desc' };
    if (sortBy === 'oldest') {
      orderBy = { createdAt: 'asc' };
    } else if (sortBy === 'size') {
      orderBy = { size: 'desc' };
    }

    const [assets, total, stats] = await Promise.all([
      prisma.mediaAsset.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        select: {
          id: true,
          filename: true,
          originalName: true,
          mimeType: true,
          size: true,
          url: true,
          thumbnailUrl: true,
          width: true,
          height: true,
          duration: true,
          createdAt: true,
          _count: {
            select: { posts: true },
          },
        },
      }),
      prisma.mediaAsset.count({ where }),
      prisma.mediaAsset.aggregate({
        where: {
          workspaceId: session.workspaceId,
          NOT: {
            url: {
              startsWith: 'archived',
            },
          },
        },
        _sum: { size: true },
        _count: { id: true },
      }),
    ]);

    // Format media asset URLs so client can always view/scrub them directly
    const formattedAssets = assets.map((a) => {
      let playbackUrl = a.thumbnailUrl || a.url;
      // If URL is just an R2 key or relative path, route through edge media proxy
      if (playbackUrl && !playbackUrl.startsWith('http://') && !playbackUrl.startsWith('https://')) {
        const cleanKey = playbackUrl.replace(/^\/+/, '');
        playbackUrl = `/api/media/${cleanKey.split('/').map(encodeURIComponent).join('/')}`;
      }
      return {
        ...a,
        displayUrl: playbackUrl,
        postsCount: a._count.posts,
      };
    });

    return NextResponse.json({
      success: true,
      media: formattedAssets,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      stats: {
        totalAssets: stats._count.id || 0,
        totalBytes: stats._sum.size || 0,
      },
    });
  } catch (error: any) {
    console.error('[Media API GET Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch media assets' },
      { status: 500 }
    );
  }
}
