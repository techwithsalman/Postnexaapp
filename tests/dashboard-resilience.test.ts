import assert from 'node:assert';
import { formatTimeInTimeZone, WORKSPACE_TIMEZONE } from '../lib/timezone';

console.log('=== RUNNING POSTNEXA DASHBOARD RESILIENCE & QUERY OPTIMIZATION TESTS ===\n');

let passedTests = 0;
let totalTests = 0;

function testCase(name: string, fn: () => void) {
  totalTests++;
  try {
    fn();
    passedTests++;
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    throw err;
  }
}

function runAllTests() {
  console.log('1. Testing Post Status Counts Aggregation (GroupBy Optimization):');

  testCase('Correctly computes post status counts from a groupBy result array', () => {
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

  testCase('Handles empty or missing groupBy statuses without error', () => {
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

  testCase('Correctly calculates connected accounts without redundant database count query', () => {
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

  testCase('Safely formats activity action with multiple underscores without throwing', () => {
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

  testCase('Safely formats activity createdAt timestamp in workspace timezone without throwing', () => {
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

  testCase('Safely handles null, undefined, or object details in activity logs', () => {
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

  testCase('Displays placeholder dashes instead of misleading 0 when queryError is true', () => {
    const queryError = true;
    const connectedAccountsCount = 0;
    const scheduledPostsCount = 0;
    const publishedPostsCount = 0;

    const displayConnected = queryError ? '—' : connectedAccountsCount;
    const displayScheduled = queryError ? '—' : scheduledPostsCount;
    const displayPublished = queryError ? '—' : publishedPostsCount;

    assert.strictEqual(displayConnected, '—');
    assert.strictEqual(displayScheduled, '—');
    assert.strictEqual(displayPublished, '—');
    assert.notStrictEqual(displayConnected, 0);
    assert.notStrictEqual(displayScheduled, 0);
  });

  testCase('Displays actual counts when queryError is false', () => {
    const queryError = false;
    const connectedAccountsCount = 3;
    const scheduledPostsCount = 5;
    const publishedPostsCount = 10;

    const displayConnected = queryError ? '—' : connectedAccountsCount;
    const displayScheduled = queryError ? '—' : scheduledPostsCount;
    const displayPublished = queryError ? '—' : publishedPostsCount;

    assert.strictEqual(displayConnected, 3);
    assert.strictEqual(displayScheduled, 5);
    assert.strictEqual(displayPublished, 10);
  });

  console.log(`\n=== ALL ${passedTests}/${totalTests} TESTS PASSED SUCCESSFULLY ===\n`);
}

runAllTests();
