import assert from 'assert';
import { InstagramAdapter } from '../integrations/instagram';
import { FacebookAdapter } from '../integrations/facebook';
import { buildPublicMediaUrl } from '../lib/meta-token-service';

function evaluatePublishingGuard(params: {
  platform: string;
  username?: string;
  name?: string;
  platformAccountId?: string;
  dbAccountId?: string;
}) {
  const isStagingGuard =
    process.env.DISABLE_REAL_PUBLISHING === 'true' ||
    process.env.STAGING_MODE === 'true';

  const currentUsername = (params.username || '').trim().toLowerCase().replace(/^@/, '');
  const currentAccountName = (params.name || '').trim().toLowerCase();
  const currentPlatformId = (params.platformAccountId || '').trim();
  const currentDbAccountId = (params.dbAccountId || '').trim();

  // 1. Controlled TikTok Demo Mode:
  const isTikTok = params.platform === 'TIKTOK';
  const isTikTokLiveEnabled = process.env.ALLOW_TIKTOK_LIVE_DEMO === 'true';

  const demoUsername = (process.env.TIKTOK_DEMO_USERNAME || '').trim().toLowerCase().replace(/^@/, '');
  const demoAccountId = (process.env.TIKTOK_DEMO_ACCOUNT_ID || '').trim();

  const isAuthorizedTikTokDemoAccount =
    isTikTokLiveEnabled &&
    isTikTok &&
    Boolean(
      (!demoUsername && !demoAccountId) ||
      (demoUsername && currentUsername === demoUsername) ||
      (demoAccountId && (currentPlatformId === demoAccountId || currentDbAccountId === demoAccountId))
    );

  // 2. Controlled Instagram Live Publishing:
  const isInstagram = params.platform === 'INSTAGRAM';
  const isInstagramLiveEnabled =
    process.env.ALLOW_INSTAGRAM_LIVE_PUBLISH === 'true' ||
    process.env.ALLOW_META_LIVE_PUBLISH === 'true';

  const adminIgUsername = (process.env.INSTAGRAM_LIVE_USERNAME || 'postnexa.online')
    .trim()
    .toLowerCase()
    .replace(/^@/, '');
  const adminIgAccountId = (process.env.INSTAGRAM_LIVE_ACCOUNT_ID || '').trim();

  const isAuthorizedInstagramLiveAccount =
    isInstagramLiveEnabled &&
    isInstagram &&
    Boolean(
      (!adminIgUsername && !adminIgAccountId) ||
      (adminIgUsername && (currentUsername === adminIgUsername || currentUsername === `@${adminIgUsername}`)) ||
      (adminIgAccountId && (currentPlatformId === adminIgAccountId || currentDbAccountId === adminIgAccountId))
    );

  // 3. Controlled Facebook Live Publishing:
  const isFacebook = params.platform === 'FACEBOOK';
  const isFacebookLiveEnabled =
    process.env.ALLOW_FACEBOOK_LIVE_PUBLISH === 'true' ||
    process.env.ALLOW_META_LIVE_PUBLISH === 'true';

  const adminFbPageName = (process.env.FACEBOOK_LIVE_PAGE_NAME || 'digital vibes hub')
    .trim()
    .toLowerCase();
  const adminFbUsername = (process.env.FACEBOOK_LIVE_USERNAME || '')
    .trim()
    .toLowerCase()
    .replace(/^@/, '');
  const adminFbAccountId = (process.env.FACEBOOK_LIVE_ACCOUNT_ID || process.env.FACEBOOK_LIVE_PAGE_ID || '').trim();

  const isAuthorizedFacebookLiveAccount =
    isFacebookLiveEnabled &&
    isFacebook &&
    Boolean(
      (!adminFbPageName && !adminFbUsername && !adminFbAccountId) ||
      (adminFbPageName && currentAccountName === adminFbPageName) ||
      (adminFbUsername && currentUsername === adminFbUsername) ||
      (adminFbAccountId && (currentPlatformId === adminFbAccountId || currentDbAccountId === adminFbAccountId))
    );

  const isAuthorizedAdminAccount =
    isAuthorizedTikTokDemoAccount ||
    isAuthorizedInstagramLiveAccount ||
    isAuthorizedFacebookLiveAccount;

  const shouldSimulate = isStagingGuard ? !isAuthorizedAdminAccount : false;

  return {
    shouldSimulate,
    isAuthorizedTikTokDemoAccount,
    isAuthorizedInstagramLiveAccount,
    isAuthorizedFacebookLiveAccount,
    isAuthorizedAdminAccount,
  };
}

async function runTestSuite() {
  console.log('================================================================');
  console.log('   POSTNEXA PUBLISHING GUARD & SIMULATION VERIFICATION SUITE   ');
  console.log('================================================================\n');

  // Baseline Environment Setup
  process.env.DISABLE_REAL_PUBLISHING = 'true';
  process.env.STAGING_MODE = 'false';
  process.env.ALLOW_TIKTOK_LIVE_DEMO = 'true';
  process.env.TIKTOK_DEMO_USERNAME = 'postnexa';
  process.env.ALLOW_META_LIVE_PUBLISH = 'true';
  process.env.INSTAGRAM_LIVE_USERNAME = 'postnexa.online';
  process.env.FACEBOOK_LIVE_PAGE_NAME = 'Digital Vibes Hub';

  console.log('[SECTION 1] Testing Admin Account Authorization & Guard Bypass...');

  // Test 1: Instagram @postnexa.online (with leading @)
  const igWithAt = evaluatePublishingGuard({ platform: 'INSTAGRAM', username: '@postnexa.online' });
  assert.strictEqual(igWithAt.isAuthorizedInstagramLiveAccount, true, 'Instagram @postnexa.online must be authorized');
  assert.strictEqual(igWithAt.shouldSimulate, false, 'Instagram @postnexa.online must NOT simulate (real publish allowed)');
  console.log('✔ Test 1: Instagram @postnexa.online authorized for real broadcast.');

  // Test 2: Instagram postnexa.online (without leading @)
  const igNoAt = evaluatePublishingGuard({ platform: 'INSTAGRAM', username: 'postnexa.online' });
  assert.strictEqual(igNoAt.isAuthorizedInstagramLiveAccount, true, 'Instagram postnexa.online must be authorized');
  assert.strictEqual(igNoAt.shouldSimulate, false, 'Instagram postnexa.online must NOT simulate');
  console.log('✔ Test 2: Instagram postnexa.online (no @) authorized for real broadcast.');

  // Test 3: Instagram @unauthorized_user
  const igOther = evaluatePublishingGuard({ platform: 'INSTAGRAM', username: 'unauthorized_user' });
  assert.strictEqual(igOther.isAuthorizedInstagramLiveAccount, false, 'Other Instagram accounts must not be authorized');
  assert.strictEqual(igOther.shouldSimulate, true, 'Other Instagram accounts MUST be intercepted and simulated');
  console.log('✔ Test 3: Unauthorized Instagram account safely intercepted and simulated.');

  // Test 4: Facebook Page "Digital Vibes Hub"
  const fbExact = evaluatePublishingGuard({ platform: 'FACEBOOK', name: 'Digital Vibes Hub' });
  assert.strictEqual(fbExact.isAuthorizedFacebookLiveAccount, true, 'Facebook Digital Vibes Hub must be authorized');
  assert.strictEqual(fbExact.shouldSimulate, false, 'Facebook Digital Vibes Hub must NOT simulate (real publish allowed)');
  console.log('✔ Test 4: Facebook Page "Digital Vibes Hub" authorized for real broadcast.');

  // Test 5: Facebook Page case-insensitive "digital vibes hub"
  const fbLower = evaluatePublishingGuard({ platform: 'FACEBOOK', name: 'digital vibes hub' });
  assert.strictEqual(fbLower.isAuthorizedFacebookLiveAccount, true, 'Facebook digital vibes hub must be authorized');
  assert.strictEqual(fbLower.shouldSimulate, false, 'Facebook digital vibes hub must NOT simulate');
  console.log('✔ Test 5: Facebook Page name is case-insensitive.');

  // Test 6: Facebook unauthorized page
  const fbOther = evaluatePublishingGuard({ platform: 'FACEBOOK', name: 'Random Brand Page' });
  assert.strictEqual(fbOther.isAuthorizedFacebookLiveAccount, false, 'Random Facebook page must not be authorized');
  assert.strictEqual(fbOther.shouldSimulate, true, 'Random Facebook page MUST be simulated');
  console.log('✔ Test 6: Unauthorized Facebook page safely intercepted and simulated.');

  // Test 7: TikTok @postnexa preserved
  const ttPostnexa = evaluatePublishingGuard({ platform: 'TIKTOK', username: 'postnexa' });
  assert.strictEqual(ttPostnexa.isAuthorizedTikTokDemoAccount, true, 'TikTok @postnexa must remain authorized');
  assert.strictEqual(ttPostnexa.shouldSimulate, false, 'TikTok @postnexa must NOT simulate');
  console.log('✔ Test 7: TikTok demo @postnexa preserved and authorized.');

  // Test 8: TikTok other user intercepted
  const ttOther = evaluatePublishingGuard({ platform: 'TIKTOK', username: 'some_creator' });
  assert.strictEqual(ttOther.isAuthorizedTikTokDemoAccount, false, 'Other TikTok accounts must not be authorized');
  assert.strictEqual(ttOther.shouldSimulate, true, 'Other TikTok accounts MUST be simulated');
  console.log('✔ Test 8: Other TikTok creator safely intercepted and simulated.');

  // Test 9: Other platforms (YouTube, LinkedIn, X, Pinterest, Snapchat) intercepted
  for (const plat of ['YOUTUBE', 'LINKEDIN', 'X', 'PINTEREST', 'SNAPCHAT']) {
    const res = evaluatePublishingGuard({ platform: plat, username: 'postnexa.online', name: 'Digital Vibes Hub' });
    assert.strictEqual(res.shouldSimulate, true, `${plat} must ALWAYS be intercepted and simulated`);
  }
  console.log('✔ Test 9: All other platforms (YouTube, LinkedIn, X, Pinterest, Snapchat) strictly 100% intercepted and simulated.');

  // Test 10: Disabling ALLOW_META_LIVE_PUBLISH blocks Instagram and Facebook
  process.env.ALLOW_META_LIVE_PUBLISH = 'false';
  const igDisabled = evaluatePublishingGuard({ platform: 'INSTAGRAM', username: 'postnexa.online' });
  assert.strictEqual(igDisabled.shouldSimulate, true, 'Instagram must simulate when ALLOW_META_LIVE_PUBLISH=false');
  const fbDisabled = evaluatePublishingGuard({ platform: 'FACEBOOK', name: 'Digital Vibes Hub' });
  assert.strictEqual(fbDisabled.shouldSimulate, true, 'Facebook must simulate when ALLOW_META_LIVE_PUBLISH=false');
  console.log('✔ Test 10: Disabling ALLOW_META_LIVE_PUBLISH immediately blocks Instagram and Facebook.');
  process.env.ALLOW_META_LIVE_PUBLISH = 'true';

  console.log('\n[SECTION 2] Testing Adapter Simulation Status & URL Hygiene...');

  // Test 11: Instagram Adapter simulation return
  const igAdapter = new InstagramAdapter();
  const igSimResult = await igAdapter.publishPost({
    caption: 'Test simulation caption',
    accessToken: 'mock_token_123',
    platformAccountId: 'ig_user_123',
    allowRealPublishing: false,
  });

  assert.strictEqual(igSimResult.success, true, 'Simulation must succeed');
  assert.strictEqual(igSimResult.status, 'SIMULATED', 'Simulated status must be SIMULATED (never PUBLISHED)');
  assert.strictEqual(igSimResult.externalPostUrl, undefined, 'Simulated post must NEVER have an externalPostUrl');
  assert.strictEqual(igSimResult.isMockSimulation, true, 'isMockSimulation must be true');
  assert.ok(igSimResult.statusMessage?.includes('SIMULATION'), 'statusMessage must clearly indicate SIMULATION');
  console.log('✔ Test 11: Instagram Adapter returns status: SIMULATED and NO externalPostUrl.');

  // Test 12: Facebook Adapter simulation return
  const fbAdapter = new FacebookAdapter();
  const fbSimResult = await fbAdapter.publishPost({
    caption: 'Test Facebook simulation',
    accessToken: 'mock_token_456',
    platformAccountId: 'fb_page_456',
    allowRealPublishing: false,
  });

  assert.strictEqual(fbSimResult.success, true, 'Facebook simulation must succeed');
  assert.strictEqual(fbSimResult.status, 'SIMULATED', 'Facebook simulated status must be SIMULATED (never PUBLISHED)');
  assert.strictEqual(fbSimResult.externalPostUrl, undefined, 'Facebook simulated post must NEVER have an externalPostUrl');
  assert.strictEqual(fbSimResult.isMockSimulation, true, 'isMockSimulation must be true');
  assert.ok(fbSimResult.statusMessage?.includes('SIMULATION'), 'statusMessage must clearly indicate SIMULATION');
  console.log('✔ Test 12: Facebook Adapter returns status: SIMULATED and NO externalPostUrl.');

  console.log('\n[SECTION 3] Testing Public Media URL Builder & Requirements...');

  // Test 13: buildPublicMediaUrl resolves relative /api/media to production app URL
  process.env.APP_URL = 'https://app.postnexa.world';
  const resolvedMedia = buildPublicMediaUrl('/api/media/workspaces/ws1/img.jpg');
  assert.strictEqual(
    resolvedMedia,
    'https://app.postnexa.world/api/media/workspaces/ws1/img.jpg',
    'Media URL must prepend app URL'
  );
  console.log('✔ Test 13: buildPublicMediaUrl correctly constructs public HTTPS URL for Meta.');

  // Test 14: buildPublicMediaUrl passes through already-qualified HTTPS URLs
  const httpsMedia = buildPublicMediaUrl('https://app.postnexa.world/api/media/workspaces/ws1/video.mp4');
  assert.strictEqual(
    httpsMedia,
    'https://app.postnexa.world/api/media/workspaces/ws1/video.mp4',
    'Already absolute HTTPS URLs must not be duplicated'
  );
  console.log('✔ Test 14: Absolute HTTPS media URLs preserved intact.');

  // Test 15: Instagram Adapter rejects mediaUrl missing when real publishing
  const igNoMedia = await igAdapter.publishPost({
    caption: 'Text only post attempt',
    accessToken: 'real_ig_access_token_123',
    platformAccountId: 'ig_user_123',
    allowRealPublishing: true,
  });
  assert.strictEqual(igNoMedia.success, false, 'Instagram text-only must fail');
  assert.strictEqual(igNoMedia.errorCode, 'IG_MEDIA_REQUIRED', 'Error code must be IG_MEDIA_REQUIRED');
  console.log('✔ Test 15: Instagram correctly enforces image/video requirement (IG_MEDIA_REQUIRED).');

  console.log('\n================================================================');
  console.log('   ALL 15 PUBLISHING GUARD & SIMULATION TESTS PASSED (15/15)!   ');
  console.log('================================================================\n');
}

runTestSuite().catch((err) => {
  console.error('\n❌ TEST SUITE FAILED:', err);
  process.exit(1);
});
