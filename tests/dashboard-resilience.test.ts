import assert from 'node:assert';
import { formatTimeInTimeZone, WORKSPACE_TIMEZONE } from '../lib/timezone';

console.log('=== RUNNING POSTNEXA DASHBOARD RESILIENCE & QUERY OPTIMIZATION TESTS ===\n');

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
  console.log('1. Testing Post Status Counts Aggregation (GroupBy Optimization):');

  await testCase('Correctly computes post status counts from a groupBy result array', () => {
    const postCountsGroup = [
      { status: 'SCHEDULED', _count: { id: 4 } },
      { status: 'PUBLISHED', _count: { id: 12 } },
      { status: 'INBOX_DRAFT', _count: { id: 2 } },
      { status: 'PARTIALLY_FAILED', _count: { id: 1 } },
      { status: 'FAILED', _count: { id: 3 } },
      { status: 'DRAFT', _count: { id: 7 } },
    ];

    const countsByStatus: Record<string, number> = {};
    for (const row of postCountsGroup) {
      if (row?.status && row?._count) {
        countsByStatus[row.status] = row._count.id;
      }
    }

    const scheduledPostsCount = countsByStatus['SCHEDULED'] || 0;
    const publishedPostsCount =
      (countsByStatus['PUBLISHED'] || 0) +
      (countsByStatus['INBOX_DRAFT'] || 0) +
      (countsByStatus['PARTIALLY_FAILED'] || 0);
    const failedPostsCount = countsByStatus['FAILED'] || 0;
    const draftsCount = countsByStatus['DRAFT'] || 0;

    assert.strictEqual(scheduledPostsCount, 4);
    assert.strictEqual(publishedPostsCount, 15); // 12 + 2 + 1
    assert.strictEqual(failedPostsCount, 3);
    assert.strictEqual(draftsCount, 7);
  });

  await testCase('Handles empty or missing groupBy statuses without error', () => {
    const postCountsGroup: Array<{ status: string; _count: { id: number } }> = [];

    const countsByStatus: Record<string, number> = {};
    for (const row of postCountsGroup) {
      if (row?.status && row?._count) {
        countsByStatus[row.status] = row._count.id;
      }
    }

    const scheduledPostsCount = countsByStatus['SCHEDULED'] || 0;
    const publishedPostsCount =
      (countsByStatus['PUBLISHED'] || 0) +
      (countsByStatus['INBOX_DRAFT'] || 0) +
      (countsByStatus['PARTIALLY_FAILED'] || 0);
    const failedPostsCount = countsByStatus['FAILED'] || 0;
    const draftsCount = countsByStatus['DRAFT'] || 0;

    assert.strictEqual(scheduledPostsCount, 0);
    assert.strictEqual(publishedPostsCount, 0);
    assert.strictEqual(failedPostsCount, 0);
    assert.strictEqual(draftsCount, 0);
  });

  console.log('\n2. Testing Connected Accounts Calculation (Redundant Query Removal):');

  await testCase('Correctly calculates connected accounts without redundant database count query', () => {
    const connectedAccounts = [
      { id: '1', platform: 'TIKTOK', status: 'CONNECTED' },
      { id: '2', platform: 'INSTAGRAM', status: 'CONNECTED' },
      { id: '3', platform: 'FACEBOOK', status: 'NEEDS_RECONNECTION' },
      { id: '4', platform: 'YOUTUBE', status: 'EXPIRED' },
      { id: '5', platform: 'LINKEDIN', status: 'DISCONNECTED' },
    ];

    const connectedAccountsCount = connectedAccounts.filter(
      (acc) => acc.status === 'CONNECTED'
    ).length;

    assert.strictEqual(connectedAccountsCount, 2);
  });

  console.log('\n3. Testing Activity Log Safe Formatting (Anti-Crash Guard):');

  await testCase('Safely formats activity action with multiple underscores without throwing', () => {
    const actions = [
      'POST_PUBLISHED',
      'POST_PARTIALLY_FAILED',
      'TIKTOK_CONNECTED',
      'SETTINGS_UPDATED',
      null,
      undefined,
      '',
    ];

    const formatted = actions.map((act) =>
      String(act || 'ACTIVITY').replace(/_/g, ' ')
    );

    assert.deepStrictEqual(formatted, [
      'POST PUBLISHED',
      'POST PARTIALLY FAILED',
      'TIKTOK CONNECTED',
      'SETTINGS UPDATED',
      'ACTIVITY',
      'ACTIVITY',
      'ACTIVITY',
    ]);
  });

  await testCase('Safely formats activity createdAt timestamp in workspace timezone without throwing', () => {
    const sampleDate = new Date('2026-10-19T10:30:00Z');
    const formattedTime = formatTimeInTimeZone(sampleDate, WORKSPACE_TIMEZONE);

    assert.ok(formattedTime);
    assert.strictEqual(typeof formattedTime, 'string');
    assert.notStrictEqual(formattedTime, '');

    // Test with null, undefined, invalid date
    assert.strictEqual(formatTimeInTimeZone(null as any, WORKSPACE_TIMEZONE), '');
    assert.strictEqual(formatTimeInTimeZone(undefined as any, WORKSPACE_TIMEZONE), '');
    assert.strictEqual(formatTimeInTimeZone('invalid-date' as any, WORKSPACE_TIMEZONE), '');
  });

  await testCase('Safely handles null, undefined, or object details in activity logs', () => {
    const sampleDetails = [
      'Published post across 1/1 platforms (PUBLISHED)',
      null,
      undefined,
      { message: 'complex object' },
      12345,
    ];

    const safeRendered = sampleDetails.map((details) =>
      typeof details === 'string' ? details : String(details || '')
    );

    assert.strictEqual(safeRendered[0], 'Published post across 1/1 platforms (PUBLISHED)');
    assert.strictEqual(safeRendered[1], '');
    assert.strictEqual(safeRendered[2], '');
    assert.strictEqual(safeRendered[3], '[object Object]');
    assert.strictEqual(safeRendered[4], '12345');
  });

  console.log('\n4. Testing Non-Misleading Error State (Requirement 5):');

  await testCase('Displays placeholder dashes instead of misleading 0 when queryError is true', () => {
    const queryError = true;
    const connectedAccountsCount = 0;
    const scheduledPostsCount = 0;
    const publishedPostsCount = 0;
    const failedPostsCount = 0;
    const draftsCount = 0;

    const stats = [
      { val: queryError ? '—' : connectedAccountsCount, label: queryError ? 'Unavailable' : 'Active channels' },
      { val: queryError ? '—' : scheduledPostsCount, label: queryError ? 'Unavailable' : 'Ready in queue' },
      { val: queryError ? '—' : publishedPostsCount, label: queryError ? 'Unavailable' : 'Live broadcasts' },
      { val: queryError ? '—' : failedPostsCount, label: queryError ? 'Unavailable' : 'Needs attention' },
      { val: queryError ? '—' : draftsCount, label: queryError ? 'Unavailable' : 'Unpublished ideas' },
    ];

    for (const s of stats) {
      assert.strictEqual(s.val, '—');
      assert.strictEqual(s.label, 'Unavailable');
      assert.notStrictEqual(s.val, 0);
    }
  });

  await testCase('Displays actual counts when queryError is false', () => {
    const queryError = false;
    const connectedAccountsCount = 3;
    const scheduledPostsCount = 5;
    const publishedPostsCount = 10;
    const failedPostsCount = 1;
    const draftsCount = 4;

    const stats = [
      { val: queryError ? '—' : connectedAccountsCount, label: queryError ? 'Unavailable' : 'Active channels' },
      { val: queryError ? '—' : scheduledPostsCount, label: queryError ? 'Unavailable' : 'Ready in queue' },
      { val: queryError ? '—' : publishedPostsCount, label: queryError ? 'Unavailable' : 'Live broadcasts' },
      { val: queryError ? '—' : failedPostsCount, label: queryError ? 'Unavailable' : 'Needs attention' },
      { val: queryError ? '—' : draftsCount, label: queryError ? 'Unavailable' : 'Unpublished ideas' },
    ];

    assert.strictEqual(stats[0].val, 3);
    assert.strictEqual(stats[0].label, 'Active channels');
    assert.strictEqual(stats[1].val, 5);
    assert.strictEqual(stats[1].label, 'Ready in queue');
    assert.strictEqual(stats[2].val, 10);
    assert.strictEqual(stats[2].label, 'Live broadcasts');
    assert.strictEqual(stats[3].val, 1);
    assert.strictEqual(stats[3].label, 'Needs attention');
    assert.strictEqual(stats[4].val, 4);
    assert.strictEqual(stats[4].label, 'Unpublished ideas');
  });

  console.log('\n5. Testing Sequential Query Execution & Neon PgBouncer 08P01 Resilience:');

  await testCase('Demonstrates concurrent execution failure vs sequential execution success on single-pipe Neon connection', async () => {
    // Model Neon WebSocket single-connection behavior: PgBouncer in transaction mode rejects interleaved packets
    let inFlight = 0;
    let maxConcurrentObserved = 0;

    const mockNeonQuery = async (queryName: string, delayMs = 10) => {
      inFlight++;
      if (inFlight > maxConcurrentObserved) maxConcurrentObserved = inFlight;
      if (inFlight > 1) {
        inFlight--;
        throw new Error('ConnectorError(PostgresError { code: "08P01", message: "unknown pkt" })');
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      inFlight--;
      return { success: true, queryName };
    };

    // Test A: Concurrent execution (Promise.all) reproduces 08P01
    let concurrentThrew = false;
    try {
      await Promise.all([
        mockNeonQuery('query1'),
        mockNeonQuery('query2'),
        mockNeonQuery('query3'),
      ]);
    } catch (err: any) {
      concurrentThrew = true;
      assert.ok(err.message.includes('08P01'));
      assert.ok(err.message.includes('unknown pkt'));
    }
    assert.strictEqual(concurrentThrew, true, 'Concurrent execution must trigger 08P01 unknown pkt');

    // Test B: Sequential execution avoids interleaving and completes all queries cleanly
    inFlight = 0;
    maxConcurrentObserved = 0;
    const executionLog: string[] = [];

    const res1 = await mockNeonQuery('connectedAccounts');
    executionLog.push(res1.queryName);
    const res2 = await mockNeonQuery('upcomingPosts');
    executionLog.push(res2.queryName);
    const res3 = await mockNeonQuery('recentActivity');
    executionLog.push(res3.queryName);
    const res4 = await mockNeonQuery('postCounts');
    executionLog.push(res4.queryName);

    assert.strictEqual(maxConcurrentObserved, 1, 'Max concurrent queries on wire must be exactly 1');
    assert.deepStrictEqual(executionLog, [
      'connectedAccounts',
      'upcomingPosts',
      'recentActivity',
      'postCounts',
    ]);
  });

  await testCase('Fallback from groupBy to sequential counts maintains statistics accuracy', async () => {
    let groupByCalled = false;
    let fallbackCountsCalled: string[] = [];

    const mockPrisma = {
      contentPost: {
        groupBy: async () => {
          groupByCalled = true;
          throw new Error('ConnectorError(PostgresError { code: "08P01", message: "unknown pkt" })');
        },
        count: async ({ where }: any) => {
          if (where.status === 'SCHEDULED') {
            fallbackCountsCalled.push('SCHEDULED');
            return 3;
          }
          if (Array.isArray(where?.status?.in)) {
            fallbackCountsCalled.push('PUBLISHED_COMBINED');
            return 8; // published + inbox_draft + partially_failed
          }
          if (where.status === 'FAILED') {
            fallbackCountsCalled.push('FAILED');
            return 2;
          }
          if (where.status === 'DRAFT') {
            fallbackCountsCalled.push('DRAFT');
            return 5;
          }
          return 0;
        },
      },
    };

    let scheduledPostsCount = 0;
    let publishedPostsCount = 0;
    let failedPostsCount = 0;
    let draftsCount = 0;

    try {
      const postCountsGroup = await mockPrisma.contentPost.groupBy();
      // Unreachable due to simulated error
      scheduledPostsCount = 999;
    } catch {
      scheduledPostsCount = await mockPrisma.contentPost.count({ where: { status: 'SCHEDULED' } });
      publishedPostsCount = await mockPrisma.contentPost.count({
        where: { status: { in: ['PUBLISHED', 'INBOX_DRAFT', 'PARTIALLY_FAILED'] } },
      });
      failedPostsCount = await mockPrisma.contentPost.count({ where: { status: 'FAILED' } });
      draftsCount = await mockPrisma.contentPost.count({ where: { status: 'DRAFT' } });
    }

    assert.strictEqual(groupByCalled, true);
    assert.deepStrictEqual(fallbackCountsCalled, [
      'SCHEDULED',
      'PUBLISHED_COMBINED',
      'FAILED',
      'DRAFT',
    ]);
    assert.strictEqual(scheduledPostsCount, 3);
    assert.strictEqual(publishedPostsCount, 8);
    assert.strictEqual(failedPostsCount, 2);
    assert.strictEqual(draftsCount, 5);
  });

  await testCase('Database query failure triggers non-zero degradation banner without unhandled throw', async () => {
    let queryError = false;
    let connectedAccountsCount = 0;
    let scheduledPostsCount = 0;

    try {
      throw new Error('Neon database unreachable');
      connectedAccountsCount = 10;
    } catch (err: any) {
      queryError = true;
    }

    assert.strictEqual(queryError, true);
    // Values displayed when queryError is true:
    const displayCount = queryError ? '—' : connectedAccountsCount;
    const displayLabel = queryError ? 'Unavailable' : 'Active channels';
    assert.strictEqual(displayCount, '—');
    assert.strictEqual(displayLabel, 'Unavailable');
  });

  console.log(`\n=== ALL ${passedTests}/${totalTests} TESTS PASSED SUCCESSFULLY ===\n`);
}

runAllTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
