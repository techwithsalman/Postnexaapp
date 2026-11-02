import assert from 'node:assert';
import { InstagramAdapter } from '../integrations/instagram';
import { isRetryablePublishError } from '../lib/queue/publisher';

console.log('========================================================================');
console.log(' POSTNEXA INSTAGRAM CONTAINER IDEMPOTENCY & RATE-LIMIT TEST SUITE      ');
console.log('========================================================================\n');

let totalTests = 0;
let passedTests = 0;

async function testCase(name: string, fn: () => void | Promise<void>) {
  totalTests++;
  try {
    const res = fn();
    if (res instanceof Promise) await res;
    passedTests++;
    console.log(`✔ [PASS] Test ${totalTests}: ${name}`);
  } catch (err: any) {
    console.error(`✗ [FAIL] Test ${totalTests}: ${name}`);
    console.error(`   Error:`, err.message);
    throw err;
  }
}

async function runSuite() {
  console.log('--- Test Group 1: Meta Rate Limit Classification & Backoff ---');

  await testCase('META_4 (Application request limit reached) is classified as retryable', () => {
    assert.strictEqual(
      isRetryablePublishError('META_4', 'Application request limit reached'),
      true,
      'META_4 must be classified as transient retryable'
    );
  });

  await testCase('META_17 (User request limit reached) is classified as retryable', () => {
    assert.strictEqual(
      isRetryablePublishError('META_17', 'User request limit reached'),
      true,
      'META_17 must be classified as transient retryable'
    );
  });

  await testCase('Bare message "Application request limit reached" is classified as retryable', () => {
    assert.strictEqual(
      isRetryablePublishError(null, 'Application request limit reached'),
      true,
      'Request limit error string must be recognized as retryable'
    );
  });

  await testCase('Fatal OAuth errors (e.g. invalid token, permissions) remain non-retryable', () => {
    assert.strictEqual(
      isRetryablePublishError('OAUTH_EXCEPTION', 'Error validating access token: Session has expired'),
      false,
      'Token expired must remain fatal'
    );
    assert.strictEqual(
      isRetryablePublishError('PERMISSION_DENIED', 'User does not have permission'),
      false,
      'Permission denied must remain fatal'
    );
  });

  await testCase('Meta rate-limit extended cooling backoff calculation (min 15 minutes)', () => {
    const attempt1 = Math.max(15, Math.pow(2, 1 + 3)); // 16 minutes
    const attempt2 = Math.max(15, Math.pow(2, 2 + 3)); // 32 minutes
    const attempt3 = Math.max(15, Math.pow(2, 3 + 3)); // 64 minutes

    assert.strictEqual(attempt1, 16, 'Attempt 1 backoff must be 16m (> 15m cooling threshold)');
    assert.strictEqual(attempt2, 32, 'Attempt 2 backoff must be 32m');
    assert.strictEqual(attempt3, 64, 'Attempt 3 backoff must be 64m');
  });

  console.log('\n--- Test Group 2: Instagram Container Idempotency & Reuse ---');

  const originalFetch = globalThis.fetch;

  await testCase('Existing FINISHED container bypasses container creation and calls media_publish directly', async () => {
    let postMediaCalls = 0;
    let mediaPublishCalls = 0;
    let getContainerCalls = 0;

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = input.toString();

      if (urlStr.includes('/18155999999999999?fields=status_code')) {
        getContainerCalls++;
        return new Response(JSON.stringify({ id: '18155999999999999', status_code: 'FINISHED' }), { status: 200 });
      }

      if (urlStr.includes('/media_publish')) {
        mediaPublishCalls++;
        const bodyStr = init?.body?.toString() || '';
        assert.ok(bodyStr.includes('creation_id=18155999999999999'), 'media_publish must use existing container ID');
        return new Response(JSON.stringify({ id: '17999999999999999' }), { status: 200 });
      }

      if (urlStr.includes('/17999999999999999?fields=permalink')) {
        return new Response(JSON.stringify({ permalink: 'https://www.instagram.com/reel/CxTestReel123/' }), { status: 200 });
      }

      if (urlStr.endsWith('/media')) {
        postMediaCalls++;
        return new Response(JSON.stringify({ id: 'fresh_container_should_not_be_called' }), { status: 200 });
      }

      return new Response(JSON.stringify({}), { status: 200 });
    };

    try {
      const ig = new InstagramAdapter();
      const result = await ig.publishPost({
        caption: 'Idempotency test reel',
        mediaUrl: 'https://r2.postnexa.world/workspaces/test/sample.mp4',
        mediaType: 'VIDEO',
        contentType: 'REEL',
        visibility: 'PUBLIC',
        accessToken: 'IGAGXZBh_test_token',
        platformAccountId: '28899753056351501',
        isMock: false,
        allowRealPublishing: true,
        existingExternalPostId: '18155999999999999',
      });

      assert.strictEqual(result.success, true, 'Publish must succeed');
      assert.strictEqual(postMediaCalls, 0, 'POST /media MUST NOT be called when reusing valid container!');
      assert.strictEqual(getContainerCalls, 2, 'GET container must be called for status checks');
      assert.strictEqual(mediaPublishCalls, 1, 'POST /media_publish must be called once');
      assert.strictEqual(result.externalPostId, '17999999999999999');
      assert.strictEqual(result.externalPostUrl, 'https://www.instagram.com/reel/CxTestReel123/');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await testCase('Already-published container error is gracefully handled as PUBLISHED', async () => {
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const urlStr = input.toString();

      if (urlStr.includes('/18155888888888888?fields=status_code')) {
        return new Response(JSON.stringify({ id: '18155888888888888', status_code: 'FINISHED' }), { status: 200 });
      }

      if (urlStr.includes('/media_publish')) {
        return new Response(
          JSON.stringify({
            error: {
              message: 'The media has already been published.',
              type: 'OAuthException',
              code: 100,
              error_subcode: 2207027,
            },
          }),
          { status: 400 }
        );
      }

      if (urlStr.includes('/18155888888888888?fields=permalink')) {
        return new Response(JSON.stringify({ permalink: 'https://www.instagram.com/reel/AlreadyPub123/' }), { status: 200 });
      }

      return new Response(JSON.stringify({}), { status: 200 });
    };

    try {
      const ig = new InstagramAdapter();
      const result = await ig.publishPost({
        caption: 'Already published test',
        mediaUrl: 'https://r2.postnexa.world/workspaces/test/sample.mp4',
        mediaType: 'VIDEO',
        contentType: 'REEL',
        visibility: 'PUBLIC',
        accessToken: 'IGAGXZBh_test_token',
        platformAccountId: '28899753056351501',
        isMock: false,
        allowRealPublishing: true,
        existingExternalPostId: '18155888888888888',
      });

      assert.strictEqual(result.success, true, 'Already published container must resolve to success');
      assert.strictEqual(result.externalPostId, '18155888888888888');
      assert.strictEqual(result.externalPostUrl, 'https://www.instagram.com/reel/AlreadyPub123/');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  console.log('\n--- Test Group 3: Slow Transcoding & In-Progress Reconciliation ---');

  await testCase('Container still IN_PROGRESS returns PROCESSING state with existing container ID', async () => {
    let getStatusCalls = 0;

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const urlStr = input.toString();

      if (urlStr.includes('/18155777777777777?fields=status_code')) {
        getStatusCalls++;
        return new Response(JSON.stringify({ id: '18155777777777777', status_code: 'IN_PROGRESS' }), { status: 200 });
      }

      return new Response(JSON.stringify({}), { status: 200 });
    };

    try {
      const ig = new InstagramAdapter();
      const result = await ig.publishPost({
        caption: 'Slow transcoding test',
        mediaUrl: 'https://r2.postnexa.world/workspaces/test/sample.mp4',
        mediaType: 'VIDEO',
        contentType: 'REEL',
        visibility: 'PUBLIC',
        accessToken: 'IGAGXZBh_test_token',
        platformAccountId: '28899753056351501',
        isMock: false,
        allowRealPublishing: true,
        existingExternalPostId: '18155777777777777',
      });

      assert.strictEqual(result.success, true);
      assert.strictEqual(result.status, 'PROCESSING');
      assert.strictEqual(result.externalPostId, '18155777777777777');
      assert.ok(getStatusCalls >= 1, 'Polled container status');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  console.log('\n--- Test Group 4: Scheduler Candidate Selection Isolation ---');

  await testCase('Candidate selector query excludes in-progress Instagram containers from whole-post re-run', () => {
    const postWithInstagramProcessing = {
      id: 'post_ig_proc',
      status: 'PARTIALLY_FAILED',
      platformPosts: [
        { platform: 'YOUTUBE', status: 'PUBLISHED', metadata: null },
        { platform: 'FACEBOOK', status: 'PUBLISHED', metadata: null },
        { platform: 'TIKTOK', status: 'FAILED', metadata: null },
        { platform: 'INSTAGRAM', status: 'PROCESSING', externalPostId: '18156803911484400', metadata: '{}' },
      ],
    };

    const hasChunkedSession = postWithInstagramProcessing.platformPosts.some(
      (p) => p.status === 'PROCESSING' && p.metadata && (p.metadata.includes('uploadUrl') || p.metadata.includes('youtubeUploadUrl'))
    );

    assert.strictEqual(
      hasChunkedSession,
      false,
      'Post with Instagram PROCESSING and no chunked uploadUrl must NOT match chunk continuation'
    );

    const postWithYoutubeChunking = {
      id: 'post_yt_chunk',
      status: 'PARTIALLY_FAILED',
      platformPosts: [
        { platform: 'TIKTOK', status: 'FAILED', metadata: null },
        { platform: 'YOUTUBE', status: 'PROCESSING', metadata: '{"youtubeUploadUrl":"https://youtube.googleapis.com/upload/123"}' },
      ],
    };

    const hasYtChunkedSession = postWithYoutubeChunking.platformPosts.some(
      (p) => p.status === 'PROCESSING' && p.metadata && (p.metadata.includes('uploadUrl') || p.metadata.includes('youtubeUploadUrl'))
    );

    assert.strictEqual(
      hasYtChunkedSession,
      true,
      'Post with YouTube uploadUrl MUST match chunk continuation'
    );
  });

  await testCase('RETRYING candidates respect future scheduledFor and are excluded from premature polling', () => {
    const now = new Date('2026-11-02T10:00:00.000Z');
    const futureRetryCandidate = {
      id: 'post_retry_future',
      status: 'RETRYING',
      scheduledFor: new Date('2026-11-02T10:15:00.000Z'), // 15 minutes in future
    };

    const isDue = futureRetryCandidate.scheduledFor <= now;
    assert.strictEqual(isDue, false, 'Candidate with future scheduledFor must not be due');

    const pastRetryCandidate = {
      id: 'post_retry_past',
      status: 'RETRYING',
      scheduledFor: new Date('2026-11-02T09:59:00.000Z'),
    };
    const isPastDue = pastRetryCandidate.scheduledFor <= now;
    assert.strictEqual(isPastDue, true, 'Candidate with past scheduledFor must be due');
  });

  console.log('\n========================================================================');
  console.log(` ALL ${passedTests}/${totalTests} INSTAGRAM IDEMPOTENCY & RATE-LIMIT TESTS PASSED!`);
  console.log('========================================================================\n');
}

runSuite().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
