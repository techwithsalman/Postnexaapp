import assert from 'assert';
import prisma from '../lib/prisma';
import { PublishingEngine } from '../lib/queue/publisher';
import { encryptToken } from '../lib/crypto';

// Setup required environment for crypto & mock isolation
process.env.ENCRYPTION_KEY = '01234567890123456789012345678901';
process.env.DISABLE_REAL_PUBLISHING = 'false';
process.env.STAGING_MODE = 'false';
process.env.MOCK_API_MODE = 'false';
process.env.R2_PUBLIC_DOMAIN = 'https://pub-test12345.r2.dev';

/**
 * In-memory isolated database state representation for the concurrency test
 */
interface InMemoryDbState {
  workspace: {
    id: string;
    status: string;
    suspendedReason: string | null;
  };
  contentPost: {
    id: string;
    workspaceId: string;
    userId: string;
    title: string | null;
    masterCaption: string;
    status: string;
    scheduledFor: Date | null;
    publishedAt: Date | null;
    timezone: string;
    mediaAssetId: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  mediaAsset: {
    id: string;
    workspaceId: string;
    url: string;
    mimeType: string;
    size: number;
    filename: string;
    originalName: string;
    status: string;
  };
  socialAccount: {
    id: string;
    platform: string;
    platformAccountId: string;
    username: string;
    name: string;
    status: string;
    isMock: boolean;
  };
  token: {
    id: string;
    socialAccountId: string;
    accessToken: string;
    refreshToken: string;
    expiresAt: Date;
  };
  platformPost: {
    id: string;
    contentPostId: string;
    socialAccountId: string;
    platform: string;
    customCaption: string | null;
    hashtags: string | null;
    contentType: string | null;
    visibility: string | null;
    metadata: string | null;
    status: string;
    externalPostId: string | null;
    externalPostUrl: string | null;
    errorMessage: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  publishingJobs: any[];
  publishingAttempts: any[];
}

function createFreshDbState(): InMemoryDbState {
  const now = new Date();
  return {
    workspace: {
      id: 'ws_concurrency_test',
      status: 'ACTIVE',
      suspendedReason: null,
    },
    contentPost: {
      id: 'cp_concurrency_test',
      workspaceId: 'ws_concurrency_test',
      userId: 'user_123',
      title: 'Concurrency Test Post',
      masterCaption: 'Testing TikTok Concurrency Deduplication #postnexa',
      status: 'SCHEDULED',
      scheduledFor: null,
      publishedAt: null,
      timezone: 'UTC',
      mediaAssetId: 'media_123',
      createdAt: now,
      updatedAt: now,
    },
    mediaAsset: {
      id: 'media_123',
      workspaceId: 'ws_concurrency_test',
      url: 'https://test-bucket.r2.cloudflarestorage.com/workspaces/ws_concurrency_test/test-concurrency.mp4',
      mimeType: 'video/mp4',
      size: 1024,
      filename: 'test-concurrency.mp4',
      originalName: 'test-concurrency.mp4',
      status: 'READY',
    },
    socialAccount: {
      id: 'acc_tt_concurrent',
      platform: 'TIKTOK',
      platformAccountId: 'tt_acc_concurrent_123',
      username: 'concurrent_creator',
      name: 'Concurrent Creator',
      status: 'CONNECTED',
      isMock: false,
    },
    token: {
      id: 'tok_tt_concurrent',
      socialAccountId: 'acc_tt_concurrent',
      accessToken: encryptToken('act.valid_concurrent_test_token'),
      refreshToken: encryptToken('rft.valid_concurrent_refresh_token'),
      expiresAt: new Date(Date.now() + 86400 * 1000), // Valid for 24 hours
    },
    platformPost: {
      id: 'pp_tt_concurrent',
      contentPostId: 'cp_concurrency_test',
      socialAccountId: 'acc_tt_concurrent',
      platform: 'TIKTOK',
      customCaption: 'Testing TikTok Concurrency Deduplication #postnexa',
      hashtags: '#postnexa',
      contentType: 'POST',
      visibility: 'PUBLIC_TO_EVERYONE',
      metadata: JSON.stringify({ postMode: 'DIRECT' }),
      status: 'SCHEDULED',
      externalPostId: null,
      externalPostUrl: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    },
    publishingJobs: [],
    publishingAttempts: [],
  };
}

let db: InMemoryDbState;

// Store original prisma and fetch references
const originalPrisma = {
  workspace: { ...prisma.workspace },
  contentPost: { ...prisma.contentPost },
  platformPost: { ...prisma.platformPost },
  mediaAsset: { ...prisma.mediaAsset },
  publishingJob: { ...prisma.publishingJob },
  publishingAttempt: { ...prisma.publishingAttempt },
  activityLog: { ...prisma.activityLog },
  notification: { ...prisma.notification },
};
const originalFetch = global.fetch;

function setupPrismaMocks() {
  (prisma.workspace as any).findUnique = async (args: any) => {
    if (args.where.id === db.workspace.id) return { ...db.workspace };
    return null;
  };

  (prisma.contentPost as any).findUnique = async (args: any) => {
    if (args.where.id === db.contentPost.id) {
      return {
        ...db.contentPost,
        mediaAsset: { ...db.mediaAsset },
        platformPosts: [
          {
            ...db.platformPost,
            socialAccount: {
              ...db.socialAccount,
              token: { ...db.token },
            },
          },
        ],
      };
    }
    return null;
  };

  (prisma.contentPost as any).update = async (args: any) => {
    if (args.where.id === db.contentPost.id) {
      Object.assign(db.contentPost, args.data);
      return { ...db.contentPost };
    }
    return null;
  };

  (prisma.mediaAsset as any).findUnique = async (args: any) => {
    if (args.where.id === db.mediaAsset.id) {
      return { ...db.mediaAsset };
    }
    return null;
  };

  (prisma.mediaAsset as any).update = async (args: any) => {
    if (args.where.id === db.mediaAsset.id) {
      Object.assign(db.mediaAsset, args.data);
      return { ...db.mediaAsset };
    }
    return null;
  };

  (prisma.platformPost as any).findUnique = async (args: any) => {
    if (args.where.id === db.platformPost.id) {
      return { ...db.platformPost };
    }
    return null;
  };

  // Atomic updateMany implementation simulating database-level transactional row lock
  (prisma.platformPost as any).updateMany = async (args: any) => {
    const where = args.where;
    if (where.id !== db.platformPost.id) return { count: 0 };

    let matches = true;

    if (where.status) {
      if (typeof where.status === 'string') {
        if (db.platformPost.status !== where.status) matches = false;
      } else if (where.status.in) {
        if (!where.status.in.includes(db.platformPost.status)) matches = false;
      }
    }

    if (where.externalPostId !== undefined) {
      if (where.externalPostId === null && db.platformPost.externalPostId !== null) matches = false;
      if (where.externalPostId?.not === null && db.platformPost.externalPostId === null) matches = false;
    }

    if (where.updatedAt?.lte) {
      if (db.platformPost.updatedAt > where.updatedAt.lte) matches = false;
    }

    if (matches) {
      Object.assign(db.platformPost, args.data);
      return { count: 1 };
    }

    return { count: 0 };
  };

  (prisma.platformPost as any).update = async (args: any) => {
    if (args.where.id === db.platformPost.id) {
      Object.assign(db.platformPost, args.data);
      return { ...db.platformPost };
    }
    return null;
  };

  (prisma.publishingJob as any).findFirst = async (args: any) => {
    return db.publishingJobs.find((j) => j.platformPostId === args.where.platformPostId) || null;
  };

  (prisma.publishingJob as any).create = async (args: any) => {
    const newJob = { id: `job_${Date.now()}_${Math.random()}`, ...args.data };
    db.publishingJobs.push(newJob);
    return newJob;
  };

  (prisma.publishingJob as any).update = async (args: any) => {
    const job = db.publishingJobs.find((j) => j.id === args.where.id);
    if (job) {
      Object.assign(job, args.data);
      return job;
    }
    return null;
  };

  (prisma.publishingAttempt as any).create = async (args: any) => {
    const attempt = { id: `att_${Date.now()}`, ...args.data };
    db.publishingAttempts.push(attempt);
    return attempt;
  };

  (prisma.activityLog as any).create = async () => ({ id: 'act_log_mock' });
  (prisma.notification as any).create = async () => ({ id: 'notif_mock' });
}

function restorePrismaMocks() {
  Object.assign(prisma.workspace, originalPrisma.workspace);
  Object.assign(prisma.contentPost, originalPrisma.contentPost);
  Object.assign(prisma.platformPost, originalPrisma.platformPost);
  Object.assign(prisma.mediaAsset, originalPrisma.mediaAsset);
  Object.assign(prisma.publishingJob, originalPrisma.publishingJob);
  Object.assign(prisma.publishingAttempt, originalPrisma.publishingAttempt);
  Object.assign(prisma.activityLog, originalPrisma.activityLog);
  Object.assign(prisma.notification, originalPrisma.notification);
  global.fetch = originalFetch;
}

async function runConcurrencyTests() {
  console.log('================================================================');
  console.log('   POSTNEXA TIKTOK CONCURRENCY & DEDUPLICATION TEST SUITE       ');
  console.log('================================================================\n');

  setupPrismaMocks();

  try {
    // --------------------------------------------------------------------------
    // Test 1: Simulate Two Workers Publishing the Same TikTok Post Simultaneously
    // --------------------------------------------------------------------------
    console.log('--- TEST 1: Simultaneous Workers Publishing Same PlatformPost ---');
    db = createFreshDbState();

    let initCallCount = 0;
    let binaryUploadCallCount = 0;
    let statusFetchCount = 0;
    const generatedPublishId = 'v_pub_concurrent_uniq_999';

    (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();

      // Mock media download
      if (urlStr.includes('test-concurrency.mp4')) {
        return {
          ok: true,
          arrayBuffer: async () => new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer,
        } as any;
      }

      // Mock creator info
      if (urlStr.includes('/v2/post/publish/creator_info/query/')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              creator_username: 'concurrent_creator',
              creator_nickname: 'Concurrent Creator',
              privacy_level_options: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
            },
            error: { code: 'ok' },
          }),
        } as any;
      }

      // Mock TikTok Video Init
      if (urlStr.includes('/v2/post/publish/video/init/')) {
        initCallCount++;
        // Simulate realistic network delay to test concurrency window
        await new Promise((res) => setTimeout(res, 80));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              publish_id: generatedPublishId,
              upload_url: 'https://open-upload.tiktokapis.com/video/?upload_token=mock_tok_123',
            },
            error: { code: 'ok' },
          }),
        } as any;
      }

      // Mock Binary Upload (PUT)
      if (urlStr.includes('open-upload.tiktokapis.com/video/')) {
        binaryUploadCallCount++;
        assert.strictEqual(init?.method, 'PUT', 'Upload must be HTTP PUT');
        return {
          ok: true,
          status: 200,
          text: async () => 'OK',
        } as any;
      }

      // Mock Status Polling
      if (urlStr.includes('/v2/post/publish/status/fetch/')) {
        statusFetchCount++;
        return {
          ok: true,
          json: async () => ({
            data: {
              status: 'SUCCESS',
              public_post_id: '7999888777666555444',
            },
            error: { code: 'ok' },
          }),
        } as any;
      }

      return originalFetch(url, init);
    };

    console.log('Launching Worker 1 and Worker 2 concurrently via Promise.all...');
    const [worker1Result, worker2Result] = await Promise.all([
      PublishingEngine.publishContentPost(db.contentPost.id),
      PublishingEngine.publishContentPost(db.contentPost.id),
    ]);

    console.log(`Worker 1 Overall Status: ${worker1Result.overallStatus}`);
    console.log(`Worker 2 Overall Status: ${worker2Result.overallStatus}`);
    console.log(`TikTok Video Init Calls: ${initCallCount}`);
    console.log(`TikTok Binary Upload Calls: ${binaryUploadCallCount}`);
    console.log(`Persisted DB externalPostId: ${db.platformPost.externalPostId}`);
    console.log(`Final DB PlatformPost Status: ${db.platformPost.status}`);

    // VERIFICATION:
    assert.strictEqual(initCallCount, 1, 'CRITICAL: TikTok video/init must be called EXACTLY ONCE across both workers!');
    assert.strictEqual(binaryUploadCallCount, 1, 'CRITICAL: TikTok binary upload must be called EXACTLY ONCE across both workers!');
    assert.strictEqual(db.platformPost.externalPostId, generatedPublishId, 'publish_id must be safely persisted in the database');
    assert.strictEqual(db.platformPost.status, 'PUBLISHED', 'PlatformPost must end in PUBLISHED status');
    assert.ok(
      worker1Result.overallStatus === 'PUBLISHED' || worker1Result.overallStatus === 'PROCESSING',
      'Worker 1 must report valid publishing status'
    );
    assert.ok(
      worker2Result.overallStatus === 'PUBLISHED' || worker2Result.overallStatus === 'PROCESSING',
      'Worker 2 must report valid publishing status'
    );
    console.log('✔ Test 1 PASSED: Strict mutual exclusion achieved. Zero duplicate init or uploads under simultaneous execution.\n');

    // --------------------------------------------------------------------------
    // Test 2: Reusing Already-Persisted publish_id (No Re-init, No Re-upload)
    // --------------------------------------------------------------------------
    console.log('--- TEST 2: Reusing Existing publish_id (Idempotent Status Check) ---');
    db = createFreshDbState();
    // Simulate post that already received publish_id from earlier step
    const existingPublishId = 'v_pub_already_initialized_777';
    db.platformPost.status = 'PROCESSING';
    db.platformPost.externalPostId = existingPublishId;

    initCallCount = 0;
    binaryUploadCallCount = 0;
    statusFetchCount = 0;

    (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.includes('/v2/post/publish/video/init/')) {
        initCallCount++;
        throw new Error('FATAL REGRESSION: video/init was called when externalPostId was already present!');
      }
      if (urlStr.includes('open-upload.tiktokapis.com/video/')) {
        binaryUploadCallCount++;
        throw new Error('FATAL REGRESSION: binary upload was called when externalPostId was already present!');
      }
      if (urlStr.includes('/v2/post/publish/status/fetch/')) {
        statusFetchCount++;
        return {
          ok: true,
          json: async () => ({
            data: {
              status: 'SUCCESS',
              public_post_id: '7111222333444555666',
            },
            error: { code: 'ok' },
          }),
        } as any;
      }
      return originalFetch(url, init);
    };

    const idempotentResult = await PublishingEngine.publishContentPost(db.contentPost.id);

    console.log(`Idempotent Overall Status: ${idempotentResult.overallStatus}`);
    console.log(`TikTok Video Init Calls: ${initCallCount}`);
    console.log(`TikTok Binary Upload Calls: ${binaryUploadCallCount}`);
    console.log(`Status Poll Calls: ${statusFetchCount}`);
    console.log(`Persisted DB externalPostId: ${db.platformPost.externalPostId}`);

    assert.strictEqual(initCallCount, 0, 'video/init must NOT be called when publish_id exists');
    assert.strictEqual(binaryUploadCallCount, 0, 'binary upload must NOT be called when publish_id exists');
    assert.strictEqual(statusFetchCount >= 1, true, 'Status fetch must be called to reconcile existing publish_id');
    assert.strictEqual(db.platformPost.externalPostId, existingPublishId, 'Existing publish_id must be preserved');
    assert.strictEqual(db.platformPost.status, 'PUBLISHED', 'Status must be updated to PUBLISHED');
    console.log('✔ Test 2 PASSED: Existing publish_id cleanly reused without re-initializing or re-uploading.\n');

    // --------------------------------------------------------------------------
    // Test 3: Network Failure During video/init Before publish_id Is Received
    // --------------------------------------------------------------------------
    console.log('--- TEST 3: Network Failure Before publish_id Received ---');
    db = createFreshDbState();

    initCallCount = 0;
    binaryUploadCallCount = 0;

    (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();

      if (urlStr.includes('test-concurrency.mp4')) {
        return {
          ok: true,
          arrayBuffer: async () => new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer,
        } as any;
      }

      if (urlStr.includes('/v2/post/publish/creator_info/query/')) {
        return {
          ok: true,
          json: async () => ({
            data: { creator_username: 'concurrent_creator' },
            error: { code: 'ok' },
          }),
        } as any;
      }

      // Simulate network failure: TikTok server accepted the connection, but network dropped before response arrived
      if (urlStr.includes('/v2/post/publish/video/init/')) {
        initCallCount++;
        throw new TypeError('fetch failed: Connection reset by peer (ECONNRESET)');
      }

      if (urlStr.includes('open-upload.tiktokapis.com/video/')) {
        binaryUploadCallCount++;
        return { ok: true, text: async () => 'OK' } as any;
      }

      return originalFetch(url, init);
    };

    const failResult = await PublishingEngine.publishContentPost(db.contentPost.id);

    console.log(`Fail Test Overall Status: ${failResult.overallStatus}`);
    console.log(`TikTok Video Init Calls: ${initCallCount}`);
    console.log(`TikTok Binary Upload Calls: ${binaryUploadCallCount}`);
    console.log(`Persisted DB externalPostId: ${db.platformPost.externalPostId}`);
    console.log(`DB PlatformPost Status: ${db.platformPost.status}`);
    console.log(`DB PlatformPost Error Message: ${db.platformPost.errorMessage}`);

    // VERIFICATION:
    assert.strictEqual(initCallCount, 1, 'video/init was attempted once');
    assert.strictEqual(binaryUploadCallCount, 0, 'Binary upload MUST NEVER occur when init fails or times out!');
    assert.strictEqual(db.platformPost.externalPostId, null, 'No broken publish_id should be stored in DB');
    assert.strictEqual(db.platformPost.status, 'RETRYING', 'Should be placed in RETRYING state with backoff');
    assert.ok(db.platformPost.errorMessage?.includes('Retry scheduled'), 'Error message must reflect retry schedule');
    console.log('✔ Test 3 PASSED: Pre-publish_id network failure handled safely. Zero binary uploads. No corrupt publish_id.\n');

    // --------------------------------------------------------------------------
    // Test 4: Subsequent Retry After Network Restoration Does Not Duplicate
    // --------------------------------------------------------------------------
    console.log('--- TEST 4: Safe Self-Healing Retry After Network Restoration ---');
    // Now network is restored. Worker runs retry for the RETRYING post.
    const retryPublishId = 'v_pub_after_network_restored_555';

    (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();

      if (urlStr.includes('test-concurrency.mp4')) {
        return {
          ok: true,
          arrayBuffer: async () => new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer,
        } as any;
      }

      if (urlStr.includes('/v2/post/publish/creator_info/query/')) {
        return {
          ok: true,
          json: async () => ({
            data: { creator_username: 'concurrent_creator' },
            error: { code: 'ok' },
          }),
        } as any;
      }

      if (urlStr.includes('/v2/post/publish/video/init/')) {
        initCallCount++;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              publish_id: retryPublishId,
              upload_url: 'https://open-upload.tiktokapis.com/video/?upload_token=mock_tok_retry',
            },
            error: { code: 'ok' },
          }),
        } as any;
      }

      if (urlStr.includes('open-upload.tiktokapis.com/video/')) {
        binaryUploadCallCount++;
        return { ok: true, status: 200, text: async () => 'OK' } as any;
      }

      if (urlStr.includes('/v2/post/publish/status/fetch/')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              status: 'SUCCESS',
              public_post_id: '7555444333222111000',
            },
            error: { code: 'ok' },
          }),
        } as any;
      }

      return originalFetch(url, init);
    };

    const retryResult = await PublishingEngine.publishContentPost(db.contentPost.id);

    console.log(`Retry Overall Status: ${retryResult.overallStatus}`);
    console.log(`Total TikTok Video Init Calls (across test 3 + 4): ${initCallCount}`);
    console.log(`Total TikTok Binary Upload Calls (across test 3 + 4): ${binaryUploadCallCount}`);
    console.log(`Persisted DB externalPostId: ${db.platformPost.externalPostId}`);
    console.log(`DB PlatformPost Status: ${db.platformPost.status}`);

    // In Test 3 binaryUploadCallCount was 0. In Test 4 exactly 1 upload happened.
    assert.strictEqual(binaryUploadCallCount, 1, 'Exactly ONE binary upload must occur across the entire lifecycle');
    assert.strictEqual(db.platformPost.externalPostId, retryPublishId, 'Retry publish_id must be persisted');
    assert.strictEqual(db.platformPost.status, 'PUBLISHED', 'Post must successfully transition to PUBLISHED');
    console.log('✔ Test 4 PASSED: Safe retry cleanly executed. Exactly one binary upload was made in total.\n');

    console.log('================================================================');
    console.log('   ALL 4 CONCURRENCY & DEDUPLICATION TESTS PASSED SUCCESSFULLY! ');
    console.log('================================================================\n');
  } finally {
    restorePrismaMocks();
  }
}

runConcurrencyTests().catch((err) => {
  console.error('\n❌ CONCURRENCY TEST SUITE FAILED:', err);
  process.exit(1);
});
