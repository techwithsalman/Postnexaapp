import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';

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
      return NextResponse.json({ error: 'Missing project ID' }, { status: 400 });
    }

    const project = await prisma.designProject.findFirst({
      where: {
        id,
        workspaceId: session.workspaceId,
      },
      include: {
        brandKit: true,
        template: {
          select: { id: true, title: true, category: true },
        },
      },
    });

    if (!project) {
      return NextResponse.json({ error: 'Design project not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, project });
  } catch (error: any) {
    console.error('[Studio Project GET [id] Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch design project' },
      { status: 500 }
    );
  }
}

export async function PATCH(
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
      return NextResponse.json({ error: 'Missing project ID' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));

    // Verify ownership in current workspace
    const existing = await prisma.designProject.findFirst({
      where: {
        id,
        workspaceId: session.workspaceId,
      },
      select: { id: true, version: true },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Design project not found' }, { status: 404 });
    }

    const updateData: any = {};

    if (typeof body.title === 'string' && body.title.trim()) {
      updateData.title = body.title.trim().slice(0, 100);
    }

    if (typeof body.canvasData === 'string' && body.canvasData.trim()) {
      updateData.canvasData = body.canvasData;
      updateData.version = { increment: 1 };
    }

    if (typeof body.thumbnailUrl === 'string') {
      updateData.thumbnailUrl = body.thumbnailUrl;
    }

    if (typeof body.exportedMediaAssetId === 'string' || body.exportedMediaAssetId === null) {
      updateData.exportedMediaAssetId = body.exportedMediaAssetId;
    }

    if (typeof body.isArchived === 'boolean') {
      updateData.isArchived = body.isArchived;
    }

    if (typeof body.brandKitId === 'string' || body.brandKitId === null) {
      updateData.brandKitId = body.brandKitId;
    }

    if (typeof body.width === 'number' && body.width >= 100 && body.width <= 4000) {
      updateData.width = body.width;
    }

    if (typeof body.height === 'number' && body.height >= 100 && body.height <= 4000) {
      updateData.height = body.height;
    }

    if (typeof body.category === 'string' && body.category.trim()) {
      updateData.category = body.category.trim();
    }

    const updated = await prisma.designProject.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        title: true,
        category: true,
        width: true,
        height: true,
        thumbnailUrl: true,
        version: true,
        isArchived: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({ success: true, project: updated });
  } catch (error: any) {
    console.error('[Studio Project PATCH [id] Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to update design project' },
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
      return NextResponse.json({ error: 'Missing project ID' }, { status: 400 });
    }

    const existing = await prisma.designProject.findFirst({
      where: {
        id,
        workspaceId: session.workspaceId,
      },
      select: { id: true },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Design project not found' }, { status: 404 });
    }

    await prisma.designProject.delete({
      where: { id },
    });

    return NextResponse.json({ success: true, message: 'Design project deleted successfully' });
  } catch (error: any) {
    console.error('[Studio Project DELETE [id] Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to delete design project' },
      { status: 500 }
    );
  }
}
