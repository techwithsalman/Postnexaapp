import assert from 'node:assert';

console.log('=== RUNNING POSTNEXA PUBLISHED POSTS SORTING TESTS ===\n');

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

// Sorting comparator matching app/api/posts/route.ts and app/(dashboard)/published/page.tsx
function sortPublishedPosts<T extends { publishedAt?: string | null; createdAt?: string | null }>(posts: T[]): T[] {
  return [...posts].sort((a, b) => {
    const timeA = (a.publishedAt ? new Date(a.publishedAt).getTime() : 0) || (a.createdAt ? new Date(a.createdAt).getTime() : 0);
    const timeB = (b.publishedAt ? new Date(b.publishedAt).getTime() : 0) || (b.createdAt ? new Date(b.createdAt).getTime() : 0);
    return timeB - timeA;
  });
}

function runAllTests() {
  console.log('1. Testing chronological descending sorting (newest publication at TOP):');

  testCase('Sorts newest published post to the top (Test Post 03 > Test Post 02 > Post 01 Test)', () => {
    const rawPosts = [
      { id: '1', title: 'Post 01 Test', publishedAt: '2026-10-14T11:00:00.000Z', createdAt: '2026-10-14T10:55:00.000Z' },
      { id: '3', title: 'Test Post 03', publishedAt: '2026-10-14T12:30:00.000Z', createdAt: '2026-10-14T12:28:00.000Z' },
      { id: '2', title: 'Test Post 02', publishedAt: '2026-10-14T12:05:00.000Z', createdAt: '2026-10-14T11:30:00.000Z' },
    ];

    const sorted = sortPublishedPosts(rawPosts);
    assert.strictEqual(sorted[0].title, 'Test Post 03', 'Test Post 03 must be at TOP');
    assert.strictEqual(sorted[1].title, 'Test Post 02', 'Test Post 02 must be second');
    assert.strictEqual(sorted[2].title, 'Post 01 Test', 'Post 01 Test must be oldest at bottom');
  });

  testCase('Uses createdAt fallback when publishedAt is null and places in correct position', () => {
    const rawPosts = [
      { id: '1', title: 'Post 01 Test', publishedAt: '2026-10-14T11:00:00.000Z', createdAt: '2026-10-14T10:55:00.000Z' },
      { id: '2', title: 'Test Post 02', publishedAt: null, createdAt: '2026-10-14T12:05:00.000Z' },
      { id: '3', title: 'Test Post 03', publishedAt: '2026-10-14T12:30:00.000Z', createdAt: '2026-10-14T12:28:00.000Z' },
    ];

    const sorted = sortPublishedPosts(rawPosts);
    assert.strictEqual(sorted[0].title, 'Test Post 03');
    assert.strictEqual(sorted[1].title, 'Test Post 02');
    assert.strictEqual(sorted[2].title, 'Post 01 Test');
  });

  testCase('Correctly sorts partially published posts with actual or fallback timestamps', () => {
    const rawPosts = [
      { id: 'old', title: 'Post 01 Test', status: 'PUBLISHED', publishedAt: '2026-10-14T11:00:00.000Z', createdAt: '2026-10-14T10:55:00.000Z' },
      { id: 'partial', title: 'Test Post 02 (Partial)', status: 'PARTIALLY_FAILED', publishedAt: null, createdAt: '2026-10-14T12:05:00.000Z' },
      { id: 'new', title: 'Test Post 03', status: 'PUBLISHED', publishedAt: '2026-10-14T12:30:00.000Z', createdAt: '2026-10-14T12:28:00.000Z' },
    ];

    const sorted = sortPublishedPosts(rawPosts);
    assert.strictEqual(sorted[0].title, 'Test Post 03');
    assert.strictEqual(sorted[1].title, 'Test Post 02 (Partial)');
    assert.strictEqual(sorted[2].title, 'Post 01 Test');
  });

  testCase('Handles all posts with publishedAt null by sorting via createdAt descending', () => {
    const rawPosts = [
      { id: '1', title: 'Post 1', publishedAt: null, createdAt: '2026-10-14T10:00:00.000Z' },
      { id: '3', title: 'Post 3', publishedAt: null, createdAt: '2026-10-14T12:00:00.000Z' },
      { id: '2', title: 'Post 2', publishedAt: null, createdAt: '2026-10-14T11:00:00.000Z' },
    ];

    const sorted = sortPublishedPosts(rawPosts);
    assert.strictEqual(sorted[0].title, 'Post 3');
    assert.strictEqual(sorted[1].title, 'Post 2');
    assert.strictEqual(sorted[2].title, 'Post 1');
  });

  testCase('Preserves already-published timestamp when updating partially published posts', () => {
    const existingPublishedAt = new Date('2026-10-14T12:05:00.000Z');
    const finalStatus = 'PARTIALLY_FAILED';
    const successCount = 1;
    const inboxDraftCount = 0;

    const isNowPublishedOrPartial = finalStatus === 'PUBLISHED' || successCount > 0 || inboxDraftCount > 0;
    const resolvedPublishedAt = isNowPublishedOrPartial
      ? (existingPublishedAt || new Date())
      : null;

    assert.strictEqual(resolvedPublishedAt?.toISOString(), '2026-10-14T12:05:00.000Z');
  });

  console.log(`\n=== RESULTS: ${passedTests}/${totalTests} TESTS PASSED ===\n`);
}

runAllTests();
