import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const HEX_COLOR_REGEX = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;

function sanitizeHex(color: string | undefined, fallback: string): string {
  if (!color || typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  return HEX_COLOR_REGEX.test(trimmed) ? trimmed : fallback;
}

export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let brandKit = await prisma.brandKit.findFirst({
      where: {
        workspaceId: session.workspaceId,
        isDefault: true,
      },
    });

    if (!brandKit) {
      // Lazy initialization: create a default BrandKit for the workspace
      brandKit = await prisma.brandKit.create({
        data: {
          workspaceId: session.workspaceId,
          name: 'Default Brand',
          primaryColor: '#F16A21',
          secondaryColor: '#1E293B',
          accentColor: '#FFCE38',
          backgroundColor: '#FFFFFF',
          fontHeading: 'Inter',
          fontBody: 'Inter',
          isDefault: true,
        },
      });
    }

    return NextResponse.json({ success: true, brandKit });
  } catch (error: any) {
    console.error('[Studio Brand Kit GET Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch brand kit' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));

    let brandKit = await prisma.brandKit.findFirst({
      where: {
        workspaceId: session.workspaceId,
        isDefault: true,
      },
    });

    const updateData = {
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : 'Default Brand',
      primaryColor: sanitizeHex(body.primaryColor, '#F16A21'),
      secondaryColor: sanitizeHex(body.secondaryColor, '#1E293B'),
      accentColor: sanitizeHex(body.accentColor, '#FFCE38'),
      backgroundColor: sanitizeHex(body.backgroundColor, '#FFFFFF'),
      fontHeading: typeof body.fontHeading === 'string' && body.fontHeading.trim() ? body.fontHeading.trim() : 'Inter',
      fontBody: typeof body.fontBody === 'string' && body.fontBody.trim() ? body.fontBody.trim() : 'Inter',
      logoUrl: typeof body.logoUrl === 'string' ? body.logoUrl : null,
      logoMediaAssetId: typeof body.logoMediaAssetId === 'string' ? body.logoMediaAssetId : null,
      tagline: typeof body.tagline === 'string' ? body.tagline.trim().slice(0, 150) : null,
      website: typeof body.website === 'string' ? body.website.trim().slice(0, 150) : null,
      handlesJson: typeof body.handlesJson === 'string' ? body.handlesJson : null,
    };

    if (brandKit) {
      brandKit = await prisma.brandKit.update({
        where: { id: brandKit.id },
        data: updateData,
      });
    } else {
      brandKit = await prisma.brandKit.create({
        data: {
          workspaceId: session.workspaceId,
          isDefault: true,
          ...updateData,
        },
      });
    }

    return NextResponse.json({ success: true, brandKit });
  } catch (error: any) {
    console.error('[Studio Brand Kit PUT Error]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to update brand kit' },
      { status: 500 }
    );
  }
}
