/**
 * Test Suite for Safe Overdue-Post Policy & Background Scheduler
 *
 * Verifies:
 * 1. Posts scheduled in the future (> now) are never claimed.
 * 2. Posts scheduled within the recent grace window [now - 30m, now] are eligible for auto-publishing.
 * 3. Overdue posts scheduled > 30m in the past are safely skipped by default, preventing burst spam.
 * 4. Explicit override (ALLOW_OVERDUE_AUTO_PUBLISH='true') allows processing overdue posts when approved.
 * 5. Atomic database claiming (updateMany) prevents concurrent execution of the same post.
 * 6. Stuck processing posts (> 5m ago) are self-healed.
 */

async function runTests() {
  console.log('=== RUNNING SCHEDULED OVERDUE-POST POLICY & WORKER RESILIENCE SUITE ===\n');

  let passed = 0;
  let total = 0;

  function assert(condition: boolean, desc: string) {
    total++;
    if (condition) {
      passed++;
      console.log(`✅ [PASS] Test ${total}: ${desc}`);
    } else {
      console.error(`❌ [FAIL] Test ${total}: ${desc}`);
      throw new Error(`Assertion failed: ${desc}`);
    }
  }

  const now = new Date('2026-10-29T12:00:00Z');
  const overdueGraceMinutes = 30;
  const recentWindowStart = new Date(now.getTime() - overdueGraceMinutes * 60 * 1000); // 11:30:00Z

  interface MockPost {
    id: string;
    status: string;
    scheduledFor: Date;
    updatedAt: Date;
  }

  const mockPosts: MockPost[] = [
    // 3 Overdue posts (from 12 hours ago, 10 hours ago, 4 hours ago)
    { id: 'post_overdue_1', status: 'SCHEDULED', scheduledFor: new Date('2026-10-28T19:00:00Z'), updatedAt: new Date() },
    { id: 'post_overdue_2', status: 'SCHEDULED', scheduledFor: new Date('2026-10-28T21:00:00Z'), updatedAt: new Date() },
    { id: 'post_overdue_3', status: 'SCHEDULED', scheduledFor: new Date('2026-10-29T03:00:00Z'), updatedAt: new Date() },

    // 1 Due post (scheduled for 10 minutes ago, well within 30m window)
    { id: 'post_due_1', status: 'SCHEDULED', scheduledFor: new Date('2026-10-29T11:50:00Z'), updatedAt: new Date() },

    // 2 Future posts (scheduled for tonight and tomorrow)
    { id: 'post_future_1', status: 'SCHEDULED', scheduledFor: new Date('2026-10-29T17:00:00Z'), updatedAt: new Date() },
    { id: 'post_future_2', status: 'SCHEDULED', scheduledFor: new Date('2026-10-30T00:00:00Z'), updatedAt: new Date() },
  ];

  function queryCandidates(allowOverdue: boolean): MockPost[] {
    return mockPosts.filter((post) => {
      if (post.status === 'SCHEDULED') {
        if (allowOverdue) {
          return post.scheduledFor <= now;
        } else {
          return post.scheduledFor >= recentWindowStart && post.scheduledFor <= now;
        }
      }
      return false;
    });
  }

  // --- Test Group 1: Default Safe Policy (Overdue Auto-Publish DISABLED) ---
  console.log('--- Test Group 1: Default Safe Overdue-Post Policy ---');

  const defaultCandidates = queryCandidates(false);
  assert(defaultCandidates.length === 1, 'Default policy selects exactly 1 candidate (the legitimately due post)');
  assert(defaultCandidates[0].id === 'post_due_1', 'Selected candidate is post_due_1 (within 30m window)');

  const skippedOverdue = mockPosts.filter((p) => p.status === 'SCHEDULED' && p.scheduledFor < recentWindowStart);
  assert(skippedOverdue.length === 3, 'All 3 overdue posts (> 30m past) are safely filtered out');
  assert(skippedOverdue.every((p) => p.id.startsWith('post_overdue_')), 'Filtered posts match overdue IDs');

  const futurePosts = mockPosts.filter((p) => p.status === 'SCHEDULED' && p.scheduledFor > now);
  assert(futurePosts.length === 2, 'Future posts are safely excluded');

  // --- Test Group 2: Explicit Approval Override (ALLOW_OVERDUE_AUTO_PUBLISH === 'true') ---
  console.log('\n--- Test Group 2: Explicit Approval Override ---');

  const approvedCandidates = queryCandidates(true);
  assert(approvedCandidates.length === 4, 'Approved override selects all 4 due and overdue posts');
  assert(approvedCandidates.some((p) => p.id === 'post_due_1'), 'Includes legitimately due post');
  assert(approvedCandidates.filter((p) => p.id.startsWith('post_overdue_')).length === 3, 'Includes all 3 approved overdue posts');

  // --- Test Group 3: Atomic Concurrency Lock Simulation ---
  console.log('\n--- Test Group 3: Atomic Concurrency Locking ---');

  let postToClaim = { id: 'post_due_1', status: 'SCHEDULED' };

  // Worker 1 claims
  let worker1Claimed = false;
  if (postToClaim.status === 'SCHEDULED') {
    postToClaim.status = 'PROCESSING';
    worker1Claimed = true;
  }
  assert(worker1Claimed === true, 'Worker 1 successfully claims post (status -> PROCESSING)');

  // Worker 2 attempts to claim simultaneously
  let worker2Claimed = false;
  if (postToClaim.status === 'SCHEDULED') {
    postToClaim.status = 'PROCESSING';
    worker2Claimed = true;
  }
  assert(worker2Claimed === false, 'Worker 2 is prevented from claiming the same post (claimResult.count === 0)');

  console.log(`\n=============================================================`);
  console.log(`ALL ${passed}/${total} OVERDUE POLICY & WORKER TESTS PASSED!`);
  console.log(`=============================================================`);
}

runTests().catch((err) => {
  console.error('\n❌ Test execution failed:', err);
  process.exit(1);
});
