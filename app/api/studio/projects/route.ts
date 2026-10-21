import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const VALID_CATEGORIES = [
  'INSTAGRAM_POST',
  'INSTAGRAM_STORY',
  'INSTAGRAM_PORTRAIT',
  'FACEBOOK_POST',
  'TIKTOK_COVER',
  'YOUTUBE_THUMBNAIL',
  'LINKEDIN_POST',
  'PINTEREST_PIN',
  'CUSTOM',
];

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search')?.trim();
    const category = searchParams.get('category')?.trim();
    const isArchived = searchParams.get('archived') === 'true';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '24', 10)));
    const skip = (page - 1) * limit;

    const where: any = {
      workspaceId: session.workspaceId,
      isArchived,
    };

    if (category && category !== 'ALL' && VALID_CATEGORIES.includes(category)) {
      where.category = category;
    }

    if (search) {
      where.title = {
        contains: search,
        mode: 'insensitive',
      };
    }

    const [projects, total] = await Promise.all([
      prisma.designProject.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          title: true,
          category: true,
          width: true,
          height: true,
          thumbnailUrl: true,
          exportedMediaAssetId: true,
          version: true,
          isArchived: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.designProject.count({ where }),
    ]);

    return NextResponse.json({
      success: true,
      projects,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error: any) {
    console.error('[Studio Projects GET Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch design projects' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 100) : 'Untitled Design';
    const category = VALID_CATEGORIES.includes(body.category) ? body.category : 'INSTAGRAM_POST';
    
    // Validate dimension bounds
    const width = Number.isInteger(body.width) && body.width >= 100 && body.width <= 4000 ? body.width : 1080;
    const height = Number.isInteger(body.height) && body.height >= 100 && body.height <= 4000 ? body.height : 1080;

    let canvasData = body.canvasData;
    if (typeof canvasData !== 'string' || !canvasData.trim()) {
      // Default initial canvas with standard background
      canvasData = JSON.stringify({
        version: '5.3.0',
        objects: [
          {
            type: 'rect',
            version: '5.3.0',
            left: 0,
            top: 0,
            width,
            height,
            fill: '#FFFFFF',
            selectable: false,
            name: 'background-canvas',
          },
        ],
        background: '#FFFFFF',
      });
    }

    const project = await prisma.designProject.create({
      data: {
        workspaceId: session.workspaceId,
        userId: session.userId,
        title,
        category,
        width,
        height,
        canvasData,
        thumbnailUrl: body.thumbnailUrl || null,
        brandKitId: body.brandKitId || null,
        templateId: body.templateId || null,
      },
      select: {
        id: true,
        title: true,
        category: true,
        width: true,
        height: true,
        canvasData: true,
        thumbnailUrl: true,
        version: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({ success: true, project }, { status: 201 });
  } catch (error: any) {
    console.error('[Studio Projects POST Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to create design project' },
      { status: 500 }
    );
  }
}
