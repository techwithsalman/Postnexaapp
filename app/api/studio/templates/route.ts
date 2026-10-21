import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { SYSTEM_STUDIO_TEMPLATES } from '@/lib/studio/templates-data';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category')?.trim();
    const niche = searchParams.get('niche')?.trim();
    const search = searchParams.get('search')?.trim().toLowerCase();

    // 1. Fetch any workspace-specific custom templates saved by user
    let customDbTemplates: any[] = [];
    try {
      customDbTemplates = await prisma.designTemplate.findMany({
        where: {
          OR: [
            { workspaceId: session.workspaceId },
            { isSystem: true },
          ],
        },
        orderBy: { sortOrder: 'asc' },
      });
    } catch {
      // If table not yet queried or empty, customDbTemplates stays empty
      customDbTemplates = [];
    }

    // 2. Merge system definitions with DB templates (deduplicating by id)
    const allTemplates = [...SYSTEM_STUDIO_TEMPLATES];
    for (const dt of customDbTemplates) {
      if (!allTemplates.some((t) => t.id === dt.id)) {
        allTemplates.push({
          id: dt.id,
          title: dt.title,
          description: dt.description || '',
          category: dt.category as any,
          niche: dt.niche as any,
          width: dt.width,
          height: dt.height,
          thumbnailUrl: dt.thumbnailUrl,
          canvasData: typeof dt.canvasData === 'string' ? JSON.parse(dt.canvasData) : dt.canvasData,
          tags: dt.tags ? dt.tags.split(',').map((s: string) => s.trim()) : [],
        });
      }
    }

    // 3. Apply filters
    let filtered = allTemplates;

    if (category && category !== 'ALL') {
      filtered = filtered.filter((t) => t.category === category);
    }

    if (niche && niche !== 'ALL') {
      filtered = filtered.filter((t) => t.niche === niche);
    }

    if (search) {
      filtered = filtered.filter(
        (t) =>
          t.title.toLowerCase().includes(search) ||
          t.description.toLowerCase().includes(search) ||
          t.tags.some((tag) => tag.toLowerCase().includes(search))
      );
    }

    return NextResponse.json({
      success: true,
      templates: filtered,
      count: filtered.length,
    });
  } catch (error: any) {
    console.error('[Studio Templates GET Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch templates' },
      { status: 500 }
    );
  }
}
