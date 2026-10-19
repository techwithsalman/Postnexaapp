import assert from 'assert';
import { calculateTikTokChunks, TikTokAdapter } from '../integrations/tiktok';
import { isRetryablePublishError } from '../lib/queue/publisher';
import { PublishPayload } from '../integrations/types';

async function runTests() {
  console.log('=== Starting TikTok Chunk Size & Upload Specification Tests ===\n');

  // =========================================================================
  // Section 1: calculateTikTokChunks Boundary & Specification Tests
  // =========================================================================
  console.log('Section 1: Testing calculateTikTokChunks Boundary Cases...');

  const MB = 1024 * 1024;

  // 1.1 Zero or negative size
  const zero = calculateTikTokChunks(0);
  assert.strictEqual(zero.chunkSize, 0);
  assert.strictEqual(zero.totalChunkCount, 1);
  console.log('  ✔ 0 bytes: chunkSize=0, totalChunkCount=1');

  // 1.2 Small video (< 5 MB) - TikTok requires uploading as a whole in 1 chunk
  const small4MB = 4 * MB;
  const res4MB = calculateTikTokChunks(small4MB);
  assert.strictEqual(res4MB.chunkSize, small4MB, 'Under 5 MB must have chunk_size === video_size');
  assert.strictEqual(res4MB.totalChunkCount, 1, 'Under 5 MB must have total_chunk_count === 1');
  console.log('  ✔ 4 MB (< 5 MB): chunkSize=4MB, totalChunkCount=1');

  // 1.3 5 MB to 10 MB range
  const size8MB = 8 * MB;
  const res8MB = calculateTikTokChunks(size8MB);
  assert.strictEqual(res8MB.chunkSize, size8MB, 'Single chunk requires chunk_size === video_size');
  assert.strictEqual(res8MB.totalChunkCount, 1);
  console.log('  ✔ 8 MB: chunkSize=8MB, totalChunkCount=1');

  // 1.4 Boundary right around 10 MB
  const size9_9MB = Math.floor(9.9 * MB);
  const res9_9MB = calculateTikTokChunks(size9_9MB);
  assert.strictEqual(res9_9MB.chunkSize, size9_9MB);
  assert.strictEqual(res9_9MB.totalChunkCount, 1);

  const size10MB = 10 * MB;
  const res10MB = calculateTikTokChunks(size10MB);
  assert.strictEqual(res10MB.chunkSize, size10MB);
  assert.strictEqual(res10MB.totalChunkCount, 1);
  console.log('  ✔ 9.9 MB & 10.0 MB: chunkSize=video_size, totalChunkCount=1');

  // 1.5 The Production Affected Video: 10.86 MB (11,387,535 bytes)
  const sizeAffected = 11387535;
  const resAffected = calculateTikTokChunks(sizeAffected);
  assert.strictEqual(resAffected.chunkSize, sizeAffected, '10.86 MB must have chunk_size === video_size');
  assert.strictEqual(resAffected.totalChunkCount, 1, '10.86 MB must have total_chunk_count === 1');
  console.log('  ✔ 10.86 MB (Production Bug Video): chunkSize=11387535, totalChunkCount=1 (FIXED)');

  // 1.6 Boundary just below 20 MB (19.9 MB)
  const size19_9MB = Math.floor(19.9 * MB);
  const res19_9MB = calculateTikTokChunks(size19_9MB);
  assert.strictEqual(res19_9MB.chunkSize, size19_9MB);
  assert.strictEqual(res19_9MB.totalChunkCount, 1);
  console.log('  ✔ 19.9 MB: chunkSize=19.9MB, totalChunkCount=1');

  // 1.7 Boundary at exactly 20 MB -> starts multi-chunk (2 chunks of 10 MB)
  const size20MB = 20 * MB;
  const res20MB = calculateTikTokChunks(size20MB);
  assert.strictEqual(res20MB.chunkSize, 10 * MB, '20 MB chunk size must be 10 MB');
  assert.strictEqual(res20MB.totalChunkCount, 2, '20 MB total chunks must be 2');
  assert.strictEqual(res20MB.totalChunkCount, Math.floor(size20MB / res20MB.chunkSize));
  console.log('  ✔ 20.0 MB boundary: chunkSize=10MB, totalChunkCount=2');

  // 1.8 20.86 MB (21,873,348 bytes) -> 2 chunks
  const size20_86MB = 21873348;
  const res20_86MB = calculateTikTokChunks(size20_86MB);
  assert.strictEqual(res20_86MB.chunkSize, 10 * MB);
  assert.strictEqual(res20_86MB.totalChunkCount, 2);
  assert.strictEqual(res20_86MB.totalChunkCount, Math.floor(size20_86MB / res20_86MB.chunkSize));
  console.log('  ✔ 20.86 MB: chunkSize=10MB, totalChunkCount=2');

  // 1.9 25 MB -> 2 chunks (Chunk 1 = 10 MB, Chunk 2 absorbs 15 MB)
  const size25MB = 25 * MB;
  const res25MB = calculateTikTokChunks(size25MB);
  assert.strictEqual(res25MB.chunkSize, 10 * MB);
  assert.strictEqual(res25MB.totalChunkCount, 2);
  const lastChunk25MB = size25MB - (res25MB.totalChunkCount - 1) * res25MB.chunkSize;
  assert.strictEqual(lastChunk25MB, 15 * MB);
  assert.ok(lastChunk25MB <= 128 * MB, 'Last chunk remainder must be <= 128 MB');
  console.log('  ✔ 25 MB: chunkSize=10MB, totalChunkCount=2, finalChunk=15MB');

  // 1.10 65 MB -> 6 chunks (Chunks 1-5 = 10 MB, Chunk 6 = 15 MB)
  const size65MB = 65 * MB;
  const res65MB = calculateTikTokChunks(size65MB);
  assert.strictEqual(res65MB.chunkSize, 10 * MB);
  assert.strictEqual(res65MB.totalChunkCount, 6);
  assert.strictEqual(res65MB.totalChunkCount, Math.floor(size65MB / res65MB.chunkSize));
  console.log('  ✔ 65 MB: chunkSize=10MB, totalChunkCount=6');

  // 1.11 Very large video (e.g. 500 MB)
  const size500MB = 500 * MB;
  const res500MB = calculateTikTokChunks(size500MB);
  assert.strictEqual(res500MB.chunkSize, 10 * MB);
  assert.strictEqual(res500MB.totalChunkCount, 50);
  assert.ok(res500MB.totalChunkCount <= 1000, 'Must not exceed 1000 chunks');
  console.log('  ✔ 500 MB: chunkSize=10MB, totalChunkCount=50');

  // =========================================================================
  // Section 2: End-to-End Adapter Video Init & PUT Upload Loop Tests
  // =========================================================================
  console.log('\nSection 2: Testing Adapter Publishing & Binary Upload with HTTP 206...');

  const adapter = new TikTokAdapter();
  const originalFetch = global.fetch;

  // 2.1 Publishing 10.86 MB video -> verifies single chunk init & single PUT
  let capturedInitPayload: any = null;
  const capturedPutRequests: Array<{ url: string; range: string; length: string; status: number }> = [];

  (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = url.toString();

    // R2 mock download
    if (urlStr.includes('r2.cloudflarestorage.com') || urlStr.includes('storage.postnexa.world')) {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-length': String(sizeAffected) }),
        arrayBuffer: async () => new Uint8Array(sizeAffected).buffer,
      } as any;
    }

    // TikTok creator info
    if (urlStr.includes('/creator_info/query/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: { creator_username: 'postnexa_creator', privacy_level_options: ['SELF_ONLY', 'PUBLIC_TO_EVERYONE'] },
          error: { code: 'ok' },
        }),
      } as any;
    }

    // TikTok video init
    if (urlStr.includes('/v2/post/publish/video/init/')) {
      capturedInitPayload = JSON.parse(init?.body as string);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            publish_id: 'pub_test_10_86mb_id',
            upload_url: 'https://upload.tiktok.com/v/chunk_upload_10_86mb',
          },
          error: { code: 'ok' },
        }),
      } as any;
    }

    // TikTok binary PUT upload
    if (urlStr.includes('upload.tiktok.com')) {
      const headers = (init?.headers || {}) as Record<string, string>;
      capturedPutRequests.push({
        url: urlStr,
        range: headers['Content-Range'],
        length: headers['Content-Length'],
        status: 201,
      });
      return {
        ok: true,
        status: 201,
        text: async () => '',
      } as any;
    }

    // TikTok status poll
    if (urlStr.includes('/v2/post/publish/status/fetch/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            status: 'PUBLISH_COMPLETE',
            public_post_id: 'v_prod_success_1086',
          },
          error: { code: 'ok' },
        }),
      } as any;
    }

    return originalFetch(url, init);
  };

  try {
    const payload10_86: PublishPayload = {
      caption: 'Monday test 10.86MB #postnexa',
      mediaUrl: 'https://storage.postnexa.world/workspaces/ws1/video-10_86mb.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PUBLIC',
      accessToken: 'act.test_token_valid',
      platformAccountId: 'acc_tt_1086',
      isMock: false,
    };

    const resPublish = await adapter.publishPost(payload10_86);
    assert.strictEqual(resPublish.success, true, 'Publish must succeed for 10.86 MB video');
    assert.strictEqual(resPublish.status, 'PUBLISHED');

    // Verify init payload sent to TikTok
    assert.ok(capturedInitPayload, 'Must have called video/init');
    assert.strictEqual(capturedInitPayload.source_info.source, 'FILE_UPLOAD');
    assert.strictEqual(capturedInitPayload.source_info.video_size, 11387535);
    assert.strictEqual(capturedInitPayload.source_info.chunk_size, 11387535, 'chunk_size MUST equal video_size');
    assert.strictEqual(capturedInitPayload.source_info.total_chunk_count, 1, 'total_chunk_count MUST be 1');

    // Verify PUT request
    assert.strictEqual(capturedPutRequests.length, 1);
    assert.strictEqual(capturedPutRequests[0].range, `bytes 0-${11387535 - 1}/11387535`);
    assert.strictEqual(capturedPutRequests[0].length, '11387535');
    console.log('  ✔ 10.86 MB End-to-End: Sent correct chunk_size=video_size, single chunk PUT succeeded.');

    // 2.2 Multi-chunk upload with HTTP 206 Partial Content support
    capturedInitPayload = null;
    capturedPutRequests.length = 0;
    const multiSize = 25 * MB;

    (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();

      if (urlStr.includes('storage.postnexa.world')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-length': String(multiSize) }),
          arrayBuffer: async () => new Uint8Array(multiSize).buffer,
        } as any;
      }
      if (urlStr.includes('/creator_info/query/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { creator_username: 'postnexa_creator', privacy_level_options: ['SELF_ONLY'] },
            error: { code: 'ok' },
          }),
        } as any;
      }
      if (urlStr.includes('/v2/post/publish/video/init/')) {
        capturedInitPayload = JSON.parse(init?.body as string);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              publish_id: 'pub_test_multi_id',
              upload_url: 'https://upload.tiktok.com/v/chunk_upload_multi',
            },
            error: { code: 'ok' },
          }),
        } as any;
      }
      if (urlStr.includes('upload.tiktok.com')) {
        const headers = (init?.headers || {}) as Record<string, string>;
        const chunkIndex = capturedPutRequests.length;
        // Intermediate chunk returns 206 (Partial Content); final chunk returns 201 (Created)
        const returnedStatus = chunkIndex === 0 ? 206 : 201;
        capturedPutRequests.push({
          url: urlStr,
          range: headers['Content-Range'],
          length: headers['Content-Length'],
          status: returnedStatus,
        });
        return {
          ok: true,
          status: returnedStatus,
          text: async () => '',
        } as any;
      }
      if (urlStr.includes('/v2/post/publish/status/fetch/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { status: 'PUBLISH_COMPLETE', public_post_id: 'v_multi_success' },
            error: { code: 'ok' },
          }),
        } as any;
      }
      return originalFetch(url, init);
    };

    const payloadMulti: PublishPayload = {
      caption: 'Multi-chunk 25MB video test',
      mediaUrl: 'https://storage.postnexa.world/workspaces/ws1/video-25mb.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PRIVATE',
      accessToken: 'act.test_token_valid',
      platformAccountId: 'acc_tt_multi',
      isMock: false,
    };

    const resMulti = await adapter.publishPost(payloadMulti);
    assert.strictEqual(resMulti.success, true, 'Multi-chunk publish must succeed');
    assert.strictEqual(capturedInitPayload.source_info.total_chunk_count, 2);
    assert.strictEqual(capturedInitPayload.source_info.chunk_size, 10 * MB);
    assert.strictEqual(capturedPutRequests.length, 2);
    // Chunk 0 returned HTTP 206
    assert.strictEqual(capturedPutRequests[0].status, 206);
    assert.strictEqual(capturedPutRequests[0].range, `bytes 0-${10 * MB - 1}/${multiSize}`);
    // Chunk 1 returned HTTP 201
    assert.strictEqual(capturedPutRequests[1].status, 201);
    assert.strictEqual(capturedPutRequests[1].range, `bytes ${10 * MB}-${multiSize - 1}/${multiSize}`);
    console.log('  ✔ Multi-chunk End-to-End: Accepted HTTP 206 for intermediate chunk and 201 for final chunk.');
  } finally {
    global.fetch = originalFetch;
  }

  // =========================================================================
  // Section 3: Error Classification & Retry Policy (isRetryablePublishError)
  // =========================================================================
  console.log('\nSection 3: Testing isRetryablePublishError for invalid_params & chunk size...');

  // 3.1 TikTok invalid_params error must be fatal non-retryable
  const isRetry1 = isRetryablePublishError('invalid_params', 'The chunk size is invalid');
  assert.strictEqual(isRetry1, false, 'invalid_params + chunk size must NOT be retryable');
  console.log('  ✔ "invalid_params: The chunk size is invalid" -> NON-RETRYABLE (false)');

  const isRetry2 = isRetryablePublishError('INVALID_PARAMS', 'Invalid request body parameter');
  assert.strictEqual(isRetry2, false, 'INVALID_PARAMS code must NOT be retryable');
  console.log('  ✔ "INVALID_PARAMS" code -> NON-RETRYABLE (false)');

  const isRetry3 = isRetryablePublishError('TIKTOK_PUBLISH_INIT_FAILED', 'TikTok Error [Step: Video Init] (Code: invalid_params, HTTP 400): The chunk size is invalid');
  assert.strictEqual(isRetry3, false, 'Diagnostic TikTok init message with invalid chunk size must NOT be retryable');
  console.log('  ✔ Wrapped TikTok init error with chunk size message -> NON-RETRYABLE (false)');

  const isRetry4 = isRetryablePublishError('CHUNK_SIZE', 'chunk_size is required');
  assert.strictEqual(isRetry4, false);
  console.log('  ✔ "CHUNK_SIZE" code -> NON-RETRYABLE (false)');

  // 3.2 Transient errors must still be retryable
  const isRetry5 = isRetryablePublishError('NETWORK_ERROR', 'fetch failed: ECONNRESET');
  assert.strictEqual(isRetry5, true, 'Network reset must remain retryable');

  const isRetry6 = isRetryablePublishError('RATE_LIMIT', 'User request limit reached');
  assert.strictEqual(isRetry6, true, 'Rate limit must remain retryable');

  const isRetry7 = isRetryablePublishError('SERVER_ERROR', 'TikTok 500 internal server error');
  assert.strictEqual(isRetry7, true, '500 Server error must remain retryable');
  console.log('  ✔ Transient errors (ECONNRESET, RATE_LIMIT, 500) remain RETRYABLE (true)');

  console.log('\n=== ALL TIKTOK CHUNK SIZE & SPECIFICATION TESTS PASSED! ===');
}

runTests().catch((err) => {
  console.error('\n❌ Test failed with error:', err);
  process.exit(1);
});
