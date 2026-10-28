import { NextRequest } from 'next/server';
import { getR2Bucket, resolveMimeType } from '@/lib/storage/r2';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { key: string[] } }
) {
  try {
    const keyArray = params?.key || [];
    let objectKey = keyArray.join('/');

    if (!objectKey) {
      objectKey = req.nextUrl.searchParams.get('key') || '';
    }

    // Sanitize object key to prevent path traversal
    const cleanKey = decodeURIComponent(objectKey)
      .replace(/^\/+/, '')
      .replace(/\.\.\//g, '');

    if (!cleanKey) {
      return new Response('Missing media object key', { status: 400 });
    }

    const bucket = getR2Bucket();
    if (!bucket) {
      console.error('[Media Route] R2 bucket binding is not available');
      return new Response('Storage service unavailable', { status: 503 });
    }

    // Forward range headers for video scrubbing and chunked streaming
    const rangeHeader = req.headers.get('range');
    const options: any = {};
    if (rangeHeader) {
      const match = rangeHeader.match(/bytes=(\d+)-(\d+)?/);
      if (match) {
        const start = parseInt(match[1], 10);
        if (match[2]) {
          const end = parseInt(match[2], 10);
          options.range = { offset: start, length: end - start + 1 };
        } else {
          options.range = { offset: start };
        }
      } else {
        options.range = req.headers;
      }
    }

    const object = await bucket.get(cleanKey, options);

    if (!object) {
      return new Response('Media not found', { status: 404 });
    }

    // 304 Not Modified support
    if (!('body' in object) || !object.body) {
      return new Response(null, {
        status: 304,
        headers: {
          etag: object.httpEtag,
          'cache-control': 'public, max-age=31536000, immutable',
        },
      });
    }

    const headers = new Headers();
    if (typeof object.writeHttpMetadata === 'function') {
      object.writeHttpMetadata(headers);
    }
    headers.set('etag', object.httpEtag);
    headers.set('cache-control', 'public, max-age=31536000, immutable');
    headers.set('accept-ranges', 'bytes');
    headers.set('access-control-allow-origin', '*');
    headers.set('access-control-allow-methods', 'GET, HEAD, OPTIONS');

    const mime = object.httpMetadata?.contentType || resolveMimeType(cleanKey);
    headers.set('content-type', mime);

    // Range response (HTTP 206 Partial Content) only when client explicitly sent a Range header
    if (rangeHeader && 'range' in object && (object as any).range) {
      const range = (object as any).range;
      headers.set(
        'content-range',
        `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`
      );
      headers.set('content-length', String(range.length));
      return new Response(object.body, { status: 206, headers });
    }

    headers.set('content-length', String(object.size));
    return new Response(object.body, { status: 200, headers });
  } catch (error: any) {
    console.error('[Media Route Error]:', error);
    return new Response(error?.message || 'Internal server error', { status: 500 });
  }
}

export async function HEAD(
  req: NextRequest,
  { params }: { params: { key: string[] } }
) {
  try {
    const keyArray = params?.key || [];
    let objectKey = keyArray.join('/');
    if (!objectKey) {
      objectKey = req.nextUrl.searchParams.get('key') || '';
    }
    const cleanKey = decodeURIComponent(objectKey)
      .replace(/^\/+/, '')
      .replace(/\.\.\//g, '');
    if (!cleanKey) return new Response('Missing key', { status: 400 });

    const bucket = getR2Bucket();
    if (!bucket) return new Response('Storage service unavailable', { status: 503 });

    const object = await bucket.head(cleanKey);
    if (!object) return new Response('Not found', { status: 404 });

    const headers = new Headers();
    if (typeof object.writeHttpMetadata === 'function') {
      object.writeHttpMetadata(headers);
    }
    headers.set('etag', object.httpEtag);
    headers.set('cache-control', 'public, max-age=31536000, immutable');
    headers.set('accept-ranges', 'bytes');
    headers.set('access-control-allow-origin', '*');
    headers.set('content-length', String(object.size));
    headers.set('content-type', object.httpMetadata?.contentType || resolveMimeType(cleanKey));

    return new Response(null, { status: 200, headers });
  } catch (err: any) {
    return new Response(err?.message || 'Error', { status: 500 });
  }
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD, OPTIONS',
      'access-control-allow-headers': '*',
      'access-control-max-age': '86400',
    },
  });
}
