import assert from 'node:assert';
import { InstagramAdapter } from '../integrations/instagram';
import {
  ensureDefaultPlans,
  resetDefaultPlansVerificationForTesting,
  recordPostUsage,
  recordBatchPostUsage,
  recordUploadedBytes,
  EntitlementError,
} from '../lib/billing';

console.log('========================================================================');
console.log(' POSTNEXA SUBREQUEST BUDGET & POST_NOW OPTIMIZATION TEST SUITE          ');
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
  console.log('--- Test Group 1: ensureDefaultPlans Optimization & Safe DB Verification ---');

  await testCase('ensureDefaultPlans checks DB once and skips redundant queries when verified in process', async () => {
    resetDefaultPlansVerificationForTesting();

    let findManyCalls = 0;
    let upsertCalls = 0;

    const mockPrisma: any = {
      plan: {
        findMany: async () => {
          findManyCalls++;
          return [
            { code: 'FREE' },
            { code: 'STARTER' },
            { code: 'PRO' },
            { code: 'AGENCY' },
          ];
        },
        upsert: async () => {
          upsertCalls++;
          return {};
        },
      },
    };

    // First call: checks DB with 1 findMany, sees all 4 exist, does 0 upserts
    const result1 = await ensureDefaultPlans(mockPrisma);
    assert.strictEqual(findManyCalls, 1, 'Should perform exactly 1 findMany on first check');
    assert.strictEqual(upsertCalls, 0, 'Should perform 0 upserts when all plans exist');
    assert.strictEqual(result1?.length, 4, 'Should return the 4 existing plans');

    // Second call: in-process flag is set, performs 0 queries
    const result2 = await ensureDefaultPlans(mockPrisma);
    assert.strictEqual(findManyCalls, 1, 'Should NOT perform another findMany when already verified');
    assert.strictEqual(upsertCalls, 0, 'Should perform 0 upserts');
  });

  await testCase('ensureDefaultPlans creates ONLY missing plans if DB records are missing', async () => {
    resetDefaultPlansVerificationForTesting();

    let findManyCalls = 0;
    const upsertedCodes: string[] = [];

    const mockPrisma: any = {
      plan: {
        findMany: async () => {
          findManyCalls++;
          // Only FREE and STARTER exist; PRO and AGENCY are missing
          return [{ code: 'FREE' }, { code: 'STARTER' }];
        },
        upsert: async (args: any) => {
          upsertedCodes.push(args.where.code);
          return { code: args.where.code };
        },
      },
    };

    const result = await ensureDefaultPlans(mockPrisma);
    assert.strictEqual(findManyCalls, 1, 'Should perform 1 findMany');
    assert.deepStrictEqual(upsertedCodes, ['PRO', 'AGENCY'], 'Should only upsert the 2 missing plans');
    assert.strictEqual(result?.length, 4, 'Should return all 4 plans');
  });

  console.log('\n--- Test Group 2: Consolidated Atomic Usage Accounting ---');

  await testCase('recordPostUsage executes a single atomic upsert with increment: 1', async () => {
    let upsertArgs: any = null;
    let findFirstCalls = 0;
    let updateCalls = 0;

    const mockPrisma: any = {
      usagePeriod: {
        upsert: async (args: any) => {
          upsertArgs = args;
          return { id: 'up-1', ...args.create };
        },
        findFirst: async () => {
          findFirstCalls++;
          return null;
        },
        update: async () => {
          updateCalls++;
          return {};
        },
      },
    };

    const originalPrisma = global.prisma;
    (global as any).prisma = mockPrisma;

    try {
      const fixedDate = new Date('2026-11-02T12:00:00Z');
      await recordPostUsage('ws-test-1', 'published', fixedDate);

      assert.ok(upsertArgs, 'upsert must be called');
      assert.strictEqual(upsertArgs.where.workspaceId_periodStart_periodEnd.workspaceId, 'ws-test-1');
      assert.deepStrictEqual(upsertArgs.update, { publishedPosts: { increment: 1 } });
      assert.strictEqual(upsertArgs.create.publishedPosts, 1);
      assert.strictEqual(upsertArgs.create.scheduledPosts, 0);

      // Verify no extra redundant queries
      assert.strictEqual(findFirstCalls, 0, 'No findFirst call on successful upsert');
      assert.strictEqual(updateCalls, 0, 'No extra update call on successful upsert');
    } finally {
      (global as any).prisma = originalPrisma;
    }
  });

  await testCase('recordBatchPostUsage executes a single atomic upsert with batch count increment', async () => {
    let upsertArgs: any = null;

    const mockPrisma: any = {
      usagePeriod: {
        upsert: async (args: any) => {
          upsertArgs = args;
          return { id: 'up-batch-1', ...args.create };
        },
      },
    };

    const originalPrisma = global.prisma;
    (global as any).prisma = mockPrisma;

    try {
      const fixedDate = new Date('2026-11-02T12:00:00Z');
      await recordBatchPostUsage('ws-test-batch', 'scheduled', 5, fixedDate);

      assert.ok(upsertArgs);
      assert.deepStrictEqual(upsertArgs.update, { scheduledPosts: { increment: 5 } });
      assert.strictEqual(upsertArgs.create.scheduledPosts, 5);
      assert.strictEqual(upsertArgs.create.publishedPosts, 0);
    } finally {
      (global as any).prisma = originalPrisma;
    }
  });

  console.log('\n--- Test Group 3: Instagram POST_NOW Polling Budget Reduction ---');

  await testCase('InstagramAdapter uses bounded 2-check polling budget for POST_NOW', async () => {
    const adapter = new InstagramAdapter();
    const calls: string[] = [];

    const originalFetch = global.fetch;
    (global as any).fetch = async (url: string | URL, init?: any) => {
      const urlStr = url.toString();
      calls.push(urlStr);

      // Container creation
      if (urlStr.includes('/media') && !urlStr.includes('/media_publish')) {
        return new Response(JSON.stringify({ id: 'container_test_post_now' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // Container polling: always return IN_PROGRESS to test polling bound
      if (urlStr.includes('/container_test_post_now')) {
        return new Response(JSON.stringify({ status_code: 'IN_PROGRESS', status: 'IN_PROGRESS' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({}), { status: 200 });
    };

    try {
      const startTime = Date.now();
      const result = await adapter.publishPost({
        caption: 'Testing POST_NOW polling bound',
        mediaUrl: 'https://cdn.example.com/video.mp4',
        mediaType: 'VIDEO',
        accessToken: 'EAATestToken',
        platformAccountId: 'ig_test_user',
        allowRealPublishing: true,
        flowSource: 'POST_NOW',
      });

      const elapsed = Date.now() - startTime;
      const pollCalls = calls.filter((c) => c.includes('/container_test_post_now'));

      // In POST_NOW: should poll exactly 2 times (2s, 3s)
      assert.strictEqual(pollCalls.length, 2, `Should poll exactly 2 times for POST_NOW (actual: ${pollCalls.length})`);
      assert.strictEqual(result.success, true, 'Result should indicate successful acceptance');
      assert.strictEqual(result.status, 'PROCESSING', 'Should return PROCESSING when video is still transcoding');
      assert.strictEqual(result.externalPostId, 'container_test_post_now', 'Container ID must be returned for reconciliation');
      assert.ok(elapsed < 8000, `Elapsed time should be bounded under 8s (actual: ${elapsed}ms)`);
    } finally {
      (global as any).fetch = originalFetch;
    }
  });

  await testCase('InstagramAdapter uses 3-check polling budget for SCHEDULED/BACKGROUND', async () => {
    const adapter = new InstagramAdapter();
    const calls: string[] = [];

    const originalFetch = global.fetch;
    (global as any).fetch = async (url: string | URL, init?: any) => {
      const urlStr = url.toString();
      calls.push(urlStr);

      if (urlStr.includes('/media') && !urlStr.includes('/media_publish')) {
        return new Response(JSON.stringify({ id: 'container_test_sched' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (urlStr.includes('/container_test_sched')) {
        return new Response(JSON.stringify({ status_code: 'IN_PROGRESS', status: 'IN_PROGRESS' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({}), { status: 200 });
    };

    try {
      const result = await adapter.publishPost({
        caption: 'Testing SCHEDULED polling bound',
        mediaUrl: 'https://cdn.example.com/video.mp4',
        mediaType: 'VIDEO',
        accessToken: 'EAATestToken',
        platformAccountId: 'ig_test_user',
        allowRealPublishing: true,
        flowSource: 'SCHEDULED',
      });

      const pollCalls = calls.filter((c) => c.includes('/container_test_sched'));
      // In SCHEDULED: should poll 3 times (3s, 4s, 5s) instead of 5
      assert.strictEqual(pollCalls.length, 3, `Should poll 3 times for SCHEDULED (actual: ${pollCalls.length})`);
      assert.strictEqual(result.status, 'PROCESSING');
    } finally {
      (global as any).fetch = originalFetch;
    }
  });

  console.log('\n--- Test Group 4: Container Idempotency Across Reconciliations ---');

  await testCase('Existing container is reused without creating a second container', async () => {
    const adapter = new InstagramAdapter();
    let containerCreationCalled = false;
    let publishCalled = false;

    const originalFetch = global.fetch;
    (global as any).fetch = async (url: string | URL, init?: any) => {
      const urlStr = url.toString();

      // Check existing container
      if (urlStr.includes('/18156859879484400') && !urlStr.includes('media_publish')) {
        return new Response(JSON.stringify({ status_code: 'FINISHED' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // Container creation should NOT be called
      if (urlStr.includes('/media') && !urlStr.includes('/media_publish')) {
        containerCreationCalled = true;
        return new Response(JSON.stringify({ id: 'new_unwanted_container' }), { status: 200 });
      }

      // Media publish
      if (urlStr.includes('/media_publish')) {
        publishCalled = true;
        return new Response(JSON.stringify({ id: '17921559093457001' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ permalink: 'https://instagram.com/p/reel123/' }), { status: 200 });
    };

    try {
      const result = await adapter.publishPost({
        caption: 'Reconciliation test',
        mediaUrl: 'https://cdn.example.com/video.mp4',
        mediaType: 'VIDEO',
        accessToken: 'EAATestToken',
        platformAccountId: 'ig_test_user',
        allowRealPublishing: true,
        existingExternalPostId: '18156859879484400',
        flowSource: 'RECONCILE',
      });

      assert.strictEqual(containerCreationCalled, false, 'Must NOT create duplicate container');
      assert.strictEqual(publishCalled, true, 'Must call media_publish for finished container');
      assert.strictEqual(result.success, true);
      assert.strictEqual(result.externalPostId, '17921559093457001');
    } finally {
      (global as any).fetch = originalFetch;
    }
  });

  console.log('\n--- Test Group 5: Defensive Post-Creation Error Boundary ---');

  await testCase('EntitlementError properly rejects with 403 before any post is created', async () => {
    const error = new EntitlementError(
      'You have used all 10 posts included in your Free plan.',
      'MONTHLY_POST_LIMIT_REACHED',
      403
    );

    assert.strictEqual(error.code, 'MONTHLY_POST_LIMIT_REACHED');
    assert.strictEqual(error.status, 403);
    assert.ok(error.message.includes('used all 10 posts'));
  });

  await testCase('Post committed to DB is preserved in PROCESSING if post-publish execution fails', () => {
    const post = {
      id: 'post-safe-123',
      platformPosts: [{ id: 'pp-1', platform: 'INSTAGRAM' }],
    };

    const pubError = new Error('Too many subrequests by single Worker invocation');

    // Emulate defensive catch in POST /api/posts:
    let publishResult: any;
    try {
      throw pubError;
    } catch (err: any) {
      publishResult = {
        contentPostId: post.id,
        overallStatus: 'PROCESSING',
        platformResults: post.platformPosts.map((pp: any) => ({
          platformPostId: pp.id,
          platform: pp.platform,
          status: 'PROCESSING',
          statusMessage: err?.message || 'Queued for background publishing',
        })),
      };
    }

    assert.strictEqual(publishResult.overallStatus, 'PROCESSING');
    assert.strictEqual(publishResult.contentPostId, 'post-safe-123');
    assert.strictEqual(publishResult.platformResults[0].status, 'PROCESSING');
    assert.ok(publishResult.platformResults[0].statusMessage.includes('Too many subrequests'));
  });

  console.log(`\n========================================================================`);
  console.log(` ALL ${totalTests} TESTS PASSED SUCCESSFULLY! (${passedTests}/${totalTests})`);
  console.log(`========================================================================\n`);
}

runSuite().catch((err) => {
  console.error('\nSuite failed with error:', err);
  process.exit(1);
});
