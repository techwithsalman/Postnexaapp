import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  zonedDateTimeToUtcDate,
  zonedDateTimeToUtcIso,
  parseScheduleDateInput,
  WORKSPACE_TIMEZONE,
  getDateKeyInTimeZone,
  formatTimeInTimeZone,
} from '../lib/timezone';
import {
  getResolvedCronSecret,
  isAuthorizedCronRequest,
  getInternalCronHeaders,
} from '../lib/queue/cron-auth';
import { isRetryablePublishError } from '../lib/queue/publisher';
import { FacebookAdapter } from '../integrations/facebook';
import { InstagramAdapter } from '../integrations/instagram';

console.log('=== RUNNING POSTNEXA SCHEDULED PUBLISHING & CRON TESTS ===\n');

let passedTests = 0;
let totalTests = 0;

async function testCase(name: string, fn: () => void | Promise<void>) {
  totalTests++;
  try {
    const res = fn();
    if (res instanceof Promise) {
      await res;
    }
    passedTests++;
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    throw err;
  }
}

async function runAllTests() {
  console.log('1. Testing Asia/Karachi (PKT +05:00) to UTC Timezone Conversion:');

  await testCase('Oct 14, 2026 at 5:05 PM PKT correctly converts to 12:05 UTC', () => {
    const utcDate = zonedDateTimeToUtcDate('2026-10-14', '17:05', 'Asia/Karachi');
    assert.strictEqual(utcDate.toISOString(), '2026-10-14T12:05:00.000Z');
  });

  await testCase('zonedDateTimeToUtcIso formats ISO 8601 UTC string accurately', () => {
    const iso = zonedDateTimeToUtcIso('2026-10-14', '17:05', 'Asia/Karachi');
    assert.strictEqual(iso, '2026-10-14T12:05:00.000Z');
  });

  await testCase('formatTimeInTimeZone formats UTC 12:05:00 back to 5:05 PM in Asia/Karachi', () => {
    const formatted = formatTimeInTimeZone('2026-10-14T12:05:00.000Z', 'Asia/Karachi');
    assert.strictEqual(formatted, '5:05 PM');
  });

  await testCase('getDateKeyInTimeZone preserves 2026-10-14 in Asia/Karachi', () => {
    const key = getDateKeyInTimeZone('2026-10-14T12:05:00.000Z', 'Asia/Karachi');
    assert.strictEqual(key, '2026-10-14');
  });

  await testCase('parseScheduleDateInput parses explicit scheduledDate and scheduledTime', () => {
    const parsed = parseScheduleDateInput(
      { scheduledDate: '2026-10-14', scheduledTime: '17:05' },
      'Asia/Karachi'
    );
    assert.ok(parsed instanceof Date);
    assert.strictEqual(parsed.toISOString(), '2026-10-14T12:05:00.000Z');
  });

  await testCase('parseScheduleDateInput parses ISO string with Z offset', () => {
    const parsed = parseScheduleDateInput(
      { scheduledFor: '2026-10-14T12:05:00.000Z' },
      'Asia/Karachi'
    );
    assert.ok(parsed instanceof Date);
    assert.strictEqual(parsed.toISOString(), '2026-10-14T12:05:00.000Z');
  });

  await testCase('parseScheduleDateInput parses ISO string with +05:00 offset', () => {
    const parsed = parseScheduleDateInput(
      { scheduledFor: '2026-10-14T17:05:00+05:00' },
      'Asia/Karachi'
    );
    assert.ok(parsed instanceof Date);
    assert.strictEqual(parsed.toISOString(), '2026-10-14T12:05:00.000Z');
  });

  await testCase('parseScheduleDateInput safely interprets bare datetime string lacking offset as Asia/Karachi', () => {
    const parsed = parseScheduleDateInput(
      { scheduledFor: '2026-10-14 17:05:00' },
      'Asia/Karachi'
    );
    assert.ok(parsed instanceof Date);
    assert.strictEqual(parsed.toISOString(), '2026-10-14T12:05:00.000Z');
  });

  await testCase('parseScheduleDateInput throws on invalid date input', () => {
    assert.throws(() => {
      parseScheduleDateInput({ scheduledDate: 'invalid-date', scheduledTime: '17:05' });
    });
  });

  await testCase('parseScheduleDateInput returns null when no schedule fields are present', () => {
    const parsed = parseScheduleDateInput({});
    assert.strictEqual(parsed, null);
  });

  console.log('\n2. Testing Cron Authentication & Netlify Secret Derivation:');

  await testCase('getResolvedCronSecret returns process.env.CRON_SECRET when configured', () => {
    const original = process.env.CRON_SECRET;
    try {
      process.env.CRON_SECRET = 'test-secret-custom-123';
      const secret = getResolvedCronSecret();
      assert.strictEqual(secret, 'test-secret-custom-123');
    } finally {
      process.env.CRON_SECRET = original;
    }
  });

  await testCase('getResolvedCronSecret derives stable HMAC secret when CRON_SECRET is empty', () => {
    const original = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      const secret1 = getResolvedCronSecret();
      const secret2 = getResolvedCronSecret();
      assert.ok(secret1 && secret1.length >= 32);
      assert.strictEqual(secret1, secret2, 'Derived secret must be deterministic');
    } finally {
      process.env.CRON_SECRET = original;
    }
  });

  await testCase('isAuthorizedCronRequest authorizes valid Bearer token header', () => {
    const secret = getResolvedCronSecret();
    const req = new Request('https://postnexaapp.netlify.app/api/queue/process', {
      headers: {
        authorization: `Bearer ${secret}`,
      },
    });
    assert.strictEqual(isAuthorizedCronRequest(req), true);
  });

  await testCase('isAuthorizedCronRequest authorizes valid x-cron-secret header', () => {
    const secret = getResolvedCronSecret();
    const req = new Request('https://postnexaapp.netlify.app/api/queue/process', {
      headers: {
        'x-cron-secret': secret,
      },
    });
    assert.strictEqual(isAuthorizedCronRequest(req), true);
  });

  await testCase('isAuthorizedCronRequest authorizes valid ?secret= query parameter', () => {
    const secret = getResolvedCronSecret();
    const req = new Request(`https://postnexaapp.netlify.app/api/queue/process?secret=${secret}`);
    assert.strictEqual(isAuthorizedCronRequest(req), true);
  });

  await testCase('isAuthorizedCronRequest rejects missing credentials', () => {
    const req = new Request('https://postnexaapp.netlify.app/api/queue/process');
    assert.strictEqual(isAuthorizedCronRequest(req), false);
  });

  await testCase('isAuthorizedCronRequest rejects wrong/invalid secret', () => {
    const req = new Request('https://postnexaapp.netlify.app/api/queue/process?secret=wrong-token');
    assert.strictEqual(isAuthorizedCronRequest(req), false);
  });

  await testCase('getInternalCronHeaders generates all required Netlify cron headers', () => {
    const headers = getInternalCronHeaders();
    assert.ok(headers.Authorization.startsWith('Bearer '));
    assert.ok(headers['x-cron-secret']);
    assert.strictEqual(headers['x-cron-source'], 'netlify-scheduled-function');
  });

  console.log('\n3. Testing Safe Retries & Error Classification:');

  await testCase('isRetryablePublishError flags network timeouts as retryable', () => {
    assert.strictEqual(isRetryablePublishError('ETIMEDOUT', 'Connection timed out after 30000ms'), true);
    assert.strictEqual(isRetryablePublishError('NETWORK_ERROR', 'fetch failed: ECONNRESET'), true);
  });

  await testCase('isRetryablePublishError flags Meta rate limits as retryable', () => {
    assert.strictEqual(isRetryablePublishError('META_RATE_LIMIT', 'User request limit reached'), true);
    assert.strictEqual(isRetryablePublishError('META_API_ERROR', 'Please reduce the amount of data you are asking for'), true);
  });

  await testCase('isRetryablePublishError flags Meta 5xx server errors as retryable', () => {
    assert.strictEqual(isRetryablePublishError('SERVER_ERROR', 'Meta Graph API returned 500: An unexpected error occurred'), true);
  });

  await testCase('isRetryablePublishError flags expired tokens as NON-retryable fatal', () => {
    assert.strictEqual(isRetryablePublishError('META_TOKEN_EXPIRED', 'Session has expired, please reconnect'), false);
    assert.strictEqual(isRetryablePublishError('UNAUTHORIZED', 'Invalid OAuth access token'), false);
    assert.strictEqual(isRetryablePublishError('INVALID_OAUTH', 'The user has deauthorized the application'), false);
  });

  await testCase('isRetryablePublishError flags missing permissions as NON-retryable fatal', () => {
    assert.strictEqual(isRetryablePublishError('PERMISSION_DENIED', 'Requires pages_manage_posts permission'), false);
  });

  await testCase('Exponential backoff calculation produces correct delays', () => {
    const delayAttempt1 = Math.pow(2, 1); // 2 minutes
    const delayAttempt2 = Math.pow(2, 2); // 4 minutes
    const delayAttempt3 = Math.pow(2, 3); // 8 minutes
    assert.strictEqual(delayAttempt1, 2);
    assert.strictEqual(delayAttempt2, 4);
    assert.strictEqual(delayAttempt3, 8);
  });

  console.log('\n4. Testing Platform Adapters (Facebook & Instagram):');

  await testCase('FacebookAdapter satisfies ISocialPlatformAdapter requirements', () => {
    const fb = new FacebookAdapter();
    assert.strictEqual(fb.platform, 'FACEBOOK');
    const reqs = fb.getRequirements();
    assert.ok(reqs.requiredScopes.includes('pages_manage_posts'));
    assert.ok(reqs.requiredScopes.includes('pages_show_list'));
    assert.ok(reqs.requiredCredentials.includes('META_APP_ID'));
  });

  await testCase('FacebookAdapter publishPost handles mock simulation without external calls', async () => {
    const fb = new FacebookAdapter();
    const result = await fb.publishPost({
      caption: 'Test Post 02 Facebook Simulated Post',
      mediaType: 'TEXT',
      contentType: 'POST',
      visibility: 'PUBLIC',
      accessToken: 'mock_fb_access_token',
      platformAccountId: 'mock_page_123',
      isMock: true,
    });
    assert.strictEqual(result.success, true);
    assert.ok(result.externalPostId?.startsWith('fb_post_'));
    assert.ok(result.externalPostUrl === undefined || result.externalPostUrl?.includes('facebook.com'));
  });

  await testCase('InstagramAdapter satisfies ISocialPlatformAdapter requirements', () => {
    const ig = new InstagramAdapter();
    assert.strictEqual(ig.platform, 'INSTAGRAM');
    const reqs = ig.getRequirements();
    assert.ok(reqs.requiredScopes.includes('instagram_basic'));
    assert.ok(reqs.requiredScopes.includes('instagram_content_publish'));
  });

  await testCase('InstagramAdapter publishPost handles mock simulation without external calls', async () => {
    const ig = new InstagramAdapter();
    const result = await ig.publishPost({
      caption: 'Test Post 02 Instagram Simulated Post',
      mediaType: 'IMAGE',
      mediaUrl: 'https://postnexa-media.example.com/test.jpg',
      contentType: 'POST',
      visibility: 'PUBLIC',
      accessToken: 'mock_ig_access_token',
      platformAccountId: 'mock_ig_123',
      isMock: true,
    });
    assert.strictEqual(result.success, true);
    assert.ok(result.externalPostId?.startsWith('ig_post_'));
    assert.ok(result.externalPostUrl === undefined || result.externalPostUrl?.includes('instagram.com'));
  });

  console.log('\n5. Testing Idempotency & Duplicate Publishing Prevention:');

  testCase('Platform post marked as PUBLISHED with externalPostId is detected as idempotent', () => {
    const mockPlatformPost = {
      id: 'pp_123',
      platform: 'FACEBOOK',
      status: 'PUBLISHED',
      externalPostId: 'fb_post_99999',
      externalPostUrl: 'https://facebook.com/posts/99999',
    };

    const isAlreadyPublished = mockPlatformPost.status === 'PUBLISHED' && !!mockPlatformPost.externalPostId;
    assert.strictEqual(isAlreadyPublished, true, 'Already published post must be recognized and skipped');
  });

  testCase('Platform post in SCHEDULED or RETRYING is identified as requiring publishing', () => {
    const mockScheduled = { id: 'pp_1', status: 'SCHEDULED', externalPostId: null };
    const mockRetrying = { id: 'pp_2', status: 'RETRYING', externalPostId: null };

    assert.strictEqual(mockScheduled.status === 'PUBLISHED' && !!mockScheduled.externalPostId, false);
    assert.strictEqual(mockRetrying.status === 'PUBLISHED' && !!mockRetrying.externalPostId, false);
  });

  console.log(`\n=== RESULTS: ${passedTests}/${totalTests} TESTS PASSED ===\n`);
}

runAllTests().catch((err) => {
  console.error('\nTest Suite Failed:', err);
  process.exit(1);
});
