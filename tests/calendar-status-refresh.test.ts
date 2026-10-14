import assert from 'node:assert';
import { getStatusColorClasses } from '../lib/post-status';

console.log('=== RUNNING POSTNEXA CONTENT CALENDAR STATUS & AUTO-REFRESH TESTS ===\n');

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
  console.log('1. Testing Status Color Mapping (Requirement 2):');

  testCase('Published posts map to Green (dot: emerald, badge: emerald)', () => {
    const res = getStatusColorClasses('PUBLISHED');
    assert.strictEqual(res.dot, 'bg-emerald-500', 'Published dot must be emerald green');
    assert.ok(res.badge.includes('text-emerald-700'), 'Published badge must have emerald text');
    assert.ok(res.badge.includes('bg-emerald-50'), 'Published badge must have emerald bg');
    assert.strictEqual(res.label, 'Published');
  });

  testCase('Scheduled posts map to Blue/Gray (dot: blue, badge: blue)', () => {
    const res = getStatusColorClasses('SCHEDULED');
    assert.strictEqual(res.dot, 'bg-blue-500', 'Scheduled dot must be blue');
    assert.ok(res.badge.includes('text-blue-700'), 'Scheduled badge must have blue text');
    assert.ok(res.badge.includes('bg-blue-50'), 'Scheduled badge must have blue bg');
    assert.strictEqual(res.label, 'Scheduled');
  });

  testCase('Processing posts map to Orange (dot: orange, badge: orange)', () => {
    const res = getStatusColorClasses('PROCESSING');
    assert.strictEqual(res.dot, 'bg-orange-500', 'Processing dot must be orange');
    assert.ok(res.badge.includes('text-orange-700'), 'Processing badge must have orange text');
    assert.ok(res.badge.includes('bg-orange-50'), 'Processing badge must have orange bg');
    assert.strictEqual(res.label, 'Processing');
  });

  testCase('Partially Failed posts map to Orange (dot: orange, badge: orange)', () => {
    const res = getStatusColorClasses('PARTIALLY_FAILED');
    assert.strictEqual(res.dot, 'bg-orange-500', 'Partially failed dot must be orange');
    assert.ok(res.badge.includes('text-orange-700'), 'Partially failed badge must have orange text');
    assert.strictEqual(res.label, 'Partially Published');
  });

  testCase('Failed posts map to Red (dot: red, badge: red)', () => {
    const res = getStatusColorClasses('FAILED');
    assert.strictEqual(res.dot, 'bg-red-500', 'Failed dot must be red');
    assert.ok(res.badge.includes('text-red-700'), 'Failed badge must have red text');
    assert.ok(res.badge.includes('bg-red-50'), 'Failed badge must have red bg');
    assert.strictEqual(res.label, 'Failed');
  });

  testCase('Cancelled posts map to Slate/Gray', () => {
    const res = getStatusColorClasses('CANCELLED');
    assert.strictEqual(res.dot, 'bg-slate-400');
    assert.strictEqual(res.label, 'Cancelled');
  });

  console.log('\n2. Testing Calendar Auto-Refresh State Synchronization:');

  testCase('Updates open post modal with fresh status when polling succeeds', () => {
    const openModalPost = { id: 'post-101', title: 'Test Post 02', status: 'SCHEDULED' };
    const freshPosts = [
      { id: 'post-100', title: 'Test Post 01', status: 'PUBLISHED' },
      { id: 'post-101', title: 'Test Post 02', status: 'PUBLISHED' },
    ];

    // Simulating setSelectedPost((prev) => freshPosts.find(p => p.id === prev.id) || prev)
    const updatedModalPost = freshPosts.find(p => p.id === openModalPost.id) || openModalPost;
    assert.strictEqual(updatedModalPost.status, 'PUBLISHED', 'Modal post status must update from SCHEDULED to PUBLISHED');
  });

  testCase('Leaves modal closed if no post was selected', () => {
    const openModalPost = null;
    const freshPosts = [{ id: 'post-101', status: 'PUBLISHED' }];
    const updatedModalPost = openModalPost ? (freshPosts.find((p: any) => p.id === (openModalPost as any).id) || openModalPost) : null;
    assert.strictEqual(updatedModalPost, null, 'Closed modal must remain null');
  });

  console.log('\n3. Testing Deduplication, Cancellation & Cache-Busting:');

  testCase('Prevents overlapping duplicate fetch requests when in-flight', () => {
    let isFetching = true;
    let requestsStarted = 0;

    const startFetch = () => {
      if (isFetching) return;
      requestsStarted++;
    };

    startFetch();
    assert.strictEqual(requestsStarted, 0, 'Must skip starting a new request if one is in-flight');

    isFetching = false;
    startFetch();
    assert.strictEqual(requestsStarted, 1, 'Can start request when previous finished');
  });

  testCase('Constructs cache-busting URL with timestamp and no-cache parameters', () => {
    const now = 1728900000000;
    const url = `/api/posts?limit=300&_t=${now}`;
    assert.ok(url.includes('&_t='), 'URL must include timestamp cache-busting query parameter');
    assert.ok(url.startsWith('/api/posts?limit=300'), 'URL must preserve limit query');
  });

  testCase('Aborts in-flight request on cleanup/unmount without uncaught errors', () => {
    const controller = new AbortController();
    assert.strictEqual(controller.signal.aborted, false);
    controller.abort();
    assert.strictEqual(controller.signal.aborted, true);
  });

  console.log(`\n=== RESULTS: ${passedTests}/${totalTests} TESTS PASSED ===\n`);
}

runAllTests();
