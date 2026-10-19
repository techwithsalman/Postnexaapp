import { TikTokAdapter } from '../integrations/tiktok';

async function runInteractionAndStatusTests() {
  console.log('================================================================');
  console.log('  POSTNEXA TIKTOK INTERACTION & STATUS POLLING VERIFICATION     ');
  console.log('================================================================\n');

  const adapter = new TikTokAdapter();
  const originalFetch = global.fetch;

  // [Test 1] Verify SELF_ONLY enforces disable_comment, disable_duet, disable_stitch
  console.log('[Test 1] Verifying SELF_ONLY disables all interactions in init payload...');
  let capturedInitBody: any = null;

  global.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = url.toString();

    if (urlStr.includes('/workspaces/') || urlStr.includes('.mp4')) {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-length': '1024' }),
        arrayBuffer: async () => new Uint8Array(1024).fill(0x61).buffer,
      } as any;
    }

    if (urlStr.includes('/v2/post/publish/creator_info/query/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          error: { code: 'ok', message: '' },
          data: {
            creator_username: 'postnexa',
            privacy_level_options: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
            comment_disabled: false,
            duet_disabled: false,
            stitch_disabled: false,
          },
        }),
      } as any;
    }

    if (urlStr.includes('/v2/post/publish/video/init/')) {
      capturedInitBody = JSON.parse(init?.body as string);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          error: { code: 'ok', message: '' },
          data: {
            publish_id: 'v_pub_self_only_test_001',
            upload_url: 'https://upload.tiktok.com/dummy_put_url',
          },
        }),
      } as any;
    }

    if (urlStr.includes('dummy_put_url')) {
      return { ok: true, status: 200, text: async () => '' } as any;
    }

    if (urlStr.includes('/v2/post/publish/status/fetch/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          error: { code: 'ok', message: '' },
          data: { status: 'SUCCESS', public_post_id: '723456789' },
        }),
      } as any;
    }

    return { ok: false, status: 404 } as any;
  }) as any;

  try {
    const res = await adapter.publishPost({
      caption: 'Self Only Test',
      visibility: 'SELF_ONLY',
      accessToken: 'valid_real_token',
      platformAccountId: 'act_1',
      mediaUrl: 'https://app.postnexa.world/api/media/workspaces/ws1/test.mp4',
      metadata: {
        // Even if an external request attempts to pass allowComments=true:
        allowComments: true,
        allowDuet: true,
        allowStitch: true,
      },
    });

    if (!capturedInitBody?.post_info) {
      throw new Error('post_info missing from video init request');
    }

    const { privacy_level, disable_comment, disable_duet, disable_stitch } = capturedInitBody.post_info;
    if (privacy_level !== 'SELF_ONLY') {
      throw new Error(`Expected privacy_level SELF_ONLY, got ${privacy_level}`);
    }
    if (disable_comment !== true || disable_duet !== true || disable_stitch !== true) {
      throw new Error(`Interactions were not disabled: comment=${disable_comment}, duet=${disable_duet}, stitch=${disable_stitch}`);
    }
    if (res.status !== 'PUBLISHED') {
      throw new Error(`Expected PUBLISHED status, got ${res.status}`);
    }

    console.log('✔ Test 1 Passed: SELF_ONLY successfully enforced disable_comment=true, disable_duet=true, disable_stitch=true.\n');
  } finally {
    global.fetch = originalFetch;
  }

  // [Test 2] Verify Polling Loop does NOT prematurely break on PROCESSING_UPLOAD
  console.log('[Test 2] Verifying polling loop continues past PROCESSING_UPLOAD to SUCCESS...');
  let pollAttempts = 0;

  global.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = url.toString();

    if (urlStr.includes('/workspaces/') || urlStr.includes('.mp4')) {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-length': '1024' }),
        arrayBuffer: async () => new Uint8Array(1024).fill(0x61).buffer,
      } as any;
    }

    if (urlStr.includes('/v2/post/publish/creator_info/query/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          error: { code: 'ok', message: '' },
          data: { creator_username: 'postnexa', privacy_level_options: ['SELF_ONLY'] },
        }),
      } as any;
    }

    if (urlStr.includes('/v2/post/publish/video/init/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          error: { code: 'ok', message: '' },
          data: {
            publish_id: 'v_pub_polling_test_002',
            upload_url: 'https://upload.tiktok.com/dummy_put_url',
          },
        }),
      } as any;
    }

    if (urlStr.includes('dummy_put_url')) {
      return { ok: true, status: 200, text: async () => '' } as any;
    }

    if (urlStr.includes('/v2/post/publish/status/fetch/')) {
      pollAttempts++;
      // Attempt 1 & 2: TikTok is still transcoding (PROCESSING_UPLOAD)
      // Attempt 3: TikTok confirms SUCCESS
      const returnStatus = pollAttempts < 3 ? 'PROCESSING_UPLOAD' : 'SUCCESS';
      return {
        ok: true,
        status: 200,
        json: async () => ({
          error: { code: 'ok', message: '' },
          data: { status: returnStatus, public_post_id: '723456789_published' },
        }),
      } as any;
    }

    return { ok: false, status: 404 } as any;
  }) as any;

  try {
    const res = await adapter.publishPost({
      caption: 'Polling Test',
      visibility: 'SELF_ONLY',
      accessToken: 'valid_real_token',
      platformAccountId: 'act_1',
      mediaUrl: 'https://app.postnexa.world/api/media/workspaces/ws1/test.mp4',
    });

    if (pollAttempts !== 3) {
      throw new Error(`Expected exactly 3 polling attempts until SUCCESS, got ${pollAttempts}`);
    }
    if (res.status !== 'PUBLISHED') {
      throw new Error(`Expected post to be marked PUBLISHED after SUCCESS, got ${res.status}`);
    }

    console.log(`✔ Test 2 Passed: Polled ${pollAttempts} times through PROCESSING_UPLOAD and completed with PUBLISHED status.\n`);
  } finally {
    global.fetch = originalFetch;
  }

  // [Test 3] Verify Existing publish_id never calls init or upload
  console.log('[Test 3] Verifying status query for existing publish_id never re-uploads...');
  let initCalled = false;
  let uploadCalled = false;
  let statusPollCalled = false;

  global.fetch = (async (url: string | URL | Request) => {
    const urlStr = url.toString();
    if (urlStr.includes('/video/init/')) {
      initCalled = true;
    }
    if (urlStr.includes('dummy_put_url')) {
      uploadCalled = true;
    }
    if (urlStr.includes('/v2/post/publish/status/fetch/')) {
      statusPollCalled = true;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          error: { code: 'ok', message: '' },
          data: { status: 'SUCCESS', public_post_id: '7999888' },
        }),
      } as any;
    }
    return { ok: false, status: 404 } as any;
  }) as any;

  try {
    const res = await adapter.publishPost({
      caption: 'Status Check Test',
      visibility: 'SELF_ONLY',
      accessToken: 'valid_real_token',
      platformAccountId: 'act_1',
      mediaUrl: 'https://app.postnexa.world/api/media/workspaces/ws1/test.mp4',
      existingExternalPostId: 'v_pub_already_existing_123',
    });

    if (initCalled) throw new Error('Video init was unexpectedly called during existing post check');
    if (uploadCalled) throw new Error('Binary upload was unexpectedly called during existing post check');
    if (!statusPollCalled) throw new Error('Status poll was not called for existing post');
    if (res.status !== 'PUBLISHED') throw new Error(`Expected PUBLISHED status, got ${res.status}`);

    console.log('✔ Test 3 Passed: Existing publish_id queried directly with zero init or upload calls.\n');
  } finally {
    global.fetch = originalFetch;
  }

  console.log('================================================================');
  console.log('  ALL TIKTOK INTERACTION & STATUS TESTS PASSED (3/3)!           ');
  console.log('================================================================\n');
}

runInteractionAndStatusTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
