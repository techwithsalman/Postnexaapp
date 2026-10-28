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
    if (!contentLength || isNaN(size) || size <= 0) {
      return NextResponse.json(
        { error: 'A valid positive Content-Length header is required for streaming uploads' },
        { status: 400 }
      );
    }
    if (size > 100 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'File exceeds the 100 MB streaming upload limit supported by Cloudflare Worker' },
        { status: 413 }
      );
    }

    const bodyStream = req.body;
    if (!bodyStream) {
      return NextResponse.json({ error: 'No upload body stream provided' }, { status: 400 });
    }

    const rawMime = req.headers.get('content-type') || 'application/octet-stream';
    const normalizedMime = resolveMimeType(objectKey, rawMime);

    // Concurrently pipe body into FixedLengthStream and stream to Cloudflare R2
    // Strictly enforces that actual streamed bytes match declared size without swallowing errors
    if (typeof (globalThis as any).FixedLengthStream !== 'undefined') {
      const { readable, writable } = new (globalThis as any).FixedLengthStream(size);
      await Promise.all([
        bucket.put(objectKey, readable, {
          httpMetadata: {
            contentType: normalizedMime,
          },
          customMetadata: {
            workspaceId: session.workspaceId,
          },
        }),
        bodyStream.pipeTo(writable),
      ]);
    } else {
      // Fallback for non-Cloudflare environments (e.g. local dev / tests)
      await bucket.put(objectKey, bodyStream, {
        httpMetadata: {
          contentType: normalizedMime,
        },
        customMetadata: {
          workspaceId: session.workspaceId,
        },
      });
    }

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
