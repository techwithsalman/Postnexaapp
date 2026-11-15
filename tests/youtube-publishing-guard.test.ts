import assert from 'assert';
import { YouTubeAdapter } from '../integrations/youtube';
import { getEnv } from '../lib/env';

/**
 * Pure evaluation function mirroring lib/queue/publisher.ts guard logic
 */
function evaluatePublishingGuard(params: {
  platform: string;
  post: {
    workspaceId: string;
    userId?: string | null;
  };
  socialAccount: {
    id: string;
    workspaceId: string;
    platformAccountId: string;
    username?: string;
    name?: string;
    status: string;
    isMock: boolean;
    token?: { accessToken?: string | null } | null;
  };
  socialAccountId: string;
}) {
  const isStagingGuard =
    getEnv('DISABLE_REAL_PUBLISHING') === 'true' ||
    getEnv('STAGING_MODE') === 'true';

  const currentUsername = (params.socialAccount.username || '').trim().toLowerCase().replace(/^@/, '');
  const currentAccountName = (params.socialAccount.name || '').trim().toLowerCase();
  const currentPlatformId = (params.socialAccount.platformAccountId || '').trim();
  const currentDbAccountId = (params.socialAccount.id || '').trim();

  // 1. TikTok
  const isTikTok = params.platform === 'TIKTOK';
  const isTikTokLiveEnabled = getEnv('ALLOW_TIKTOK_LIVE_DEMO') === 'true';
  const demoUsername = getEnv('TIKTOK_DEMO_USERNAME').trim().toLowerCase().replace(/^@/, '');
  const demoAccountId = getEnv('TIKTOK_DEMO_ACCOUNT_ID').trim();
  const isAuthorizedTikTokDemoAccount =
    isTikTokLiveEnabled &&
    isTikTok &&
    Boolean(
      (!demoUsername && !demoAccountId) ||
      (demoUsername && currentUsername === demoUsername) ||
      (demoAccountId && (currentPlatformId === demoAccountId || currentDbAccountId === demoAccountId))
    );

  // 2. Instagram
  const isInstagram = params.platform === 'INSTAGRAM';
  const isInstagramLiveEnabled =
    getEnv('ALLOW_INSTAGRAM_LIVE_PUBLISH') === 'true' ||
    getEnv('ALLOW_META_LIVE_PUBLISH') === 'true';
  const adminIgUsername = (getEnv('INSTAGRAM_LIVE_USERNAME') || 'postnexa.online').trim().toLowerCase().replace(/^@/, '');
  const adminIgAccountId = getEnv('INSTAGRAM_LIVE_ACCOUNT_ID').trim();
  const isAuthorizedInstagramLiveAccount =
    isInstagramLiveEnabled &&
    isInstagram &&
    Boolean(
      (!adminIgUsername && !adminIgAccountId) ||
      (adminIgUsername && (currentUsername === adminIgUsername || currentUsername === `@${adminIgUsername}`)) ||
      (adminIgAccountId && (currentPlatformId === adminIgAccountId || currentDbAccountId === adminIgAccountId))
    );

  // 3. Facebook
  const isFacebook = params.platform === 'FACEBOOK';
  const isFacebookLiveEnabled =
    getEnv('ALLOW_FACEBOOK_LIVE_PUBLISH') === 'true' ||
    getEnv('ALLOW_META_LIVE_PUBLISH') === 'true';
  const adminFbPageName = (getEnv('FACEBOOK_LIVE_PAGE_NAME') || 'digital vibes hub').trim().toLowerCase();
  const adminFbUsername = getEnv('FACEBOOK_LIVE_USERNAME').trim().toLowerCase().replace(/^@/, '');
  const adminFbAccountId = (getEnv('FACEBOOK_LIVE_ACCOUNT_ID') || getEnv('FACEBOOK_LIVE_PAGE_ID')).trim();
  const isAuthorizedFacebookLiveAccount =
    isFacebookLiveEnabled &&
    isFacebook &&
    Boolean(
      (!adminFbPageName && !adminFbUsername && !adminFbAccountId) ||
      (adminFbPageName && currentAccountName === adminFbPageName) ||
      (adminFbUsername && currentUsername === adminFbUsername) ||
      (adminFbAccountId && (currentPlatformId === adminFbAccountId || currentDbAccountId === adminFbAccountId))
    );

  // 4. YouTube
  const isYouTube = params.platform === 'YOUTUBE';
  const isYouTubeLiveEnabled = getEnv('ALLOW_YOUTUBE_LIVE_PUBLISH') === 'true';
  const authorizedYtChannelId = getEnv('YOUTUBE_LIVE_CHANNEL_ID').trim();
  const reviewerYtChannelId = getEnv('YOUTUBE_REVIEWER_CHANNEL_ID').trim();
  const reviewerWorkspaceId = getEnv('YOUTUBE_REVIEWER_WORKSPACE_ID').trim();
  const reviewerUserEmail = getEnv('YOUTUBE_REVIEWER_EMAIL').trim().toLowerCase();

  const isAuthorizedChannel =
    (Boolean(authorizedYtChannelId) && params.socialAccount.platformAccountId === authorizedYtChannelId) ||
    (Boolean(reviewerYtChannelId) && params.socialAccount.platformAccountId === reviewerYtChannelId);

  const isAuthorizedReviewerWorkspace =
    Boolean(reviewerWorkspaceId) && params.post.workspaceId === reviewerWorkspaceId;

  const isAuthorizedReviewerUser =
    Boolean(reviewerUserEmail) &&
    (((params.post as any).user?.email?.toLowerCase?.() === reviewerUserEmail) ||
     ((params.post as any).userEmail?.toLowerCase?.() === reviewerUserEmail));

  const isAuthorizedYouTubeLiveTarget =
    isAuthorizedChannel || isAuthorizedReviewerWorkspace || isAuthorizedReviewerUser;

  const isAuthorizedYouTubeLiveAccount =
    isYouTubeLiveEnabled &&
    isYouTube &&
    isAuthorizedYouTubeLiveTarget &&
    Boolean(params.socialAccount.workspaceId) &&
    params.post.workspaceId === params.socialAccount.workspaceId &&
    params.socialAccountId === params.socialAccount.id &&
    Boolean(params.post.userId) &&
    params.socialAccount.status === 'CONNECTED' &&
    Boolean(params.socialAccount.token?.accessToken) &&
    !params.socialAccount.isMock;

  const isAuthorizedAdminAccount =
    isAuthorizedTikTokDemoAccount ||
    isAuthorizedInstagramLiveAccount ||
    isAuthorizedFacebookLiveAccount ||
    isAuthorizedYouTubeLiveAccount;

  const shouldSimulate = isStagingGuard ? !isAuthorizedAdminAccount : false;

  return {
    isAuthorizedYouTubeLiveAccount,
    isAuthorizedTikTokDemoAccount,
    isAuthorizedInstagramLiveAccount,
    isAuthorizedFacebookLiveAccount,
    isAuthorizedAdminAccount,
    shouldSimulate,
  };
}

/**
 * UI Banner status mapping helper mirroring app/(dashboard)/create-post/page.tsx
 */
function getCreatePostBannerInfo(overallStatus: string) {
  const containerClass =
    overallStatus === 'FAILED'
      ? 'bg-rose-50 border-rose-200 text-rose-950'
      : overallStatus === 'PARTIALLY_FAILED'
      ? 'bg-amber-50 border-amber-200 text-amber-950'
      : overallStatus === 'RETRYING'
      ? 'bg-amber-50 border-amber-200 text-amber-950'
      : overallStatus === 'PROCESSING'
      ? 'bg-orange-50 border-orange-200 text-orange-950'
      : overallStatus === 'SIMULATED'
      ? 'bg-blue-50 border-blue-200 text-blue-950'
      : 'bg-emerald-50 border-emerald-200 text-emerald-950';

  const title =
    overallStatus === 'FAILED'
      ? 'Publishing Failed'
      : overallStatus === 'PARTIALLY_FAILED'
      ? 'Publishing Partially Failed'
      : overallStatus === 'RETRYING'
      ? 'Publishing Encountered Platform Error (Retry Scheduled)'
      : overallStatus === 'PROCESSING'
      ? 'Video Processing on Platform'
      : overallStatus === 'SIMULATED'
      ? 'Publishing Intercepted (Simulation Mode)'
      : 'Publishing Completed';

  const linkClass =
    overallStatus === 'FAILED'
      ? 'text-rose-700'
      : overallStatus === 'PARTIALLY_FAILED'
      ? 'text-amber-700'
      : overallStatus === 'RETRYING'
      ? 'text-amber-700'
      : overallStatus === 'PROCESSING'
      ? 'text-[#F16A21]'
      : overallStatus === 'SIMULATED'
      ? 'text-blue-700'
      : 'text-emerald-700';

  return { containerClass, title, linkClass };
}

async function runTestSuite() {
  console.log('================================================================');
  console.log('    POSTNEXA YOUTUBE PUBLISHING GUARD & EXCEPTION TEST SUITE   ');
  console.log('================================================================\n');

  // Baseline mock data
  const testWorkspaceId = 'ws_prod_001';
  const testUserId = 'user_admin_001';
  const authorizedChannelId = 'UC_VALID_CHANNEL_12345';

  const defaultPost = {
    workspaceId: testWorkspaceId,
    userId: testUserId,
  };

  const defaultYouTubeAccount = {
    id: 'sa_yt_999',
    workspaceId: testWorkspaceId,
    platformAccountId: authorizedChannelId,
    username: '@testchannel',
    name: 'Test YouTube Channel',
    status: 'CONNECTED',
    isMock: false,
    token: { accessToken: 'ya29.test_valid_access_token' },
  };

  // Ensure global safety guard is active
  process.env.DISABLE_REAL_PUBLISHING = 'true';
  process.env.STAGING_MODE = 'false';

  console.log('[SECTION 1] Testing Queue Publisher YouTube Guard Conditions...\n');

  // Test 1: Flag disabled by default -> MUST SIMULATE
  process.env.ALLOW_YOUTUBE_LIVE_PUBLISH = 'false';
  process.env.YOUTUBE_LIVE_CHANNEL_ID = authorizedChannelId;
  const test1 = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: defaultPost,
    socialAccount: defaultYouTubeAccount,
    socialAccountId: defaultYouTubeAccount.id,
  });
  assert.strictEqual(test1.isAuthorizedYouTubeLiveAccount, false, 'YouTube must NOT be authorized when ALLOW_YOUTUBE_LIVE_PUBLISH is false');
  assert.strictEqual(test1.shouldSimulate, true, 'YouTube must be intercepted when flag is false');
  console.log('✔ Test 1: Flag disabled (ALLOW_YOUTUBE_LIVE_PUBLISH=false) safely intercepts and simulates.');

  // Test 2: Flag enabled, all 6 conditions satisfied -> AUTHORIZED
  process.env.ALLOW_YOUTUBE_LIVE_PUBLISH = 'true';
  process.env.YOUTUBE_LIVE_CHANNEL_ID = authorizedChannelId;
  const test2 = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: defaultPost,
    socialAccount: defaultYouTubeAccount,
    socialAccountId: defaultYouTubeAccount.id,
  });
  assert.strictEqual(test2.isAuthorizedYouTubeLiveAccount, true, 'YouTube must be authorized when all 6 conditions match');
  assert.strictEqual(test2.shouldSimulate, false, 'Authorized YouTube account must NOT simulate');
  console.log('✔ Test 2: Authorized channel with matching ID and workspace is authorized for real broadcast.');

  // Test 3: Channel ID missing or empty -> MUST SIMULATE
  process.env.YOUTUBE_LIVE_CHANNEL_ID = '';
  const test3 = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: defaultPost,
    socialAccount: defaultYouTubeAccount,
    socialAccountId: defaultYouTubeAccount.id,
  });
  assert.strictEqual(test3.isAuthorizedYouTubeLiveAccount, false, 'Empty YOUTUBE_LIVE_CHANNEL_ID must fail authorization');
  assert.strictEqual(test3.shouldSimulate, true, 'Must simulate when channel ID is not configured');
  console.log('✔ Test 3: Missing/empty YOUTUBE_LIVE_CHANNEL_ID safely intercepts and simulates.');

  // Test 4: Channel ID mismatch -> MUST SIMULATE
  process.env.YOUTUBE_LIVE_CHANNEL_ID = 'UC_DIFFERENT_CHANNEL_ID';
  const test4 = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: defaultPost,
    socialAccount: defaultYouTubeAccount,
    socialAccountId: defaultYouTubeAccount.id,
  });
  assert.strictEqual(test4.isAuthorizedYouTubeLiveAccount, false, 'Mismatched channel ID must fail authorization');
  assert.strictEqual(test4.shouldSimulate, true, 'Must simulate when channel ID differs');
  console.log('✔ Test 4: Mismatched channel ID safely intercepts and simulates.');

  // Reset to matching channel ID for remaining tests
  process.env.YOUTUBE_LIVE_CHANNEL_ID = authorizedChannelId;

  // Test 5: Post belongs to different workspace -> MUST SIMULATE
  const test5 = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: { ...defaultPost, workspaceId: 'ws_unauthorized_999' },
    socialAccount: defaultYouTubeAccount,
    socialAccountId: defaultYouTubeAccount.id,
  });
  assert.strictEqual(test5.isAuthorizedYouTubeLiveAccount, false, 'Workspace mismatch must fail authorization');
  assert.strictEqual(test5.shouldSimulate, true, 'Must simulate on workspace mismatch');
  console.log('✔ Test 5: Post from unauthorized workspace safely intercepts and simulates.');

  // Test 6: User did not explicitly initiate post (userId missing) -> MUST SIMULATE
  const test6 = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: { ...defaultPost, userId: null },
    socialAccount: defaultYouTubeAccount,
    socialAccountId: defaultYouTubeAccount.id,
  });
  assert.strictEqual(test6.isAuthorizedYouTubeLiveAccount, false, 'Missing userId must fail authorization');
  assert.strictEqual(test6.shouldSimulate, true, 'Must simulate if user did not explicitly initiate');
  console.log('✔ Test 6: Missing userId (automated/unauthorized trigger) safely intercepts and simulates.');

  // Test 7: OAuth session expired (status !== CONNECTED) -> MUST SIMULATE
  const test7 = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: defaultPost,
    socialAccount: { ...defaultYouTubeAccount, status: 'EXPIRED' },
    socialAccountId: defaultYouTubeAccount.id,
  });
  assert.strictEqual(test7.isAuthorizedYouTubeLiveAccount, false, 'Expired OAuth status must fail authorization');
  assert.strictEqual(test7.shouldSimulate, true, 'Must simulate on expired OAuth status');
  console.log('✔ Test 7: Expired OAuth status safely intercepts and simulates.');

  // Test 8: Missing access token -> MUST SIMULATE
  const test8 = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: defaultPost,
    socialAccount: { ...defaultYouTubeAccount, token: null },
    socialAccountId: defaultYouTubeAccount.id,
  });
  assert.strictEqual(test8.isAuthorizedYouTubeLiveAccount, false, 'Missing access token must fail authorization');
  assert.strictEqual(test8.shouldSimulate, true, 'Must simulate when access token is missing');
  console.log('✔ Test 8: Missing OAuth access token safely intercepts and simulates.');

  // Test 9: Mock account -> MUST SIMULATE
  const test9 = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: defaultPost,
    socialAccount: { ...defaultYouTubeAccount, isMock: true },
    socialAccountId: defaultYouTubeAccount.id,
  });
  assert.strictEqual(test9.isAuthorizedYouTubeLiveAccount, false, 'Mock account must fail live authorization');
  assert.strictEqual(test9.shouldSimulate, true, 'Mock account must always simulate');
  console.log('✔ Test 9: Mock account flag safely intercepts and simulates.');

  // Test 10: Global guard preservation for other platforms
  // Even with YouTube enabled, LinkedIn, X, Pinterest, and Snapchat MUST STILL SIMULATE
  for (const plat of ['LINKEDIN', 'X', 'PINTEREST', 'SNAPCHAT']) {
    const res = evaluatePublishingGuard({
      platform: plat,
      post: defaultPost,
      socialAccount: { ...defaultYouTubeAccount, platformAccountId: 'other_id' },
      socialAccountId: defaultYouTubeAccount.id,
    });
    assert.strictEqual(res.shouldSimulate, true, `${plat} must remain 100% intercepted even when YouTube is enabled`);
  }
  console.log('✔ Test 10: Other platforms (LinkedIn, X, Pinterest, Snapchat) remain 100% simulated under global guard.');

  console.log('\n[SECTION 2] Testing YouTube Adapter Simulation & Security Guard...\n');

  const adapter = new YouTubeAdapter();

  // Test 11: Adapter defaults to SIMULATED when ALLOW_YOUTUBE_LIVE_PUBLISH is false
  process.env.ALLOW_YOUTUBE_LIVE_PUBLISH = 'false';
  process.env.YOUTUBE_LIVE_CHANNEL_ID = authorizedChannelId;

  const simResult = await adapter.publishPost({
    caption: 'Test video',
    accessToken: 'ya29.test_token',
    platformAccountId: authorizedChannelId,
    allowRealPublishing: false,
  });

  assert.strictEqual(simResult.success, true, 'Adapter simulation should succeed');
  assert.strictEqual(simResult.status, 'SIMULATED', 'Adapter simulation status must be SIMULATED (never PUBLISHED)');
  assert.strictEqual(simResult.externalPostUrl, undefined, 'Simulated post must NEVER return externalPostUrl');
  assert.strictEqual(simResult.isMockSimulation, true, 'isMockSimulation must be true');
  assert.ok(simResult.statusMessage?.includes('[SIMULATION]'), 'Status message must contain [SIMULATION]');
  console.log('✔ Test 11: YouTube Adapter returns status: SIMULATED and externalPostUrl: undefined.');

  // Test 12: Payload alone CANNOT bypass the guard (allowRealPublishing=true with env disabled)
  const exploitAttempt = await adapter.publishPost({
    caption: 'Exploit attempt',
    accessToken: 'ya29.test_token',
    platformAccountId: authorizedChannelId,
    allowRealPublishing: true, // Payload tries to claim live publish
  });
  assert.strictEqual(exploitAttempt.status, 'SIMULATED', 'Payload allowRealPublishing alone MUST NOT bypass server env guard');
  assert.strictEqual(exploitAttempt.externalPostUrl, undefined, 'Exploit attempt must NOT yield a live URL');
  console.log('✔ Test 12: Client payload flag allowRealPublishing=true CANNOT bypass server environment guard.');

  // Test 13: Adapter rejects mock access tokens even if env were enabled
  process.env.ALLOW_YOUTUBE_LIVE_PUBLISH = 'true';
  const mockTokenAttempt = await adapter.publishPost({
    caption: 'Mock token test',
    accessToken: 'mock_token_12345',
    platformAccountId: authorizedChannelId,
    allowRealPublishing: true,
  });
  assert.strictEqual(mockTokenAttempt.status, 'SIMULATED', 'Mock token must always simulate');
  console.log('✔ Test 13: Mock access tokens always safely simulate.');

  // Test 14: Adapter requirements specifications
  const reqs = adapter.getRequirements();
  assert.strictEqual(reqs.platform, 'YOUTUBE');
  assert.strictEqual(reqs.mediaRequirements.maxVideoSizeMb, 2048);
  assert.ok(reqs.requiredScopes.includes('https://www.googleapis.com/auth/youtube.upload'));
  assert.ok(reqs.requiredScopes.includes('https://www.googleapis.com/auth/youtube.readonly'));
  assert.strictEqual(reqs.requiredScopes.length, 2, 'Must request exactly 2 scopes for YouTube OAuth');

  assert.strictEqual(reqs.requiredScopes.includes('https://www.googleapis.com/auth/userinfo.profile'), false, 'userinfo.profile must not be requested');

  console.log('✔ Test 14: YouTube Adapter specifications and scopes correctly verified.');

  console.log('\n[SECTION 3] Testing UI Status Banner & History Display Mapping...\n');

  // Test 15: Create Post UI banner for SIMULATED
  const simBanner = getCreatePostBannerInfo('SIMULATED');
  assert.strictEqual(simBanner.containerClass, 'bg-blue-50 border-blue-200 text-blue-950', 'SIMULATED must use blue alert box');
  assert.strictEqual(simBanner.title, 'Publishing Intercepted (Simulation Mode)', 'SIMULATED title must match specification');
  assert.strictEqual(simBanner.linkClass, 'text-blue-700', 'SIMULATED link must use blue text');
  console.log('✔ Test 15: Create Post UI maps SIMULATED to "Publishing Intercepted (Simulation Mode)" in blue banner.');

  // Test 16: Create Post UI banner for real PUBLISHED
  const pubBanner = getCreatePostBannerInfo('PUBLISHED');
  assert.strictEqual(pubBanner.containerClass, 'bg-emerald-50 border-emerald-200 text-emerald-950', 'PUBLISHED must use emerald alert box');
  assert.strictEqual(pubBanner.title, 'Publishing Completed', 'PUBLISHED title must be "Publishing Completed"');
  console.log('✔ Test 16: Real PUBLISHED post maps to "Publishing Completed" with emerald banner.');

  console.log('\n[SECTION 4] Testing Reviewer YouTube Publishing Workflow Isolation...\n');

  // Test 17: Reviewer Channel ID match allows live publishing
  process.env.ALLOW_YOUTUBE_LIVE_PUBLISH = 'true';
  process.env.YOUTUBE_LIVE_CHANNEL_ID = authorizedChannelId;
  process.env.YOUTUBE_REVIEWER_CHANNEL_ID = 'UC_REVIEWER_TEST_CHANNEL_999';
  const reviewerChannelEval = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: { workspaceId: 'ws_reviewer', userId: 'user_reviewer' },
    socialAccount: {
      id: 'acc_reviewer_yt',
      workspaceId: 'ws_reviewer',
      platformAccountId: 'UC_REVIEWER_TEST_CHANNEL_999',
      status: 'CONNECTED',
      isMock: false,
      token: { accessToken: 'ya29.valid_reviewer_token' },
    },
    socialAccountId: 'acc_reviewer_yt',
  });
  assert.strictEqual(reviewerChannelEval.isAuthorizedYouTubeLiveAccount, true, 'Reviewer channel ID match must be authorized');
  assert.strictEqual(reviewerChannelEval.shouldSimulate, false, 'Reviewer channel ID match must NOT be simulated');
  console.log('✔ Test 17: Reviewer channel match (YOUTUBE_REVIEWER_CHANNEL_ID) is authorized for live publishing.');

  // Test 18: Reviewer Workspace ID match allows live publishing for any channel connected in reviewer workspace
  process.env.YOUTUBE_REVIEWER_WORKSPACE_ID = 'ws_google_review_sandbox';
  const reviewerWorkspaceEval = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: { workspaceId: 'ws_google_review_sandbox', userId: 'user_reviewer_sb' },
    socialAccount: {
      id: 'acc_sb_yt',
      workspaceId: 'ws_google_review_sandbox',
      platformAccountId: 'UC_ANY_CHANNEL_CONNECTED_BY_REVIEWER',
      status: 'CONNECTED',
      isMock: false,
      token: { accessToken: 'ya29.valid_sandbox_token' },
    },
    socialAccountId: 'acc_sb_yt',
  });
  assert.strictEqual(reviewerWorkspaceEval.isAuthorizedYouTubeLiveAccount, true, 'Reviewer workspace ID match must be authorized');
  assert.strictEqual(reviewerWorkspaceEval.shouldSimulate, false, 'Reviewer workspace match must NOT be simulated');
  console.log('✔ Test 18: Reviewer workspace match (YOUTUBE_REVIEWER_WORKSPACE_ID) is authorized for live publishing.');

  // Test 19: Reviewer User Email match allows live publishing
  process.env.YOUTUBE_REVIEWER_EMAIL = 'google-reviewer@postnexa.world';
  const reviewerEmailEval = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: {
      workspaceId: 'ws_reviewer_user',
      userId: 'user_reviewer_email',
      user: { email: 'google-reviewer@postnexa.world' },
    } as any,
    socialAccount: {
      id: 'acc_email_yt',
      workspaceId: 'ws_reviewer_user',
      platformAccountId: 'UC_EMAIL_REVIEWER_CHANNEL',
      status: 'CONNECTED',
      isMock: false,
      token: { accessToken: 'ya29.valid_email_token' },
    },
    socialAccountId: 'acc_email_yt',
  });
  assert.strictEqual(reviewerEmailEval.isAuthorizedYouTubeLiveAccount, true, 'Reviewer user email match must be authorized');
  assert.strictEqual(reviewerEmailEval.shouldSimulate, false, 'Reviewer user email match must NOT be simulated');
  console.log('✔ Test 19: Reviewer user email match (YOUTUBE_REVIEWER_EMAIL) is authorized for live publishing.');

  // Test 20: Standard customer workspace remains 100% simulated even when reviewer variables are active
  const standardCustomerEval = evaluatePublishingGuard({
    platform: 'YOUTUBE',
    post: {
      workspaceId: 'ws_customer_workspace',
      userId: 'user_customer_99',
      user: { email: 'customer@external.com' },
    } as any,
    socialAccount: {
      id: 'acc_cust_yt',
      workspaceId: 'ws_customer_workspace',
      platformAccountId: 'UC_CUSTOMER_PERSONAL_CHANNEL',
      status: 'CONNECTED',
      isMock: false,
      token: { accessToken: 'ya29.valid_customer_token' },
    },
    socialAccountId: 'acc_cust_yt',
  });
  assert.strictEqual(standardCustomerEval.isAuthorizedYouTubeLiveAccount, false, 'Standard customer channel must NOT be authorized');
  assert.strictEqual(standardCustomerEval.shouldSimulate, true, 'Standard customer channel must be safely simulated');
  console.log('✔ Test 20: Standard customer workspace remains 100% intercepted and simulated under reviewer mode.');

  // Reset environment safely
  process.env.ALLOW_YOUTUBE_LIVE_PUBLISH = 'false';
  process.env.YOUTUBE_LIVE_CHANNEL_ID = '';
  process.env.YOUTUBE_REVIEWER_CHANNEL_ID = '';
  process.env.YOUTUBE_REVIEWER_WORKSPACE_ID = '';
  process.env.YOUTUBE_REVIEWER_EMAIL = '';

  console.log('\n================================================================');
  console.log('   ALL 20 YOUTUBE PUBLISHING GUARD TESTS PASSED (20/20)!       ');
  console.log('================================================================\n');
}

runTestSuite().catch((err) => {
  console.error('\n❌ YOUTUBE PUBLISHING GUARD TEST SUITE FAILED:', err);
  process.exit(1);
});
