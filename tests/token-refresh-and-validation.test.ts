import assert from 'assert';
import { validateWorkspacePostTargets } from '../lib/social-account-validation';
import prisma from '../lib/prisma';
import * as tiktokOAuth from '../lib/tiktok-oauth';
import { encryptToken } from '../lib/crypto';

async function runTests() {
  console.log('=== Starting Token Refresh and Account Target Validation Tests ===\n');

  // Test 1: Validation with no accounts
  console.log('Test 1: Empty target settings...');
  const emptyRes = await validateWorkspacePostTargets('ws_test_1', []);
  assert.deepStrictEqual(emptyRes, [], 'Empty settings should return empty array');
  console.log('✔ Test 1 Passed: Empty settings returns [].\n');

  // Test 2: Specific error messaging for unavailable / disconnected accounts
  console.log('Test 2: Specific reconnection error message for unavailable accounts...');

  const originalFindMany = prisma.socialAccount.findMany;
  (prisma.socialAccount as any).findMany = async (args: any) => {
    return [
      {
        id: 'acc_tt_1',
        workspaceId: 'ws_test_1',
        platform: 'TIKTOK',
        name: 'TikTok Creator Official',
        username: 'creator_official',
        status: 'NEEDS_RECONNECTION',
        token: null, // No refresh token available
      },
    ];
  };

  try {
    let errorCaught: any = null;
    try {
      await validateWorkspacePostTargets('ws_test_1', [
        { socialAccountId: 'acc_tt_1', platform: 'TIKTOK' },
      ]);
    } catch (err: any) {
      errorCaught = err;
    }

    assert.ok(errorCaught, 'Must throw error when account needs reconnection');
    assert.ok(
      errorCaught.message.includes('TIKTOK (@creator_official)'),
      `Error message must specifically identify the account name and handle. Received: ${errorCaught.message}`
    );
    assert.ok(
      errorCaught.message.includes('require reconnection before publishing'),
      'Error message must state reconnection requirement'
    );
    console.log(`✔ Test 2 Passed: Descriptive error thrown: "${errorCaught.message}"\n`);
  } finally {
    prisma.socialAccount.findMany = originalFindMany;
  }

  // Test 3: On-demand auto-refresh during post target validation
  console.log('Test 3: On-demand auto-refresh during post target validation...');
  process.env.TIKTOK_CLIENT_KEY = 'mock_tt_key';
  process.env.TIKTOK_CLIENT_SECRET = 'mock_tt_secret';
  process.env.ENCRYPTION_KEY = '01234567890123456789012345678901';

  const originalUpdate = prisma.socialAccount.update;
  const originalTokenUpdate = prisma.oAuthToken.update;
  const originalFetch = global.fetch;

  let dbAccountUpdatedStatus = '';
  let tokenRefreshFetchCalled = false;
  let userInfoValidationFetchCalled = false;

  (prisma.socialAccount as any).update = async (args: any) => {
    dbAccountUpdatedStatus = args.data?.status;
    return {};
  };
  (prisma.oAuthToken as any).update = async () => ({});

  (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = url.toString();
    if (urlStr.includes('/v2/oauth/token/')) {
      tokenRefreshFetchCalled = true;
      return {
        ok: true,
        json: async () => ({
          access_token: 'refreshed_access_token_xyz',
          refresh_token: 'refreshed_refresh_token_xyz',
          expires_in: 86400,
        }),
      } as any;
    }
    if (urlStr.includes('/v2/user/info/')) {
      userInfoValidationFetchCalled = true;
      return {
        ok: true,
        json: async () => ({
          data: {
            user: {
              open_id: 'real_open_id_123',
              display_name: 'Auto Refresh User',
            },
          },
        }),
      } as any;
    }
    return originalFetch(url, init);
  };

  const validEncryptedRefresh = encryptToken('valid_refresh_token_to_decrypt');

  (prisma.socialAccount as any).findMany = async (args: any) => {
    return [
      {
        id: 'acc_tt_expired',
        workspaceId: 'ws_test_1',
        platform: 'TIKTOK',
        platformAccountId: 'real_open_id_123',
        name: 'TikTok Auto Refresh Creator',
        username: 'autorefresh_user',
        status: 'EXPIRED',
        token: {
          id: 'token_123',
          accessToken: 'enc_old_acc',
          refreshToken: validEncryptedRefresh,
          expiresAt: new Date(Date.now() - 3600000), // Expired 1 hour ago
        },
      },
    ];
  };

  try {
    const validated = await validateWorkspacePostTargets('ws_test_1', [
      { socialAccountId: 'acc_tt_expired', platform: 'TIKTOK' },
    ]);

    assert.strictEqual(tokenRefreshFetchCalled, true, 'TikTok OAuth refresh endpoint should have been called');
    assert.strictEqual(userInfoValidationFetchCalled, true, 'TikTok user info validation endpoint should have been called');
    assert.strictEqual(dbAccountUpdatedStatus, 'CONNECTED', 'Database status must be updated to CONNECTED after validation');
    assert.strictEqual(validated.length, 1, 'Validation should succeed after token refresh');
    assert.strictEqual(validated[0].socialAccountId, 'acc_tt_expired');
    console.log('✔ Test 3 Passed: Expired TikTok account auto-refreshed, validated with creator info, and restored to CONNECTED.\n');
  } finally {
    prisma.socialAccount.findMany = originalFindMany;
    prisma.socialAccount.update = originalUpdate;
    prisma.oAuthToken.update = originalTokenUpdate;
    global.fetch = originalFetch;
  }

  // Test 4: Missing Account Detection
  console.log('Test 4: Missing or deleted account detection...');
  (prisma.socialAccount as any).findMany = async () => [];

  try {
    let missingError: any = null;
    try {
      await validateWorkspacePostTargets('ws_test_1', [
        { socialAccountId: 'deleted_acc_id', platform: 'INSTAGRAM' },
      ]);
    } catch (err: any) {
      missingError = err;
    }

    assert.ok(missingError, 'Must throw when account does not exist');
    assert.ok(missingError.message.includes('could not be found'));
    console.log(`✔ Test 4 Passed: Missing account error: "${missingError.message}"\n`);
  } finally {
    prisma.socialAccount.findMany = originalFindMany;
  }

  console.log('=== ALL TOKEN REFRESH & VALIDATION TESTS PASSED SUCCESSFULLY! ===');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
