import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { isSuperAdminUser } from '@/lib/super-admin';
import { generateAiImage, getImageProviderStatus } from '@/lib/ai/image-generator';

export const dynamic = 'force-dynamic';

export async function GET() {
  const status = getImageProviderStatus();
  return NextResponse.json(status);
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isAdmin = await isSuperAdminUser(session.userId, session.email);
    if (!isAdmin) {
      return NextResponse.json(
        { error: 'AI Image Generation is restricted to administrators during preview.', code: 'ADMIN_ACCESS_REQUIRED' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { prompt } = body;

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 3) {
      return NextResponse.json({ error: 'Prompt is required.' }, { status: 400 });
    }

    // Call gated image generation
    const result = await generateAiImage({ prompt: prompt.trim() });
    if (!result.success) {
      return NextResponse.json({ error: result.error, code: 'GATED_OR_UNAVAILABLE' }, { status: 400 });
    }

    return NextResponse.json(result);
  } catch (err: any) {
    console.error('Image route error:', err);
    return NextResponse.json({ error: err.message || 'Image generation failed.' }, { status: 500 });
  }
}
