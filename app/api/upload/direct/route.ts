import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getR2Bucket, resolveMimeType, verifyR2ObjectWorkspaceOwnership } from '@/lib/storage/r2';
import { EntitlementError, assertCanUploadFile } from '@/lib/billing';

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

    if (size > 0) {
      await assertCanUploadFile(session.workspaceId, size);
    }

    const bytes = await req.arrayBuffer();
    if (!bytes || bytes.byteLength === 0) {
      return NextResponse.json({ error: 'No upload body provided' }, { status: 400 });
    }

    const rawMime = req.headers.get('content-type') || 'application/octet-stream';
    const normalizedMime = resolveMimeType(objectKey, rawMime);

    await bucket.put(objectKey, bytes, {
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
    if (error instanceof EntitlementError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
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
