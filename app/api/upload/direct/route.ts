import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getR2Bucket, resolveMimeType, verifyR2ObjectWorkspaceOwnership } from '@/lib/storage/r2';

export const dynamic = 'force-dynamic';

export async function PUT(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session || !session.workspaceId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const objectKey = req.nextUrl.searchParams.get('key');
    if (!objectKey) {
      return NextResponse.json({ error: 'Missing object key parameter' }, { status: 400 });
    }

    // Verify workspace tenant isolation
    if (!verifyR2ObjectWorkspaceOwnership(objectKey, session.workspaceId)) {
      return NextResponse.json(
        { error: 'Unauthorized cross-client access to object key' },
        { status: 403 }
      );
    }

    const bucket = getR2Bucket();
    if (!bucket) {
      return NextResponse.json(
        { error: 'R2 bucket storage binding is not configured' },
        { status: 503 }
      );
    }

    const contentLength = req.headers.get('content-length');
    const size = contentLength ? parseInt(contentLength, 10) : 0;
    if (size > 500 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'File exceeds 500MB upload limit' },
        { status: 413 }
      );
    }

    const bodyStream = req.body;
    if (!bodyStream) {
      return NextResponse.json({ error: 'No upload body stream provided' }, { status: 400 });
    }

    const rawMime = req.headers.get('content-type') || 'application/octet-stream';
    const normalizedMime = resolveMimeType(objectKey, rawMime);

    // Direct zero-memory streaming to Cloudflare R2 bucket binding
    await bucket.put(objectKey, bodyStream, {
      httpMetadata: {
        contentType: normalizedMime,
      },
      customMetadata: {
        workspaceId: session.workspaceId,
      },
    });

    return NextResponse.json({
      success: true,
      objectKey,
    });
  } catch (error: any) {
    console.error('[Direct Upload Error]:', error);
    return NextResponse.json({ error: error?.message || 'Upload failed' }, { status: 500 });
  }
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'PUT, OPTIONS',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Max-Age': '86400',
    },
  });
}
