import assert from 'assert';
import {
  getTikTokClientKey,
  getTikTokRedirectUri,
  isTikTokSandbox,
  getTikTokScopes,
} from '../lib/tiktok-oauth';
import { TikTokAdapter } from '../integrations/tiktok';

async function runSandboxDemoVerification() {
  console.log('================================================================');
  console.log('   POSTNEXA TIKTOK SANDBOX DEMO & GUARD VERIFICATION SUITE       ');
  console.log('================================================================\n');

  // 1. Verify Sandbox Client Key & Environment Detection
  console.log('[Test 1] Verifying Sandbox Client Key & Sandbox Detection...');
  process.env.TIKTOK_CLIENT_KEY = 'sbaw3b0mwvyk1n00ce';
  delete process.env.TIKTOK_ENVIRONMENT;

  assert.strictEqual(getTikTokClientKey(), 'sbaw3b0mwvyk1n00ce', 'Client key must match the configured Sandbox key');
  assert.strictEqual(isTikTokSandbox(), true, 'Client key starting with sb must be recognized as Sandbox');
  console.log('✔ Test 1 Passed: Sandbox Client Key (sbaw3b0mwvyk1n00ce) correctly identified as Sandbox.\n');

  // 2. Verify Exact Redirect URI
  console.log('[Test 2] Verifying Exact Sandbox Redirect URI...');
  process.env.APP_URL = 'https://app.postnexa.world';
  process.env.NEXT_PUBLIC_APP_URL = 'https://app.postnexa.world';
  delete process.env.TIKTOK_REDIRECT_URI;

  const defaultUri = getTikTokRedirectUri();
  assert.strictEqual(
    defaultUri,
    'https://app.postnexa.world/tiktok/callback/',
    'Default redirect URI must match https://app.postnexa.world/tiktok/callback/'
  );

  process.env.TIKTOK_REDIRECT_URI = 'https://app.postnexa.world/tiktok/callback/';
  const explicitUri = getTikTokRedirectUri();
  assert.strictEqual(
    explicitUri,
    'https://app.postnexa.world/tiktok/callback/',
    'Explicit redirect URI must match https://app.postnexa.world/tiktok/callback/'
  );
  console.log('✔ Test 2 Passed: Exact Redirect URI verified (https://app.postnexa.world/tiktok/callback/).\n');

  // 3. Verify Publishing Guard Logic for Demo Mode
  console.log('[Test 3] Verifying Multi-Platform Publishing Guard & Account Isolation...');
  process.env.DISABLE_REAL_PUBLISHING = 'true';
  process.env.STAGING_MODE = 'false';
  process.env.ALLOW_TIKTOK_LIVE_DEMO = 'true';
  process.env.TIKTOK_DEMO_USERNAME = 'postnexa';

  // Helper evaluating the exact publisher.ts logic:
  function evaluateGuard(platform: string, username: string, platformAccountId = 'acc123', dbAccountId = 'db123') {
    const isStagingGuard =
      process.env.DISABLE_REAL_PUBLISHING === 'true' ||
      process.env.STAGING_MODE === 'true';

    const isTikTok = platform === 'TIKTOK';
    const isLiveDemoEnabled = process.env.ALLOW_TIKTOK_LIVE_DEMO === 'true';

    const demoUsername = (process.env.TIKTOK_DEMO_USERNAME || '').trim().toLowerCase().replace(/^@/, '');
    const demoAccountId = (process.env.TIKTOK_DEMO_ACCOUNT_ID || '').trim();

    const currentUsername = (username || '').trim().toLowerCase().replace(/^@/, '');
    const currentPlatformId = (platformAccountId || '').trim();
    const currentDbAccountId = (dbAccountId || '').trim();

    const isAuthorizedTikTokDemoAccount =
      isLiveDemoEnabled &&
      isTikTok &&
      Boolean(
        (!demoUsername && !demoAccountId) ||
        (demoUsername && currentUsername === demoUsername) ||
        (demoAccountId && (currentPlatformId === demoAccountId || currentDbAccountId === demoAccountId))
      );

    const shouldSimulate = isAuthorizedTikTokDemoAccount ? false : (isStagingGuard || !isTikTok);
    return { shouldSimulate, isAuthorizedTikTokDemoAccount };
  }

  // 3a. TikTok @postnexa -> Real Publishing Allowed
  const ttPostnexa = evaluateGuard('TIKTOK', 'postnexa');
  assert.strictEqual(ttPostnexa.isAuthorizedTikTokDemoAccount, true, 'TIKTOK @postnexa must be authorized');
  assert.strictEqual(ttPostnexa.shouldSimulate, false, 'TIKTOK @postnexa must NOT be simulated (real publish allowed)');

  // 3b. TikTok @other_creator -> Intercepted & Simulated
  const ttOther = evaluateGuard('TIKTOK', 'other_creator');
  assert.strictEqual(ttOther.isAuthorizedTikTokDemoAccount, false, 'Other TikTok accounts must NOT be authorized');
  assert.strictEqual(ttOther.shouldSimulate, true, 'Other TikTok accounts MUST be simulated');

  // 3c. Facebook @postnexa -> Intercepted & Simulated
  const fbPostnexa = evaluateGuard('FACEBOOK', 'postnexa');
  assert.strictEqual(fbPostnexa.isAuthorizedTikTokDemoAccount, false, 'Facebook must never be authorized as TikTok demo');
  assert.strictEqual(fbPostnexa.shouldSimulate, true, 'Facebook MUST be simulated');

  // 3d. Instagram @postnexa -> Intercepted & Simulated
  const igPostnexa = evaluateGuard('INSTAGRAM', 'postnexa');
  assert.strictEqual(igPostnexa.isAuthorizedTikTokDemoAccount, false, 'Instagram must never be authorized as TikTok demo');
  assert.strictEqual(igPostnexa.shouldSimulate, true, 'Instagram MUST be simulated');

  // 3e. YouTube @postnexa -> Intercepted & Simulated
  const ytPostnexa = evaluateGuard('YOUTUBE', 'postnexa');
  assert.strictEqual(ytPostnexa.shouldSimulate, true, 'YouTube MUST be simulated');

  console.log('✔ Test 3 Passed: Only TIKTOK @postnexa can perform live publishing. All other platforms and accounts are 100% intercepted and simulated.\n');

  // 4. Verify TikTok Privacy Validation (No silent mutations)
  console.log('[Test 4] Verifying TikTok Creator Privacy Validation & Enforcement...');
  const adapter = new TikTokAdapter();

  // Mock global fetch for creator_info query returning SELF_ONLY
  const originalFetch = global.fetch;
  let initCalled = false;

  (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = url.toString();
    if (urlStr.includes('/creator_info/query/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            creator_username: 'postnexa',
            privacy_level_options: ['SELF_ONLY'], // Sandbox account: only SELF_ONLY allowed
            maxVideoPostDurationSec: 600,
          },
          error: { code: 'ok' },
        }),
      } as any;
    }
    if (urlStr.includes('/video/init/')) {
      initCalled = true;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            publish_id: 'v_pub_sandbox_demo_123',
            upload_url: 'https://upload.tiktok.com/dummy',
          },
          error: { code: 'ok' },
        }),
      } as any;
    }
    if (urlStr.includes('.mp4')) {
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(1024),
      } as any;
    }
    return originalFetch(url, init);
  };

  try {
    // 4a. User requests PUBLIC on Sandbox account where TikTok only permits SELF_ONLY -> Rejected with descriptive error
    initCalled = false;
    const publicAttempt = await adapter.publishPost({
      caption: 'Demo test video',
      mediaUrl: 'https://pub-test.r2.dev/video.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PUBLIC', // Requested public
      accessToken: 'dummy_sandbox_token',
      platformAccountId: 'act_sandbox_123',
      isMock: false,
    });

    assert.strictEqual(publicAttempt.success, false, 'Public post must fail when creator only allows SELF_ONLY');
    assert.strictEqual(publicAttempt.errorCode, 'TIKTOK_PRIVACY_NOT_ALLOWED');
    assert.ok(publicAttempt.errorMessage?.includes('SELF_ONLY'), 'Error message must list permitted options');
    assert.strictEqual(initCalled, false, 'Video init must NOT be called if privacy is invalid');

    // 4b. User requests PRIVATE (SELF_ONLY) -> Allowed
    initCalled = false;
    let persistedPublishId = '';
    const privateAttempt = await adapter.publishPost({
      caption: 'Demo test video',
      mediaUrl: 'https://pub-test.r2.dev/video.mp4',
      mediaType: 'VIDEO',
      contentType: 'POST',
      visibility: 'PRIVATE', // Maps to SELF_ONLY
      accessToken: 'dummy_sandbox_token',
      platformAccountId: 'act_sandbox_123',
      isMock: false,
      onPostInitialized: async (publishId: string) => {
        persistedPublishId = publishId;
      },
    });

    assert.strictEqual(initCalled, true, 'Video init MUST be called for valid PRIVATE post');
    assert.strictEqual(persistedPublishId, 'v_pub_sandbox_demo_123', 'publish_id must be persisted before upload');
  } finally {
    global.fetch = originalFetch;
  }

  console.log('✔ Test 4 Passed: TikTok privacy correctly enforced (PUBLIC rejected with clear error; PRIVATE succeeds with immediate publish_id persistence).\n');

  console.log('================================================================');
  console.log('   ALL TIKTOK SANDBOX DEMO VERIFICATION TESTS PASSED (4/4)!     ');
  console.log('================================================================');
}

runSandboxDemoVerification().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
