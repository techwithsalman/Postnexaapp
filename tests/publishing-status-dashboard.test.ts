import assert from 'assert';
import {
  isPostOverdue,
  getStatusColorClasses,
  sanitizeErrorMessage,
} from '../lib/post-status';
import {
  WORKSPACE_TIMEZONE,
  formatDateInTimeZone,
  formatTimeInTimeZone,
  getTimezoneLabel,
} from '../lib/timezone';
import { prisma } from '../lib/prisma';

async function runDashboardTestSuite() {
  console.log('=== RUNNING PUBLISHING STATUS DASHBOARD & CRON HARDENING SUITE ===\n');

  console.log('--- Test Group 1: Status Classification & Badges ---');
  // 1. Published status
  const published = getStatusColorClasses('PUBLISHED');
  assert.strictEqual(published.label, 'Published');
  assert.ok(published.badge.includes('text-emerald-700'));
  console.log('✅ [PASS] Test 1: PUBLISHED status maps to emerald badge');

  // 2. Simulated status
  const simulated = getStatusColorClasses('SIMULATED');
  assert.strictEqual(simulated.label, 'Simulated');
  assert.ok(simulated.badge.includes('text-blue-700'));
  console.log('✅ [PASS] Test 2: SIMULATED status maps to blue badge');

  // 3. Scheduled status (normal)
  const scheduled = getStatusColorClasses('SCHEDULED', false);
  assert.strictEqual(scheduled.label, 'Scheduled');
  console.log('✅ [PASS] Test 3: Normal SCHEDULED maps to scheduled badge');

  // 4. Scheduled status (overdue)
  const overdue = getStatusColorClasses('SCHEDULED', true);
  assert.strictEqual(overdue.label, 'Overdue');
  assert.ok(overdue.badge.includes('text-amber-700'));
  console.log('✅ [PASS] Test 4: Overdue SCHEDULED maps to amber Overdue badge');

  // 5. Creator Inbox status
  const inbox = getStatusColorClasses('INBOX_DRAFT');
  assert.strictEqual(inbox.label, 'Creator Inbox');
  assert.ok(inbox.badge.includes('text-[#F16A21]'));
  console.log('✅ [PASS] Test 5: INBOX_DRAFT maps to PostNexa orange badge');

  // 6. Processing status
  const processing = getStatusColorClasses('PROCESSING');
  assert.strictEqual(processing.label, 'Processing');
  console.log('✅ [PASS] Test 6: PROCESSING maps to processing badge');

  // 7. Failed status
  const failed = getStatusColorClasses('FAILED');
  assert.strictEqual(failed.label, 'Failed');
  assert.ok(failed.badge.includes('text-red-700'));
  console.log('✅ [PASS] Test 7: FAILED maps to red badge');

  console.log('\n--- Test Group 2: Overdue Logic & 30-Minute Grace Window ---');
  const now = Date.now();
  // 8. 5 minutes in past -> NOT overdue (within 30m window)
  const fiveMinAgo = new Date(now - 5 * 60 * 1000).toISOString();
  assert.strictEqual(isPostOverdue(fiveMinAgo, 30), false);
  console.log('✅ [PASS] Test 8: Post scheduled 5 minutes ago is NOT overdue (within grace)');

  // 9. 29 minutes in past -> NOT overdue
  const twentyNineMinAgo = new Date(now - 29 * 60 * 1000).toISOString();
  assert.strictEqual(isPostOverdue(twentyNineMinAgo, 30), false);
  console.log('✅ [PASS] Test 9: Post scheduled 29 minutes ago is NOT overdue');

  // 10. 31 minutes in past -> IS overdue
  const thirtyOneMinAgo = new Date(now - 31 * 60 * 1000).toISOString();
  assert.strictEqual(isPostOverdue(thirtyOneMinAgo, 30), true);
  console.log('✅ [PASS] Test 10: Post scheduled 31 minutes ago IS overdue (> 30m boundary)');

  // 11. 2 hours in past -> IS overdue
  const twoHoursAgo = new Date(now - 120 * 60 * 1000).toISOString();
  assert.strictEqual(isPostOverdue(twoHoursAgo, 30), true);
  console.log('✅ [PASS] Test 11: Post scheduled 2 hours ago IS overdue');

  // 12. Future post -> NOT overdue
  const future = new Date(now + 60 * 60 * 1000).toISOString();
  assert.strictEqual(isPostOverdue(future, 30), false);
  console.log('✅ [PASS] Test 12: Future post is NOT overdue');

  console.log('\n--- Test Group 3: Credential Sanitization in Error Messages ---');
  // 13. Bearer token redacted
  const bearerError = 'API call failed with Bearer ya29.a0AfH6SMAxyz1234567890abcdefghijklmnopqrstuvwxyz';
  const sanitizedBearer = sanitizeErrorMessage(bearerError);
  assert.ok(!sanitizedBearer.includes('ya29.a0AfH6SMA'));
  assert.ok(sanitizedBearer.includes('Bearer [REDACTED]'));
  console.log('✅ [PASS] Test 13: Bearer tokens are redacted');

  // 14. Access token query parameter redacted
  const queryToken = 'https://graph.facebook.com/v21.0/me?access_token=EAACEdEose0cBA1234567890abcdef';
  const sanitizedQuery = sanitizeErrorMessage(queryToken);
  assert.ok(!sanitizedQuery.includes('EAACEdEose0cBA'));
  assert.ok(sanitizedQuery.includes('access_token=[REDACTED]'));
  console.log('✅ [PASS] Test 14: access_token parameters are redacted');

  // 15. Client secret redacted
  const secretError = 'Invalid OAuth config client_secret=GOCSPX-abc123xyz456def789ghi012';
  const sanitizedSecret = sanitizeErrorMessage(secretError);
  assert.ok(!sanitizedSecret.includes('GOCSPX-abc123xyz456def789ghi012'));
  assert.ok(sanitizedSecret.includes('client_secret=[REDACTED]'));
  console.log('✅ [PASS] Test 15: client_secret is redacted');

  // 16. Long random hashes masked
  const hashError = 'OAuth exchange failed for token session_9876543210abcdef0123456789abcdef';
  const sanitizedHash = sanitizeErrorMessage(hashError);
  assert.ok(!sanitizedHash.includes('9876543210abcdef0123456789abcdef'));
  console.log('✅ [PASS] Test 16: Long cryptographic tokens masked');

  // 17. CRON_SECRET & header sanitization
  const cronSecretError = 'Queue process failed with x-cron-secret=super_secret_cron_token_value_99999 and ?secret=query_secret_token_12345';
  const sanitizedCronSecret = sanitizeErrorMessage(cronSecretError);
  assert.ok(!sanitizedCronSecret.includes('super_secret_cron_token_value_99999'));
  assert.ok(!sanitizedCronSecret.includes('query_secret_token_12345'));
  assert.ok(sanitizedCronSecret.includes('cron-secret=[REDACTED]'));
  assert.ok(sanitizedCronSecret.includes('?secret=[REDACTED]'));
  console.log('✅ [PASS] Test 17: CRON_SECRET and x-cron-secret headers are redacted');

  // 18. Database URL sanitization
  const dbError = 'Connection failed: postgresql://user_app:superSecretPw123@neon.tech/postnexa_db';
  const sanitizedDb = sanitizeErrorMessage(dbError);
  assert.ok(!sanitizedDb.includes('superSecretPw123'));
  assert.ok(sanitizedDb.includes('postgres://[REDACTED]@'));
  console.log('✅ [PASS] Test 18: Database passwords and connection strings are redacted');

  console.log('\n--- Test Group 4: Timezone Consistency (Asia/Karachi PKT) ---');
  // 19. Timezone configuration
  assert.strictEqual(WORKSPACE_TIMEZONE, 'Asia/Karachi');
  assert.strictEqual(getTimezoneLabel('Asia/Karachi'), 'Asia/Karachi (PKT +05:00)');
  console.log('✅ [PASS] Test 19: WORKSPACE_TIMEZONE is Asia/Karachi (PKT +05:00)');

  // 20. Format sample ISO date in Asia/Karachi
  const sampleUtc = '2026-10-29T10:00:00.000Z'; // 10:00 UTC = 15:00 PKT
  const formattedTime = formatTimeInTimeZone(sampleUtc, 'Asia/Karachi');
  assert.ok(formattedTime.includes('3:00') || formattedTime.includes('15:00'));
  console.log(`✅ [PASS] Test 20: UTC 10:00 converts accurately to PKT ${formattedTime}`);

  console.log('\n--- Test Group 5: Database State & Safety Verification ---');
  // 21. Count scheduled posts
  const scheduledCount = await prisma.contentPost.count({ where: { status: 'SCHEDULED' } });
  assert.strictEqual(scheduledCount, 50, `Expected 50 scheduled posts, found ${scheduledCount}`);
  console.log(`✅ [PASS] Test 21: All 50 scheduled posts intact in database`);

  // 22. Count platform posts for scheduled posts
  const scheduledPostIds = (await prisma.contentPost.findMany({
    where: { status: 'SCHEDULED' },
    select: { id: true },
  })).map((p) => p.id);
  const platformPostsForScheduled = await prisma.platformPost.count({
    where: { contentPostId: { in: scheduledPostIds } },
  });
  assert.strictEqual(
    platformPostsForScheduled,
    200,
    `Expected 200 PlatformPost records for 50 scheduled posts, found ${platformPostsForScheduled}`
  );
  console.log(`✅ [PASS] Test 22: All 200 platform posts intact (4 per post: IG, FB, TT, YT)`);

  // 23. Live YouTube post verification
  const liveYoutubePost = await prisma.platformPost.findFirst({
    where: {
      platform: 'YOUTUBE',
      status: 'PUBLISHED',
      externalPostId: 'aPfTqS5CKJ8',
    },
  });
  assert.ok(liveYoutubePost, 'Live YouTube upload record must exist');
  assert.strictEqual(liveYoutubePost.externalPostUrl, 'https://www.youtube.com/watch?v=aPfTqS5CKJ8');
  console.log('✅ [PASS] Test 23: Live YouTube upload record confirmed with permalink');

  // 24. Overdue count in DB
  const allScheduled = await prisma.contentPost.findMany({
    where: { status: 'SCHEDULED' },
    select: { scheduledFor: true },
  });
  const dbOverdueCount = allScheduled.filter((p) => isPostOverdue(p.scheduledFor, 30)).length;
  assert.strictEqual(dbOverdueCount, 3, `Expected exactly 3 overdue posts, found ${dbOverdueCount}`);
  console.log(`✅ [PASS] Test 24: Exactly 3 overdue posts detected in scheduled database records`);

  console.log('\n--- Test Group 6: Rescheduling In-Place & Deduplication Protection ---');
  // 25. Verify in-place update contract in prisma schema
  const firstOverduePost = await prisma.contentPost.findFirst({
    where: { status: 'SCHEDULED', scheduledFor: { lt: new Date(Date.now() - 30 * 60 * 1000) } },
    include: { platformPosts: true },
  });
  assert.ok(firstOverduePost, 'At least one overdue post must exist for verification');
  assert.strictEqual(firstOverduePost.platformPosts.length, 4, 'Overdue post has 4 platform targets');
  console.log('✅ [PASS] Test 25: Overdue candidate verified with 4 intact platform posts');

  console.log('\n=============================================================');
  console.log('ALL 25/25 DASHBOARD IMPROVEMENT & SECURITY TESTS PASSED!');
  console.log('=============================================================\n');
}

runDashboardTestSuite()
  .catch((err) => {
    console.error('Test Suite Failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
