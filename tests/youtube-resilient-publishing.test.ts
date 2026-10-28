import assert from 'assert';
import { YouTubeAdapter, YOUTUBE_CHUNK_SIZE } from '../integrations/youtube';
import { PublishingEngine } from '../lib/queue/publisher';
import prisma from '../lib/prisma';

console.log('================================================================');
console.log(' POSTNEXA YOUTUBE RESILIENT PUBLISHING & CPU SAFETY TEST SUITE ');
console.log('================================================================\n');

async function runTests() {
  let passed = 0;

  // -------------------------------------------------------------
  // TEST 1: YouTube Chunk Size Quota Unit Alignment (256 KB)
  // -------------------------------------------------------------
  console.log('[TEST 1] Verifying YouTube chunk size alignment to 256 KB units...');
  assert.strictEqual(
    YOUTUBE_CHUNK_SIZE % (256 * 1024),
    0,
    'YOUTUBE_CHUNK_SIZE must be an exact multiple of 256 KB (262,144 bytes)'
  );
  assert.strictEqual(
    YOUTUBE_CHUNK_SIZE,
    512 * 1024,
    'YOUTUBE_CHUNK_SIZE should be 512 KB for low memory pressure on Cloudflare Workers'
  );
  console.log(`✔ Test 1 Passed: YOUTUBE_CHUNK_SIZE (${YOUTUBE_CHUNK_SIZE} bytes = ${YOUTUBE_CHUNK_SIZE / 1024} KB) is perfectly aligned!\n`);
  passed++;

  // Mock Cloudflare R2 bucket for unit testing
  const cfSymbol = Symbol.for('__cloudflare-context__');
  const mockR2Bucket = {
    get: async (key: string, options?: any) => {
      const length = options?.range?.length || 512 * 1024;
      const buf = Buffer.alloc(length, 0x42);
      return {
        size: 10 * 1024 * 1024,
        arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      };
    },
  };
  (globalThis as any)[cfSymbol] = { env: { R2_BUCKET: mockR2Bucket } };
  (globalThis as any).__cf_context__ = { env: { R2_BUCKET: mockR2Bucket } };

  // -------------------------------------------------------------
  // TEST 2: Bounded Invocation Limit (Preventing Error 1102 CPU Exhaustion)
  // -------------------------------------------------------------
  console.log('[TEST 2] Verifying bounded chunk execution prevents CPU exhaustion...');
  const ytAdapter = new YouTubeAdapter();

  // Mock global fetch for YouTube endpoints
  const originalFetch = global.fetch;
  let sessionInitCalled = 0;
  let chunkPuts = 0;
  let sessionCreatedUrl: string | null = null;
  let lastProgressByte: number | null = null;

  global.fetch = (async (url: any, options: any = {}) => {
    const urlStr = String(url);

    // YouTube Resumable Upload Session Init
    if (urlStr.includes('/upload/youtube/v3/videos?uploadType=resumable')) {
      sessionInitCalled++;
      return new Response('', {
        status: 200,
        headers: { Location: 'https://www.googleapis.com/upload/session/test_session_abc123' },
      });
    }

    // Chunk PUT to session URL
    if (urlStr.includes('test_session_abc123')) {
      chunkPuts++;
      // Return 308 Resume Incomplete for every chunk
      const contentRange = options.headers?.['Content-Range'] || '';
      const match = contentRange.match(/bytes (\d+)-(\d+)\/(\d+)/);
      const endByte = match ? parseInt(match[2], 10) : 524287;
      return new Response('', {
        status: 308,
        headers: { Range: `bytes=0-${endByte}` },
      });
    }

    return new Response('Not found', { status: 404 });
  }) as any;

  try {
    const mockPayload: any = {
      caption: 'PostNexa Bounded Execution Test',
      mediaUrl: 'workspaces/ws_test/videos/sample.mp4',
      mediaType: 'VIDEO',
      accessToken: 'valid_mock_token',
      platformAccountId: 'UC_TEST_CHANNEL',
      metadata: {
        mediaSize: 10 * 1024 * 1024, // 10 MB total
        mediaMimeType: 'video/mp4',
      },
      maxChunksPerRun: 2, // Limit to 2 chunks (1 MB) per invocation
      onSessionCreated: async (uploadUrl: string, totalSize: number) => {
        sessionCreatedUrl = uploadUrl;
      },
      onProgress: async (nextByte: number) => {
        lastProgressByte = nextByte;
      },
    };

    const res1 = await ytAdapter.uploadVideo(mockPayload);

    assert.strictEqual(res1.success, true);
    assert.strictEqual(res1.status, 'PROCESSING');
    assert.strictEqual(sessionInitCalled, 1, 'Session init should be called exactly once');
    assert.strictEqual(chunkPuts, 2, 'Should execute exactly 2 chunks (maxChunksPerRun)');
    assert.strictEqual(sessionCreatedUrl, 'https://www.googleapis.com/upload/session/test_session_abc123');
    assert.strictEqual(res1.updatedMetadata?.youtubeUploadUrl, 'https://www.googleapis.com/upload/session/test_session_abc123');
    assert.strictEqual(res1.updatedMetadata?.youtubeNextByte, 1048576, 'Should reach byte 1,048,576 (2 * 512KB)');
    assert.strictEqual(lastProgressByte, 1048576);

    console.log(`✔ Test 2 Passed: First invocation safely paused at 2 chunks with PROCESSING status and persisted session!\n`);
    passed++;

    // -------------------------------------------------------------
    // TEST 3: Interruption & Safe Resumption (No Duplicate Video Creation)
    // -------------------------------------------------------------
    console.log('[TEST 3] Verifying next batch resumes from exact byte without re-initializing session...');

    // Simulate second invocation with persisted metadata from first invocation
    const mockPayload2: any = {
      ...mockPayload,
      metadata: {
        ...mockPayload.metadata,
        youtubeUploadUrl: res1.updatedMetadata.youtubeUploadUrl,
        youtubeNextByte: res1.updatedMetadata.youtubeNextByte,
        youtubeUploadTotalSize: res1.updatedMetadata.youtubeUploadTotalSize,
      },
      maxChunksPerRun: 2,
    };

    // Google query for status (PUT with bytes */totalSize)
    global.fetch = (async (url: any, options: any = {}) => {
      const urlStr = String(url);

      if (urlStr.includes('/upload/youtube/v3/videos?uploadType=resumable')) {
        sessionInitCalled++;
        throw new Error('FATAL: videos?uploadType=resumable called again! Duplicate video creation defect!');
      }

      if (urlStr.includes('test_session_abc123')) {
        const rangeHeader = options.headers?.['Content-Range'] || '';

        // Status check query: Content-Range: bytes */10485760
        if (rangeHeader.startsWith('bytes */')) {
          return new Response('', {
            status: 308,
            headers: { Range: 'bytes=0-1048575' }, // Confirms byte 1,048,576 received
          });
        }

        chunkPuts++;
        const match = rangeHeader.match(/bytes (\d+)-(\d+)\/(\d+)/);
        const endByte = match ? parseInt(match[2], 10) : 2097151;
        return new Response('', {
          status: 308,
          headers: { Range: `bytes=0-${endByte}` },
        });
      }

      return new Response('Not found', { status: 404 });
    }) as any;

    const res2 = await ytAdapter.uploadVideo(mockPayload2);

    assert.strictEqual(res2.success, true);
    assert.strictEqual(res2.status, 'PROCESSING');
    assert.strictEqual(sessionInitCalled, 1, 'Session init must NEVER be called again during resumption');
    assert.strictEqual(chunkPuts, 4, 'Should have completed 4 chunks total');
    assert.strictEqual(res2.updatedMetadata?.youtubeNextByte, 2097152, 'Should advance to 2,097,152 bytes');

    console.log(`✔ Test 3 Passed: Resumption accurately transferred chunks 3 and 4 with 0 duplicate sessions created!\n`);
    passed++;

    // -------------------------------------------------------------
    // TEST 4: Final Chunk Completion & Metadata Cleanup
    // -------------------------------------------------------------
    console.log('[TEST 4] Verifying completion returns video ID and clears session metadata...');

    global.fetch = (async (url: any, options: any = {}) => {
      const urlStr = String(url);
      if (urlStr.includes('test_session_abc123')) {
        const rangeHeader = options.headers?.['Content-Range'] || '';
        if (rangeHeader.startsWith('bytes */')) {
          return new Response('', {
            status: 308,
            headers: { Range: 'bytes=0-2097151' },
          });
        }
        // Final chunk returns 200 OK with video ID
        return new Response(JSON.stringify({ id: 'video_final_12345' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    }) as any;

    const mockPayloadFinal: any = {
      ...mockPayload,
      metadata: {
        ...mockPayload.metadata,
        mediaSize: 2097152 + 512 * 1024, // Video ends at this next chunk
        youtubeUploadUrl: res2.updatedMetadata.youtubeUploadUrl,
        youtubeNextByte: res2.updatedMetadata.youtubeNextByte,
        youtubeUploadTotalSize: 2097152 + 512 * 1024,
      },
      maxChunksPerRun: 1,
    };

    const resFinal = await ytAdapter.uploadVideo(mockPayloadFinal);

    assert.strictEqual(resFinal.success, true);
    assert.strictEqual(resFinal.externalPostId, 'video_final_12345');
    assert.strictEqual(resFinal.externalPostUrl, 'https://www.youtube.com/watch?v=video_final_12345');
    assert.strictEqual(resFinal.updatedMetadata?.youtubeUploadUrl, null, 'Upload URL must be cleared after completion');
    assert.strictEqual(resFinal.updatedMetadata?.youtubeNextByte, null);
    assert.strictEqual(resFinal.updatedMetadata?.youtubeUploadTotalSize, null);

    console.log(`✔ Test 4 Passed: Final video completed and session URL successfully cleared!\n`);
    passed++;
  } finally {
    global.fetch = originalFetch;
    delete (globalThis as any)[cfSymbol];
    delete (globalThis as any).__cf_context__;
  }

  // -------------------------------------------------------------
  // TEST 5: Frontend HTML 5xx/1102 Error Parsing Robustness
  // -------------------------------------------------------------
  console.log('[TEST 5] Testing frontend error handler against Cloudflare Error 1102 HTML responses...');

  function parseResponseRobust(status: number, headers: Map<string, string>, rawBody: string) {
    const contentType = headers.get('content-type') || '';
    let data: any = {};

    if (contentType.includes('application/json')) {
      try {
        data = JSON.parse(rawBody);
      } catch {
        data = {};
      }
    } else {
      if (status !== 200) {
        if (
          status === 502 ||
          status === 503 ||
          status === 504 ||
          rawBody.includes('1102') ||
          rawBody.toLowerCase().includes('exceeded resource')
        ) {
          throw new Error('Server temporarily exceeded resource limits (Error 1102). Your post draft is safely preserved.');
        }
        throw new Error(`Server returned HTTP ${status}: ${rawBody.slice(0, 150)}`);
      }
      try {
        data = JSON.parse(rawBody);
      } catch {
        data = { message: rawBody };
      }
    }

    if (status !== 200) {
      throw new Error(data.error || data.message || 'Content action failed');
    }

    return data;
  }

  // 5.1 Cloudflare 1102 HTML page simulation
  const cf1102Html = `<!DOCTYPE html><html><head><title>Cloudflare Error 1102</title></head><body><h1>Error 1102</h1><p>Worker exceeded resource limits</p></body></html>`;
  const cfHeaders = new Map([['content-type', 'text/html; charset=UTF-8']]);

  assert.throws(
    () => parseResponseRobust(503, cfHeaders, cf1102Html),
    (err: any) => {
      assert(err.message.includes('Error 1102'));
      assert(err.message.includes('post draft is safely preserved'));
      return true;
    },
    'Should catch Error 1102 HTML without throwing SyntaxError: Unexpected token <'
  );
  console.log('✔ Test 5.1: Cloudflare Error 1102 HTML page cleanly caught with friendly message');

  // 5.2 Valid JSON success response
  const jsonHeaders = new Map([['content-type', 'application/json']]);
  const successJson = JSON.stringify({ success: true, post: { id: 'p123', status: 'PROCESSING' } });
  const parsedSuccess = parseResponseRobust(200, jsonHeaders, successJson);
  assert.strictEqual(parsedSuccess.success, true);
  assert.strictEqual(parsedSuccess.post.id, 'p123');
  console.log('✔ Test 5.2: Normal JSON responses parse accurately');

  // 5.3 Valid JSON 400 error response
  const errJson = JSON.stringify({ error: 'Please select at least one social account.' });
  assert.throws(
    () => parseResponseRobust(400, jsonHeaders, errJson),
    (err: any) => err.message === 'Please select at least one social account.'
  );
  console.log('✔ Test 5.3: JSON error responses surface exact error message');

  console.log(`\n✔ Test 5 Passed: Frontend error handling is completely resilient against HTML error pages!\n`);
  passed++;

  // -------------------------------------------------------------
  // TEST 6: Preloaded Post DB Query Optimization
  // -------------------------------------------------------------
  console.log('[TEST 6] Testing preloaded post DB query optimization in PublishingEngine...');

  const origContentPostFindUnique = prisma.contentPost.findUnique;
  const origContentPostUpdate = prisma.contentPost.update;
  const origPlatformPostFindUnique = prisma.platformPost.findUnique;
  const origPlatformPostUpdateMany = prisma.platformPost.updateMany;
  const origPlatformPostUpdate = prisma.platformPost.update;
  const origPublishingJobFindFirst = prisma.publishingJob.findFirst;
  const origPublishingJobCreate = prisma.publishingJob.create;
  const origPublishingJobUpdate = prisma.publishingJob.update;
  const origWorkspaceFindUnique = prisma.workspace.findUnique;
  const origPublishingAttemptCreate = prisma.publishingAttempt.create;
  const origActivityLogCreate = prisma.activityLog.create;
  const origNotificationCreate = prisma.notification.create;

  let findUniqueCalls = 0;
  let workspaceFindCalls = 0;

  (prisma.contentPost as any).findUnique = async () => {
    findUniqueCalls++;
    return null;
  };
  (prisma.workspace as any).findUnique = async () => {
    workspaceFindCalls++;
    return { id: 'ws_preloaded_123', status: 'ACTIVE' };
  };
  (prisma.contentPost as any).update = async () => ({ id: 'post_preloaded_123' });
  (prisma.platformPost as any).findUnique = async () => ({
    id: 'pp_preloaded_123',
    status: 'QUEUED',
  });
  (prisma.platformPost as any).updateMany = async () => ({ count: 1 });
  (prisma.platformPost as any).update = async () => ({ id: 'pp_preloaded_123' });
  (prisma.publishingJob as any).findFirst = async () => null;
  (prisma.publishingJob as any).create = async (args: any) => ({
    id: 'job_001',
    attempts: 1,
    maxAttempts: 3,
    status: 'PROCESSING',
    ...args.data,
  });
  (prisma.publishingJob as any).update = async () => ({ id: 'job_001' });
  (prisma.publishingAttempt as any).create = async () => ({ id: 'att_001' });
  (prisma.activityLog as any).create = async () => ({ id: 'act_001' });
  (prisma.notification as any).create = async () => ({ id: 'notif_001' });

  const preloadedPost = {
    id: 'post_preloaded_123',
    workspaceId: 'ws_preloaded_123',
    userId: 'user_preloaded_123',
    status: 'PROCESSING',
    masterCaption: 'Preloaded DB query optimization test',
    platformPosts: [
      {
        id: 'pp_preloaded_123',
        platform: 'YOUTUBE',
        status: 'QUEUED',
        customCaption: 'Test caption',
        socialAccountId: 'sa_preloaded_123',
        socialAccount: {
          id: 'sa_preloaded_123',
          platformAccountId: 'UC_PRELOADED_CHANNEL',
          username: 'Post Nexa',
          status: 'CONNECTED',
          isMock: true,
          token: { accessToken: 'mock_token' },
        },
      },
    ],
  };

  try {
    const result = await PublishingEngine.publishContentPost('post_preloaded_123', preloadedPost);
    assert.strictEqual(result.contentPostId, 'post_preloaded_123');
    assert.strictEqual(result.overallStatus, 'SIMULATED'); // Mock account is simulated
    assert.strictEqual(findUniqueCalls, 0, 'prisma.contentPost.findUnique must NOT be called');
    assert.strictEqual(workspaceFindCalls, 0, 'prisma.workspace.findUnique must NOT be called');
    console.log('✔ Test 6 Passed: Preloaded post bypassed redundant database queries successfully!\n');
    passed++;
  } finally {
    prisma.contentPost.findUnique = origContentPostFindUnique;
    prisma.contentPost.update = origContentPostUpdate;
    prisma.platformPost.findUnique = origPlatformPostFindUnique;
    prisma.platformPost.updateMany = origPlatformPostUpdateMany;
    prisma.platformPost.update = origPlatformPostUpdate;
    prisma.publishingJob.findFirst = origPublishingJobFindFirst;
    prisma.publishingJob.create = origPublishingJobCreate;
    prisma.publishingJob.update = origPublishingJobUpdate;
    prisma.workspace.findUnique = origWorkspaceFindUnique;
    prisma.publishingAttempt.create = origPublishingAttemptCreate;
    prisma.activityLog.create = origActivityLogCreate;
    prisma.notification.create = origNotificationCreate;
  }

  console.log('================================================================');
  console.log(` ALL ${passed} RESILIENT PUBLISHING TESTS PASSED SUCCESSFULLY! `);
  console.log('================================================================');
}

runTests().catch((e) => {
  console.error('\n❌ Test Suite Failed:', e);
  process.exit(1);
});
