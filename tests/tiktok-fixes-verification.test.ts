import assert from 'assert';
import { TikTokAdapter } from '../integrations/tiktok';
import { PublishPayload } from '../integrations/types';

async function runTests() {
  console.log('=== Starting PostNexa TikTok Fixes Verification Tests ===\n');
  const adapter = new TikTokAdapter();

  // -------------------------------------------------------------
  // Test 1: Mock Simulation Mode
  // -------------------------------------------------------------
  console.log('Test 1: Verifying Mock Account Publishing...');
  const mockPayload: PublishPayload = {
    caption: 'Test mock caption',
    mediaUrl: 'https://test-bucket.r2.cloudflarestorage.com/test.mp4',
    mediaType: 'VIDEO',
    contentType: 'POST',
    visibility: 'PUBLIC',
    accessToken: 'mock_access_token_123',
    platformAccountId: 'mock_platform_acc_123',
    isMock: true,
  };

  const mockRes = await adapter.publishPost(mockPayload);
  assert.strictEqual(mockRes.success, true, 'Mock publish must succeed');
  assert.strictEqual(mockRes.isMockSimulation, true, 'Must be marked as mock');
  assert.ok(mockRes.externalPostId?.startsWith('tt_v_'), 'Must generate mock external ID');
  console.log('✔ Test 1 Passed: Mock publish succeeds.\n');

  // -------------------------------------------------------------
  // Test 2: Idempotency Guard - Existing External Post ID
  // -------------------------------------------------------------
  console.log('Test 2: Verifying Idempotency Guard (existingExternalPostId)...');
  const existingPublishId = 'existing_publish_id_abc_123';
  let initCalled = false;

  // Intercept global fetch to ensure init endpoint is NEVER called when existingExternalPostId is present
  const originalFetch = global.fetch;
  (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = url.toString();
    if (urlStr.includes('/v2/post/publish/video/init/')) {
      initCalled = true;
      throw new Error('FATAL: Video init was called when existingExternalPostId was already present!');
    }
    if (urlStr.includes('/v2/post/publish/status/fetch/')) {
      return {
        ok: true,
        json: async () => ({
          data: {
            status: 'SUCCESS',
            public_post_id: '7123456789012345678',
          },
        }),
      } as any;
    }
    return originalFetch(url, init);
  };

  try {
    const idempotentPayload: PublishPayload = {
      caption: 'Test idempotent caption',
      mediaUrl: 'https://test-bucket.r2.cloudflarestorage.com/test.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PUBLIC',
      accessToken: 'act.valid_test_token_456',
      platformAccountId: 'real_acc_id_789',
      isMock: false,
      existingExternalPostId: existingPublishId,
    };

    const idempotentRes = await adapter.publishPost(idempotentPayload);
    assert.strictEqual(initCalled, false, 'Video init must NOT be called when existingExternalPostId is provided');
    assert.strictEqual(idempotentRes.success, true, 'Status query should succeed');
    assert.strictEqual(idempotentRes.status, 'PUBLISHED', 'Should adopt PUBLISHED status from TikTok query');
    assert.strictEqual(idempotentRes.externalPostId, existingPublishId, 'Must preserve existing publish_id');
    assert.ok(idempotentRes.externalPostUrl?.includes('7123456789012345678'), 'Must include resolved video URL');
    console.log('✔ Test 2 Passed: Existing publish ID queried directly without duplicate init or upload.\n');
  } finally {
    global.fetch = originalFetch;
  }

  // -------------------------------------------------------------
  // Test 3: Immediate publish_id Persistence Before Binary Upload
  // -------------------------------------------------------------
  console.log('Test 3: Verifying Immediate publish_id Persistence Before Binary Upload...');
  let persistedPublishId: string | null = null;
  let binaryUploadAttempted = false;

  (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = url.toString();
    if (urlStr.includes('pub-test12345.r2.dev')) {
      return {
        ok: true,
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer,
      } as any;
    }
    if (urlStr.includes('/v2/post/publish/creator_info/query/')) {
      return {
        ok: true,
        json: async () => ({
          data: {
            privacy_level_options: ['PUBLIC_TO_EVERYONE'],
            creator_username: 'test_creator',
          },
        }),
      } as any;
    }
    if (urlStr.includes('/v2/post/publish/video/init/')) {
      return {
        ok: true,
        json: async () => ({
          data: {
            publish_id: 'new_init_publish_id_999',
            upload_url: 'https://upload.tiktok.com/binary_chunk_test',
          },
        }),
      } as any;
    }
    if (urlStr.includes('upload.tiktok.com')) {
      binaryUploadAttempted = true;
      // Assert that onPostInitialized was called BEFORE binary upload was attempted
      assert.strictEqual(
        persistedPublishId,
        'new_init_publish_id_999',
        'publish_id MUST be persisted via onPostInitialized before binary upload starts!'
      );
      // Simulate binary upload success
      return {
        status: 200,
        ok: true,
        text: async () => 'OK',
      } as any;
    }
    if (urlStr.includes('/v2/post/publish/status/fetch/')) {
      return {
        ok: true,
        json: async () => ({
          data: {
            status: 'PROCESSING_UPLOAD',
          },
        }),
      } as any;
    }
    return originalFetch(url, init);
  };

  try {
    const freshPayload: PublishPayload = {
      caption: 'Test fresh video caption',
      mediaUrl: 'https://pub-test12345.r2.dev/sample.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PUBLIC',
      accessToken: 'act.test_token_fresh_999',
      platformAccountId: 'real_acc_id_999',
      isMock: false,
      onPostInitialized: async (publishId: string) => {
        persistedPublishId = publishId;
      },
    };

    const freshRes = await adapter.publishPost(freshPayload);
    assert.strictEqual(persistedPublishId, 'new_init_publish_id_999', 'publish_id must be received by callback');
    assert.strictEqual(binaryUploadAttempted, true, 'Binary upload should have executed');
    assert.strictEqual(freshRes.success, true, 'Delayed processing must be treated as successful handoff');
    assert.strictEqual(freshRes.status, 'PROCESSING', 'Status must be PROCESSING, never FAILED or RETRYING');
    assert.strictEqual(freshRes.externalPostId, 'new_init_publish_id_999', 'Must return initial publish_id');
    console.log('✔ Test 3 Passed: publish_id was persisted before binary upload, and delayed processing returned PROCESSING.\n');
  } finally {
    global.fetch = originalFetch;
  }

  // -------------------------------------------------------------
  // Test 4: Uncertain Network Response Handled As Pending Verification
  // -------------------------------------------------------------
  console.log('Test 4: Verifying Network Exception Handling (Pending Verification, No Duplicate Upload)...');
  (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = url.toString();
    if (urlStr.includes('pub-test12345.r2.dev')) {
      return {
        ok: true,
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer,
      } as any;
    }
    if (urlStr.includes('/v2/post/publish/creator_info/query/')) {
      return {
        ok: true,
        json: async () => ({ data: { privacy_level_options: ['PUBLIC_TO_EVERYONE'] } }),
      } as any;
    }
    if (urlStr.includes('/v2/post/publish/video/init/')) {
      return {
        ok: true,
        json: async () => ({
          data: {
            publish_id: 'network_glitch_pub_id_777',
            upload_url: 'https://upload.tiktok.com/binary_chunk_glitch',
          },
        }),
      } as any;
    }
    if (urlStr.includes('upload.tiktok.com')) {
      return { status: 200, ok: true, text: async () => 'OK' } as any;
    }
    if (urlStr.includes('/v2/post/publish/status/fetch/')) {
      // Simulate network timeout during status poll
      throw new Error('ETIMEDOUT: Connection timed out to open.tiktokapis.com');
    }
    return originalFetch(url, init);
  };

  try {
    let savedGlitchId = '';
    const glitchPayload: PublishPayload = {
      caption: 'Glitch caption',
      mediaUrl: 'https://pub-test12345.r2.dev/sample.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PUBLIC',
      accessToken: 'act.test_token_glitch',
      platformAccountId: 'real_acc_id_777',
      isMock: false,
      onPostInitialized: async (pubId) => {
        savedGlitchId = pubId;
      },
    };

    const glitchRes = await adapter.publishPost(glitchPayload);
    assert.strictEqual(savedGlitchId, 'network_glitch_pub_id_777', 'publish_id must have been captured');
    // Must NOT return FAILED with retryable error (which would cause worker to re-upload!)
    // Must return success: true with status: 'PROCESSING'
    assert.strictEqual(glitchRes.success, true, 'Must return success: true for pending verification');
    assert.strictEqual(glitchRes.status, 'PROCESSING', 'Must return status: PROCESSING');
    assert.strictEqual(glitchRes.externalPostId, 'network_glitch_pub_id_777', 'Must retain externalPostId');
    assert.ok(glitchRes.statusMessage?.includes('pending verification'), 'Status message must indicate pending verification');
    console.log('✔ Test 4 Passed: Network exception after initialization treated as pending verification (no duplicate upload).\n');
  } finally {
    global.fetch = originalFetch;
  }

  // -------------------------------------------------------------
  // Test 5: checkExistingPublishStatus Status Mapping
  // -------------------------------------------------------------
  console.log('Test 5: Verifying checkExistingPublishStatus mappings...');

  // 5a. SUCCESS -> PUBLISHED
  (global as any).fetch = async () => ({
    ok: true,
    json: async () => ({ data: { status: 'SUCCESS', public_post_id: 'post_111' } }),
  });
  const resSuccess = await adapter.checkExistingPublishStatus('pub_111', 'token_111');
  assert.strictEqual(resSuccess.status, 'PUBLISHED');
  assert.strictEqual(resSuccess.success, true);
  assert.ok(resSuccess.externalPostUrl?.includes('post_111'));

  // 5a-2. PUBLISH_COMPLETE -> PUBLISHED (Live TikTok Production API status)
  (global as any).fetch = async () => ({
    ok: true,
    json: async () => ({ data: { status: 'PUBLISH_COMPLETE', public_post_ids: ['post_complete_999'] } }),
  });
  const resComplete = await adapter.checkExistingPublishStatus('pub_complete_999', 'token_complete');
  assert.strictEqual(resComplete.status, 'PUBLISHED');
  assert.strictEqual(resComplete.success, true);
  assert.ok(resComplete.externalPostUrl?.includes('post_complete_999'));

  // 5b. SEND_TO_USER_INBOX -> INBOX_DRAFT
  (global as any).fetch = async () => ({
    ok: true,
    json: async () => ({ data: { status: 'SEND_TO_USER_INBOX' } }),
  });
  const resInbox = await adapter.checkExistingPublishStatus('pub_222', 'token_222');
  assert.strictEqual(resInbox.status, 'INBOX_DRAFT');
  assert.strictEqual(resInbox.success, true);

  // 5c. PROCESSING -> PROCESSING
  (global as any).fetch = async () => ({
    ok: true,
    json: async () => ({ data: { status: 'PROCESSING_UPLOAD' } }),
  });
  const resProcessing = await adapter.checkExistingPublishStatus('pub_333', 'token_333');
  assert.strictEqual(resProcessing.status, 'PROCESSING');
  assert.strictEqual(resProcessing.success, true);

  // 5d. FAILED -> FAILED
  (global as any).fetch = async () => ({
    ok: true,
    json: async () => ({ data: { status: 'FAILED', fail_reason: 'Copyright violation' } }),
  });
  const resFailed = await adapter.checkExistingPublishStatus('pub_444', 'token_444');
  assert.strictEqual(resFailed.status, 'FAILED');
  assert.strictEqual(resFailed.success, false);
  assert.ok(resFailed.errorMessage?.includes('Copyright violation'));

  // 5e. Network error during check -> PROCESSING (no re-upload triggered)
  (global as any).fetch = async () => {
    throw new Error('fetch failed: ECONNRESET');
  };
  const resNetErr = await adapter.checkExistingPublishStatus('pub_555', 'token_555');
  assert.strictEqual(resNetErr.status, 'PROCESSING');
  assert.strictEqual(resNetErr.success, true);
  assert.strictEqual(resNetErr.externalPostId, 'pub_555');

  console.log('✔ Test 5 Passed: All status mappings (PUBLISH_COMPLETE, SUCCESS, INBOX, PROCESSING, FAILED, NetError) behave correctly.\n');

  // -------------------------------------------------------------
  // Test 6: getPostStatus Enhanced Mapping
  // -------------------------------------------------------------
  console.log('Test 6: Verifying getPostStatus enhanced mapping...');
  (global as any).fetch = async () => ({
    ok: true,
    json: async () => ({ data: { status: 'SEND_TO_USER_INBOX', public_post_id: 'inbox_vid_123' } }),
  });
  const statusResInbox = await adapter.getPostStatus('pub_inbox_test', 'token_inbox');
  assert.strictEqual(statusResInbox.status, 'INBOX_DRAFT');
  assert.strictEqual(statusResInbox.publicPostId, 'inbox_vid_123');

  (global as any).fetch = async () => ({
    ok: true,
    json: async () => ({ data: { status: 'PUBLISHED', public_post_id: 'live_vid_789' } }),
  });
  const statusResPub = await adapter.getPostStatus('pub_live_test', 'token_live');
  assert.strictEqual(statusResPub.status, 'PUBLISHED');
  assert.strictEqual(statusResPub.publicPostId, 'live_vid_789');

  (global as any).fetch = async () => ({
    ok: true,
    json: async () => ({ data: { status: 'PUBLISH_COMPLETE', public_post_id: 'live_vid_999' } }),
  });
  const statusResPubComplete = await adapter.getPostStatus('pub_live_test_complete', 'token_complete');
  assert.strictEqual(statusResPubComplete.status, 'PUBLISHED');
  assert.strictEqual(statusResPubComplete.publicPostId, 'live_vid_999');

  console.log('✔ Test 6 Passed: getPostStatus cleanly handles PUBLISH_COMPLETE, INBOX_DRAFT, and PUBLISHED.\n');

  console.log('=== ALL 6 TIKTOK FIXES VERIFICATION TESTS PASSED SUCCESSFULLY! ===');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
