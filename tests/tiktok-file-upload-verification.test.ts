import assert from 'assert';
import { TikTokAdapter } from '../integrations/tiktok';
import { isRetryablePublishError } from '../lib/queue/publisher';

async function runFileUploadVerificationTests() {
  console.log('================================================================');
  console.log('   POSTNEXA TIKTOK FILE_UPLOAD & R2 DIRECT STREAM TEST SUITE    ');
  console.log('================================================================\n');

  const adapter = new TikTokAdapter();
  const originalFetch = global.fetch;

  // Track TikTok API interactions
  let videoInitPayload: any = null;
  let putUploadCalls: Array<{ url: string; headers: any; bodyLength: number }> = [];

  // Helper to install mock fetch
  function setupMockFetch(videoSize = 1024, initPublishId = 'v_pub_file_upload_test_999') {
    videoInitPayload = null;
    putUploadCalls = [];

    (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();

      // Mock Creator Info query
      if (urlStr.includes('/creator_info/query/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              creator_username: 'postnexa',
              privacy_level_options: ['SELF_ONLY'],
              maxVideoPostDurationSec: 600,
            },
            error: { code: 'ok' },
          }),
        } as any;
      }

      // Mock Video Init endpoint
      if (urlStr.includes('/video/init/')) {
        videoInitPayload = JSON.parse(init?.body as string || '{}');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              publish_id: initPublishId,
              upload_url: 'https://upload.tiktokapis.com/binary/upload_session_xyz',
            },
            error: { code: 'ok' },
          }),
        } as any;
      }

      // Mock Binary PUT upload endpoint
      if (urlStr.includes('upload.tiktokapis.com/binary/')) {
        const headers = init?.headers as Record<string, string>;
        const bodyBuf = init?.body as Uint8Array;
        putUploadCalls.push({
          url: urlStr,
          headers,
          bodyLength: bodyBuf?.length || 0,
        });
        return {
          ok: true,
          status: 200,
          text: async () => 'OK',
        } as any;
      }

      // Mock Status check endpoint
      if (urlStr.includes('/status/fetch/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              status: 'SUCCESS',
              public_post_id: 'tt_item_live_123456789',
            },
            error: { code: 'ok' },
          }),
        } as any;
      }

      // Mock remote video media fetch
      if (urlStr.includes('/workspaces/') || urlStr.includes('.mp4')) {
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new Uint8Array(videoSize).buffer,
        } as any;
      }

      return originalFetch(url, init);
    };
  }

  try {
    // -------------------------------------------------------------
    // TEST 1: Small Video (<10MB) -> Single-Chunk FILE_UPLOAD Flow
    // -------------------------------------------------------------
    console.log('[Test 1] Testing Small Video FILE_UPLOAD flow (Single Chunk)...');
    setupMockFetch(2 * 1024 * 1024); // 2 MB video

    let persistedPublishId = '';
    const result1 = await adapter.publishPost({
      caption: 'Small test video for TikTok demo #demo',
      mediaUrl: 'https://app.postnexa.world/api/media/workspaces/ws1/videos/sample.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PRIVATE', // Maps to SELF_ONLY
      accessToken: 'dummy_token_123',
      platformAccountId: 'act_123',
      isMock: false,
      onPostInitialized: async (publishId: string) => {
        persistedPublishId = publishId;
      },
    });

    assert.strictEqual(result1.success, true, 'Publishing must succeed');
    assert.strictEqual(videoInitPayload?.source_info?.source, 'FILE_UPLOAD', 'Must use FILE_UPLOAD (never PULL_FROM_URL)');
    assert.strictEqual(videoInitPayload?.source_info?.video_size, 2 * 1024 * 1024);
    assert.strictEqual(videoInitPayload?.source_info?.chunk_size, 2 * 1024 * 1024);
    assert.strictEqual(videoInitPayload?.source_info?.total_chunk_count, 1);
    assert.strictEqual(videoInitPayload?.post_info?.privacy_level, 'SELF_ONLY', 'Must use SELF_ONLY privacy');
    assert.strictEqual(persistedPublishId, 'v_pub_file_upload_test_999', 'publish_id must be persisted before upload');

    assert.strictEqual(putUploadCalls.length, 1, 'Must execute exactly 1 binary PUT request');
    assert.strictEqual(putUploadCalls[0].headers['Content-Type'], 'video/mp4');
    assert.strictEqual(putUploadCalls[0].headers['Content-Range'], `bytes 0-${2 * 1024 * 1024 - 1}/${2 * 1024 * 1024}`);
    assert.strictEqual(putUploadCalls[0].bodyLength, 2 * 1024 * 1024);
    console.log('✔ Test 1 Passed: Small video correctly initialized and uploaded via single-chunk FILE_UPLOAD.\n');

    // -------------------------------------------------------------
    // TEST 2: Large Video (>10MB) -> Multi-Chunk FILE_UPLOAD Flow
    // -------------------------------------------------------------
    console.log('[Test 2] Testing Large Video FILE_UPLOAD flow (Multi-Chunk chunking)...');
    const largeSize = 25 * 1024 * 1024; // 25 MB video
    setupMockFetch(largeSize);

    const result2 = await adapter.publishPost({
      caption: 'Large 25MB video #demo',
      mediaUrl: 'https://app.postnexa.world/api/media/workspaces/ws1/videos/large.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PRIVATE',
      accessToken: 'dummy_token_123',
      platformAccountId: 'act_123',
      isMock: false,
    });

    assert.strictEqual(result2.success, true, 'Large video publish must succeed');
    assert.strictEqual(videoInitPayload?.source_info?.source, 'FILE_UPLOAD');
    assert.strictEqual(videoInitPayload?.source_info?.video_size, largeSize);
    assert.strictEqual(videoInitPayload?.source_info?.chunk_size, 10 * 1024 * 1024); // 10MB chunk size
    assert.strictEqual(videoInitPayload?.source_info?.total_chunk_count, 2); // Math.floor(25 / 10) = 2 chunks

    assert.strictEqual(putUploadCalls.length, 2, 'Must execute exactly 2 chunk PUT uploads');
    // Chunk 0: 0 to 10MB - 1
    assert.strictEqual(putUploadCalls[0].headers['Content-Range'], `bytes 0-${10 * 1024 * 1024 - 1}/${largeSize}`);
    assert.strictEqual(putUploadCalls[0].bodyLength, 10 * 1024 * 1024);
    // Chunk 1 (final chunk absorbs remaining 15MB): 10MB to 25MB - 1
    assert.strictEqual(putUploadCalls[1].headers['Content-Range'], `bytes ${10 * 1024 * 1024}-${largeSize - 1}/${largeSize}`);
    assert.strictEqual(putUploadCalls[1].bodyLength, 15 * 1024 * 1024);
    console.log('✔ Test 2 Passed: Large video properly chunked and uploaded according to TikTok specs.\n');

    // -------------------------------------------------------------
    // TEST 3: Media Buffer Missing -> Fail Cleanly Without PULL_FROM_URL
    // -------------------------------------------------------------
    console.log('[Test 3] Testing Missing Media Buffer Handling (No PULL_FROM_URL fallback)...');
    videoInitPayload = null;
    putUploadCalls = [];
    (global as any).fetch = async (url: string | URL | Request) => {
      const urlStr = url.toString();
      if (urlStr.includes('/creator_info/query/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { creator_username: 'postnexa', privacy_level_options: ['SELF_ONLY'] },
            error: { code: 'ok' },
          }),
        } as any;
      }
      // Simulate media file download failure
      if (urlStr.includes('/media/')) {
        return { ok: false, status: 404 } as any;
      }
      return originalFetch(url);
    };

    const result3 = await adapter.publishPost({
      caption: 'Missing file post',
      mediaUrl: 'https://app.postnexa.world/api/media/nonexistent.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PRIVATE',
      accessToken: 'dummy_token_123',
      platformAccountId: 'act_123',
      isMock: false,
    });

    assert.strictEqual(result3.success, false, 'Must fail when media buffer is missing');
    assert.strictEqual(result3.errorCode, 'TIKTOK_MEDIA_BUFFER_UNAVAILABLE');
    assert.strictEqual(videoInitPayload, null, 'Video init endpoint must NEVER be called if buffer is unavailable');
    console.log('✔ Test 3 Passed: Missing media fails cleanly without dangerous PULL_FROM_URL fallback.\n');

    // -------------------------------------------------------------
    // TEST 4: Non-Retryable Error Classification
    // -------------------------------------------------------------
    console.log('[Test 4] Testing Non-Retryable Error Classification in publisher.ts...');
    assert.strictEqual(
      isRetryablePublishError('URL_OWNERSHIP_UNVERIFIED', 'domain ownership is not verified'),
      false,
      'URL ownership unverified must be non-retryable'
    );
    assert.strictEqual(
      isRetryablePublishError('TIKTOK_PRIVACY_NOT_ALLOWED', 'privacy level is not permitted'),
      false,
      'Privacy not allowed must be non-retryable'
    );
    assert.strictEqual(
      isRetryablePublishError('TIKTOK_MEDIA_BUFFER_UNAVAILABLE', 'media buffer could not be loaded'),
      false,
      'Media buffer unavailable must be non-retryable'
    );
    assert.strictEqual(
      isRetryablePublishError('SERVER_ERROR', 'Connection reset by peer ECONNRESET'),
      true,
      'Network connection reset must remain retryable'
    );
    console.log('✔ Test 4 Passed: Configuration/domain errors fail fast; genuine network errors remain retryable.\n');

    // -------------------------------------------------------------
    // TEST 5: Idempotency & Zero Duplicate Uploads on Retry
    // -------------------------------------------------------------
    console.log('[Test 5] Testing Existing Publish ID Idempotency Guard...');
    setupMockFetch(1024);

    const result5 = await adapter.publishPost({
      caption: 'Retried post',
      mediaUrl: 'https://app.postnexa.world/api/media/sample.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PRIVATE',
      accessToken: 'dummy_token_123',
      platformAccountId: 'act_123',
      isMock: false,
      existingExternalPostId: 'v_pub_already_initialized_999', // Existing publish_id passed
    });

    assert.strictEqual(result5.success, true);
    assert.strictEqual(videoInitPayload, null, 'Video init must NOT be called when existingExternalPostId exists');
    assert.strictEqual(putUploadCalls.length, 0, 'Binary upload must NOT be called when existingExternalPostId exists');
    console.log('✔ Test 5 Passed: Existing publish ID queried directly without duplicate init or upload.\n');

  } finally {
    global.fetch = originalFetch;
  }

  console.log('================================================================');
  console.log('   ALL TIKTOK FILE_UPLOAD VERIFICATION TESTS PASSED (5/5)!      ');
  console.log('================================================================');
}

runFileUploadVerificationTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
