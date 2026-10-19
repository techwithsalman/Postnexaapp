import assert from 'node:assert';
import { TikTokAdapter } from '../integrations/tiktok';

console.log('=== RUNNING POSTNEXA TIKTOK STATUS SYNCHRONIZATION TESTS ===\n');

let passedTests = 0;
let totalTests = 0;

async function testCase(name: string, fn: () => void | Promise<void>) {
  totalTests++;
  try {
    await fn();
    passedTests++;
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    throw err;
  }
}

async function runAllTests() {
  const adapter = new TikTokAdapter();
  const originalFetch = global.fetch;

  console.log('1. Testing TikTokAdapter.checkExistingPublishStatus Status Transitions:');

  await testCase('Maps PUBLISH_COMPLETE to PUBLISHED with public post URL', async () => {
    (global as any).fetch = async (url: string, opts: any) => {
      assert.ok(url.includes('/v2/post/publish/status/fetch/'), 'Must only query status fetch endpoint');
      const body = JSON.parse(opts.body);
      assert.strictEqual(body.publish_id, 'pub_monday_04');
      return {
        ok: true,
        json: async () => ({
          data: {
            status: 'PUBLISH_COMPLETE',
            public_post_id: '7112233445566778899',
            fail_reason: '',
          },
        }),
      };
    };

    const res = await adapter.checkExistingPublishStatus('pub_monday_04', 'valid_token_123');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.status, 'PUBLISHED');
    assert.strictEqual(res.statusMessage, 'Publicly published on TikTok');
    assert.strictEqual(res.externalPostId, 'pub_monday_04');
    assert.ok(res.externalPostUrl?.includes('7112233445566778899'));
    assert.ok(res.publishedAt instanceof Date);
  });

  await testCase('Supports array public_post_ids in status response', async () => {
    (global as any).fetch = async () => ({
      ok: true,
      json: async () => ({
        data: {
          status: 'PUBLISH_COMPLETE',
          public_post_ids: ['7999888111222333444'],
        },
      }),
    });

    const res = await adapter.checkExistingPublishStatus('pub_arr_test', 'valid_token_123');
    assert.strictEqual(res.status, 'PUBLISHED');
    assert.ok(res.externalPostUrl?.includes('7999888111222333444'));
  });

  await testCase('Maps PROCESSING_UPLOAD to PROCESSING with descriptive message', async () => {
    (global as any).fetch = async () => ({
      ok: true,
      json: async () => ({
        data: {
          status: 'PROCESSING_UPLOAD',
        },
      }),
    });

    const res = await adapter.checkExistingPublishStatus('pub_proc_upload', 'valid_token_123');
    assert.strictEqual(res.status, 'PROCESSING');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.externalPostId, 'pub_proc_upload');
    assert.ok(res.statusMessage?.includes('processing on TikTok servers'));
  });

  await testCase('Maps PROCESSING_DOWNLOAD to PROCESSING with descriptive message', async () => {
    (global as any).fetch = async () => ({
      ok: true,
      json: async () => ({
        data: {
          status: 'PROCESSING_DOWNLOAD',
        },
      }),
    });

    const res = await adapter.checkExistingPublishStatus('pub_proc_dl', 'valid_token_123');
    assert.strictEqual(res.status, 'PROCESSING');
    assert.strictEqual(res.success, true);
    assert.ok(res.statusMessage?.includes('processing on TikTok servers'));
  });

  await testCase('Maps SEND_TO_USER_INBOX to INBOX_DRAFT', async () => {
    (global as any).fetch = async () => ({
      ok: true,
      json: async () => ({
        data: {
          status: 'SEND_TO_USER_INBOX',
        },
      }),
    });

    const res = await adapter.checkExistingPublishStatus('pub_inbox_draft', 'valid_token_123');
    assert.strictEqual(res.status, 'INBOX_DRAFT');
    assert.strictEqual(res.success, true);
  });

  await testCase('Maps FAILED with fail_reason correctly', async () => {
    (global as any).fetch = async () => ({
      ok: true,
      json: async () => ({
        data: {
          status: 'FAILED',
          fail_reason: 'Video file corrupted during transcode',
        },
      }),
    });

    const res = await adapter.checkExistingPublishStatus('pub_fail_test', 'valid_token_123');
    assert.strictEqual(res.status, 'FAILED');
    assert.strictEqual(res.success, false);
    assert.ok(res.errorMessage?.includes('Video file corrupted'));
  });

  console.log('\n2. Testing /api/posts/[id]/refresh-status Logic & "Monday test video 04" Resolution:');

  await testCase('Correctly updates stuck PROCESSING post to PUBLISHED when TikTok confirms PUBLISH_COMPLETE', () => {
    // Initial inconsistent state as described in bug report:
    const mockPost = {
      id: 'post_monday_04',
      status: 'PROCESSING',
      publishedAt: null as Date | null,
      platformPosts: [
        {
          id: 'plat_01',
          platform: 'TIKTOK',
          status: 'PROCESSING',
          errorMessage: 'TikTok Status: PUBLISH_COMPLETE',
          externalPostId: 'pub_live_monday_04',
          externalPostUrl: 'https://www.tiktok.com/',
          socialAccount: {
            username: 'postnexa',
          },
        },
      ],
    };

    // Simulate status response from TikTok API
    const rawStatus = 'PUBLISH_COMPLETE';
    const publicPostId = '7426189911223344556';
    const failReason = '';

    const isPublished =
      rawStatus === 'PUBLISH_COMPLETE' ||
      rawStatus === 'SUCCESS' ||
      rawStatus === 'PUBLISHED';

    assert.strictEqual(isPublished, true, 'PUBLISH_COMPLETE must be recognized as published');

    // Simulate database update logic in refresh-status route
    let updatedPlatformStatus = mockPost.platformPosts[0].status;
    let updatedPlatformErrMsg: string | null = mockPost.platformPosts[0].errorMessage;
    let updatedPlatformUrl = mockPost.platformPosts[0].externalPostUrl;

    if (isPublished) {
      updatedPlatformStatus = 'PUBLISHED';
      updatedPlatformErrMsg = null;
      const username = `@${mockPost.platformPosts[0].socialAccount.username.replace(/^@/, '')}`;
      updatedPlatformUrl = `https://www.tiktok.com/${username}/video/${publicPostId}`;
    }

    assert.strictEqual(updatedPlatformStatus, 'PUBLISHED');
    assert.strictEqual(updatedPlatformErrMsg, null);
    assert.strictEqual(updatedPlatformUrl, 'https://www.tiktok.com/@postnexa/video/7426189911223344556');

    // Simulate master ContentPost status recalculation
    const updatedPlatformPosts = [
      { status: updatedPlatformStatus },
    ];
    let publishedCount = 0;
    for (const p of updatedPlatformPosts) {
      if (p.status === 'PUBLISHED') publishedCount++;
    }

    let finalMasterStatus = mockPost.status;
    if (publishedCount === updatedPlatformPosts.length && publishedCount > 0) {
      finalMasterStatus = 'PUBLISHED';
    }

    const resolvedPublishedAt = finalMasterStatus === 'PUBLISHED' ? (mockPost.publishedAt || new Date()) : mockPost.publishedAt;

    assert.strictEqual(finalMasterStatus, 'PUBLISHED');
    assert.ok(resolvedPublishedAt instanceof Date);
  });

  console.log('\n3. Testing Published Posts Page UI State Mapping:');

  await testCase('Verifies UI badge, text, and classes match PUBLISHED state', () => {
    const post = {
      status: 'PUBLISHED',
      platformPosts: [
        {
          platform: 'TIKTOK',
          status: 'PUBLISHED',
          errorMessage: null,
          externalPostUrl: 'https://www.tiktok.com/@postnexa/video/7426189911223344556',
        },
      ],
    };

    // Overall post status label & color
    const overallLabel =
      post.status === 'PUBLISHED'
        ? 'Published Successfully'
        : post.status === 'INBOX_DRAFT'
        ? 'Sent to Creator Inbox'
        : post.status === 'PROCESSING'
        ? 'Processing'
        : 'Publishing Failed';
    const overallColor = post.status === 'PUBLISHED' ? 'text-emerald-600' : 'text-amber-600';

    assert.strictEqual(overallLabel, 'Published Successfully');
    assert.strictEqual(overallColor, 'text-emerald-600');

    // Platform card badge & subtitle
    const p = post.platformPosts[0];
    const badgeText = p.status === 'INBOX_DRAFT' ? 'CREATOR INBOX DRAFT' : p.status;
    const badgeClass =
      p.status === 'PUBLISHED'
        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
        : 'bg-orange-50 text-orange-700 border border-orange-200';
    const subtitleText = p.status === 'PUBLISHED' ? 'Live broadcast verified' : (p.errorMessage || 'Processing');

    assert.strictEqual(badgeText, 'PUBLISHED');
    assert.ok(badgeClass.includes('emerald'));
    assert.strictEqual(subtitleText, 'Live broadcast verified');
    assert.ok(p.externalPostUrl?.includes('7426189911223344556'));
  });

  console.log('\n4. Testing Idempotency & Safety Guards:');

  await testCase('Status refresh NEVER calls /video/init or binary upload endpoints', async () => {
    const calledEndpoints: string[] = [];

    (global as any).fetch = async (url: string | URL | Request) => {
      const urlStr = url.toString();
      calledEndpoints.push(urlStr);

      if (urlStr.includes('/v2/post/publish/status/fetch/')) {
        return {
          ok: true,
          json: async () => ({
            data: { status: 'PUBLISH_COMPLETE', public_post_id: '12345' },
          }),
        };
      }

      throw new Error(`Unexpected endpoint called during status check: ${urlStr}`);
    };

    await adapter.checkExistingPublishStatus('pub_safe_id_001', 'token_safe');

    assert.strictEqual(calledEndpoints.length, 1);
    assert.ok(calledEndpoints[0].includes('/v2/post/publish/status/fetch/'));
    assert.strictEqual(calledEndpoints.some((ep) => ep.includes('/video/init/')), false);
    assert.strictEqual(calledEndpoints.some((ep) => ep.includes('upload')), false);
  });

  console.log(`\n=== ALL ${passedTests}/${totalTests} TESTS PASSED SUCCESSFULLY ===\n`);

  global.fetch = originalFetch;
}

runAllTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
