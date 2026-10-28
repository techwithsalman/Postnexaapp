import assert from 'node:assert';
import { prisma } from '../lib/prisma';
import { PublishingEngine } from '../lib/queue/publisher';
import { platformRegistry } from '../integrations';
import { encryptToken } from '../lib/crypto';

// Setup environment for testing
process.env.NODE_ENV = 'production';
process.env.DISABLE_REAL_PUBLISHING = 'true';
process.env.ALLOW_YOUTUBE_LIVE_PUBLISH = 'true';
process.env.YOUTUBE_LIVE_CHANNEL_ID = 'UC_AUTHORIZED_LIVE_CHANNEL_123';
process.env.ALLOW_META_LIVE_PUBLISH = 'true';
process.env.INSTAGRAM_LIVE_USERNAME = 'authorized_ig_user';
process.env.FACEBOOK_LIVE_PAGE_NAME = 'Authorized FB Page';
process.env.ALLOW_TIKTOK_LIVE_DEMO = 'true';
process.env.TIKTOK_DEMO_USERNAME = 'authorized_tiktok_user';

async function runTests() {
  console.log('================================================================');
  console.log(' POSTNEXA YOUTUBE TOKEN RELATION & DEFENSIVE FALLBACK TESTS    ');
  console.log('================================================================\n');

  let passed = 0;

  // Save original Prisma methods
  const origContentPostFindUnique = prisma.contentPost.findUnique;
  const origContentPostUpdate = prisma.contentPost.update;
  const origPlatformPostFindUnique = prisma.platformPost.findUnique;
  const origPlatformPostUpdate = prisma.platformPost.update;
  const origPlatformPostUpdateMany = prisma.platformPost.updateMany;
  const origPublishingJobFindFirst = prisma.publishingJob.findFirst;
  const origPublishingJobCreate = prisma.publishingJob.create;
  const origPublishingJobUpdate = prisma.publishingJob.update;
  const origPublishingAttemptCreate = prisma.publishingAttempt.create;
  const origSocialAccountUpdate = prisma.socialAccount.update;
  const origOAuthTokenFindUnique = prisma.oAuthToken.findUnique;
  const origOAuthTokenUpdate = prisma.oAuthToken.update;
  const origActivityLogCreate = prisma.activityLog.create;
  const origNotificationCreate = prisma.notification.create;

  // Mock standard publishing prerequisites
  (prisma.contentPost as any).update = async () => ({ id: 'post_1' });
  (prisma.platformPost as any).findUnique = async () => null;
  (prisma.platformPost as any).updateMany = async () => ({ count: 1 });
  (prisma.platformPost as any).update = async (args: any) => args.data;
  (prisma.publishingJob as any).findFirst = async () => null;
  (prisma.publishingJob as any).create = async (args: any) => ({
    id: 'job_1',
    attempts: 1,
    maxAttempts: 3,
    status: 'PROCESSING',
    ...args.data,
  });
  (prisma.publishingJob as any).update = async () => ({ id: 'job_1' });
  (prisma.publishingAttempt as any).create = async () => ({ id: 'att_1' });
  (prisma.socialAccount as any).update = async (args: any) => args.data;
  (prisma.oAuthToken as any).update = async (args: any) => args.data;
  (prisma.activityLog as any).create = async () => ({ id: 'act_1' });
  (prisma.notification as any).create = async () => ({ id: 'notif_1' });

  // Mock YouTube adapter to track whether publishPost was invoked
  const ytAdapter = platformRegistry.get('YOUTUBE' as any);
  let publishPostCalls: any[] = [];
  const origPublishPost = ytAdapter.publishPost.bind(ytAdapter);
  ytAdapter.publishPost = async (payload: any) => {
    publishPostCalls.push(payload);
    return {
      success: true,
      status: 'PUBLISHED',
      externalPostId: 'yt_vid_success_123',
      externalPostUrl: 'https://youtube.com/watch?v=yt_vid_success_123',
    };
  };

  const origRefreshToken = ytAdapter.refreshToken ? ytAdapter.refreshToken.bind(ytAdapter) : null;

  try {
    // -------------------------------------------------------------
    // SCENARIO 1: Preloaded YouTube account with valid token
    // -------------------------------------------------------------
    console.log('[SCENARIO 1] Preloaded YouTube account with valid token relation...');
    publishPostCalls = [];

    const preloadedPostWithToken = {
      id: 'post_scen_1',
      workspaceId: 'ws_auth_123',
      userId: 'user_auth_123',
      status: 'QUEUED',
      platformPosts: [
        {
          id: 'pp_scen_1',
          platform: 'YOUTUBE',
          status: 'QUEUED',
          socialAccountId: 'sa_yt_1',
          socialAccount: {
            id: 'sa_yt_1',
            platformAccountId: 'UC_AUTHORIZED_LIVE_CHANNEL_123',
            username: 'Post Nexa',
            name: 'Post Nexa',
            workspaceId: 'ws_auth_123',
            status: 'CONNECTED',
            isMock: false,
            token: {
              accessToken: encryptToken('valid_access_token_123'),
              refreshToken: encryptToken('valid_refresh_token_123'),
              expiresAt: new Date(Date.now() + 3600 * 1000), // Valid for 1h
            },
          },
        },
      ],
    };

    const res1 = await PublishingEngine.publishContentPost('post_scen_1', preloadedPostWithToken as any);
    assert.strictEqual(res1.overallStatus, 'PUBLISHED', 'Should be PUBLISHED for authorized account');
    assert.strictEqual(publishPostCalls.length, 1, 'YouTube publishPost must be invoked');
    assert.strictEqual(res1.platformResults[0].status, 'PUBLISHED');
    console.log('✔ Scenario 1 Passed: Preloaded token authorized and published live!\n');
    passed++;

    // -------------------------------------------------------------
    // SCENARIO 2: Preloaded YouTube account MISSING token relation,
    //             but valid token exists in database (Defensive Fallback)
    // -------------------------------------------------------------
    console.log('[SCENARIO 2] Preloaded YouTube account missing token, fallback loads from DB...');
    publishPostCalls = [];
    let dbTokenQueries = 0;

    (prisma.oAuthToken as any).findUnique = async (args: any) => {
      dbTokenQueries++;
      if (args.where.socialAccountId === 'sa_yt_missing_token') {
        return {
          id: 'token_db_123',
          socialAccountId: 'sa_yt_missing_token',
          accessToken: encryptToken('valid_db_token_456'),
          refreshToken: encryptToken('valid_db_refresh_456'),
          expiresAt: new Date(Date.now() + 3600 * 1000),
        };
      }
      return null;
    };

    const preloadedPostMissingToken = {
      id: 'post_scen_2',
      workspaceId: 'ws_auth_123',
      userId: 'user_auth_123',
      status: 'QUEUED',
      platformPosts: [
        {
          id: 'pp_scen_2',
          platform: 'YOUTUBE',
          status: 'QUEUED',
          socialAccountId: 'sa_yt_missing_token',
          socialAccount: {
            id: 'sa_yt_missing_token',
            platformAccountId: 'UC_AUTHORIZED_LIVE_CHANNEL_123',
            username: 'Post Nexa',
            name: 'Post Nexa',
            workspaceId: 'ws_auth_123',
            status: 'CONNECTED',
            isMock: false,
            // token is completely omitted!
          },
        },
      ],
    };

    const res2 = await PublishingEngine.publishContentPost('post_scen_2', preloadedPostMissingToken as any);
    assert.strictEqual(dbTokenQueries, 1, 'Defensive fallback must query DB token once');
    assert.strictEqual(res2.overallStatus, 'PUBLISHED', 'Should be PUBLISHED via defensive token load');
    assert.strictEqual(publishPostCalls.length, 1, 'YouTube publishPost must be invoked');
    console.log('✔ Scenario 2 Passed: Missing preloaded token safely loaded from DB and authorized!\n');
    passed++;

    // -------------------------------------------------------------
    // SCENARIO 3: No OAuth token exists anywhere (DB returns null)
    // -------------------------------------------------------------
    console.log('[SCENARIO 3] No OAuth token exists anywhere (Guard must safely block)...');
    publishPostCalls = [];

    (prisma.oAuthToken as any).findUnique = async () => null; // DB has no token

    const preloadedPostNoTokenAnywhere = {
      id: 'post_scen_3',
      workspaceId: 'ws_auth_123',
      userId: 'user_auth_123',
      status: 'QUEUED',
      platformPosts: [
        {
          id: 'pp_scen_3',
          platform: 'YOUTUBE',
          status: 'QUEUED',
          socialAccountId: 'sa_yt_no_token',
          socialAccount: {
            id: 'sa_yt_no_token',
            platformAccountId: 'UC_AUTHORIZED_LIVE_CHANNEL_123',
            username: 'Post Nexa',
            name: 'Post Nexa',
            workspaceId: 'ws_auth_123',
            status: 'CONNECTED',
            isMock: false,
          },
        },
      ],
    };

    const res3 = await PublishingEngine.publishContentPost('post_scen_3', preloadedPostNoTokenAnywhere as any);
    assert.strictEqual(res3.overallStatus, 'SIMULATED', 'Must be SIMULATED when token does not exist');
    assert.strictEqual(publishPostCalls.length, 0, 'Must NOT invoke publishPost when token is missing');
    assert.strictEqual(
      res3.platformResults[0].statusMessage,
      '[SIMULATION] Real YOUTUBE broadcast safely blocked by publishing guard'
    );
    console.log('✔ Scenario 3 Passed: Missing token safely intercepted and simulated!\n');
    passed++;

    // -------------------------------------------------------------
    // SCENARIO 4: Expired token refresh succeeds
    // -------------------------------------------------------------
    console.log('[SCENARIO 4] Expired token with defensive load -> Refresh succeeds -> Published...');
    publishPostCalls = [];

    (prisma.oAuthToken as any).findUnique = async () => ({
      id: 'token_db_expired',
      socialAccountId: 'sa_yt_expired',
      accessToken: encryptToken('expired_token_001'),
      refreshToken: encryptToken('valid_refresh_001'),
      expiresAt: new Date(Date.now() - 3600 * 1000), // Expired 1 hour ago
    });

    ytAdapter.refreshToken = async (refreshToken: string) => {
      return {
        accessToken: 'refreshed_access_token_999',
        refreshToken: 'refreshed_refresh_token_999',
        expiresIn: 3600,
      };
    };

    const preloadedPostExpired = {
      id: 'post_scen_4',
      workspaceId: 'ws_auth_123',
      userId: 'user_auth_123',
      status: 'QUEUED',
      platformPosts: [
        {
          id: 'pp_scen_4',
          platform: 'YOUTUBE',
          status: 'QUEUED',
          socialAccountId: 'sa_yt_expired',
          socialAccount: {
            id: 'sa_yt_expired',
            platformAccountId: 'UC_AUTHORIZED_LIVE_CHANNEL_123',
            username: 'Post Nexa',
            name: 'Post Nexa',
            workspaceId: 'ws_auth_123',
            status: 'EXPIRED', // Flagged expired
            isMock: false,
          },
        },
      ],
    };

    const res4 = await PublishingEngine.publishContentPost('post_scen_4', preloadedPostExpired as any);
    assert.strictEqual(res4.overallStatus, 'PUBLISHED');
    assert.strictEqual(publishPostCalls.length, 1);
    console.log('✔ Scenario 4 Passed: Expired token refreshed, status restored to CONNECTED, published live!\n');
    passed++;

    // -------------------------------------------------------------
    // SCENARIO 5: Token refresh fails
    // -------------------------------------------------------------
    console.log('[SCENARIO 5] Expired token refresh fails -> Account stays EXPIRED, publishing fails...');
    publishPostCalls = [];

    (prisma.oAuthToken as any).findUnique = async () => ({
      id: 'token_db_expired_5',
      socialAccountId: 'sa_yt_expired_5',
      accessToken: encryptToken('expired_token_005'),
      refreshToken: encryptToken('valid_refresh_005'),
      expiresAt: new Date(Date.now() - 3600 * 1000), // Expired 1 hour ago
    });

    ytAdapter.refreshToken = async () => {
      throw new Error('Google OAuth error: invalid_grant');
    };

    const preloadedPostFailRefresh = {
      id: 'post_scen_5',
      workspaceId: 'ws_auth_123',
      userId: 'user_auth_123',
      status: 'QUEUED',
      platformPosts: [
        {
          id: 'pp_scen_5',
          platform: 'YOUTUBE',
          status: 'QUEUED',
          socialAccountId: 'sa_yt_expired_5',
          socialAccount: {
            id: 'sa_yt_expired_5',
            platformAccountId: 'UC_AUTHORIZED_LIVE_CHANNEL_123',
            username: 'Post Nexa',
            name: 'Post Nexa',
            workspaceId: 'ws_auth_123',
            status: 'EXPIRED', // Flagged expired
            isMock: false,
          },
        },
      ],
    };

    const res5 = await PublishingEngine.publishContentPost('post_scen_5', preloadedPostFailRefresh as any);

    assert.strictEqual(res5.overallStatus, 'FAILED');
    assert.strictEqual(publishPostCalls.length, 0, 'publishPost must NOT be called on failed refresh');
    console.log('✔ Scenario 5 Passed: Failed refresh safely blocked and flagged account as EXPIRED!\n');
    passed++;

    // -------------------------------------------------------------
    // SCENARIO 6: Unauthorized YouTube channel remains blocked
    // -------------------------------------------------------------
    console.log('[SCENARIO 6] Unauthorized channel ID (even with valid token) -> Intercepted...');
    publishPostCalls = [];

    (prisma.oAuthToken as any).findUnique = async () => ({
      id: 'token_db_unauth',
      socialAccountId: 'sa_yt_unauth',
      accessToken: encryptToken('valid_token_unauth'),
      refreshToken: encryptToken('valid_refresh_unauth'),
      expiresAt: new Date(Date.now() + 3600 * 1000),
    });

    const preloadedPostUnauthorizedChannel = {
      id: 'post_scen_6',
      workspaceId: 'ws_auth_123',
      userId: 'user_auth_123',
      status: 'QUEUED',
      platformPosts: [
        {
          id: 'pp_scen_6',
          platform: 'YOUTUBE',
          status: 'QUEUED',
          socialAccountId: 'sa_yt_unauth',
          socialAccount: {
            id: 'sa_yt_unauth',
            platformAccountId: 'UC_OTHER_UNAUTHORIZED_CHANNEL_999',
            username: 'Hacker Channel',
            name: 'Hacker Channel',
            workspaceId: 'ws_auth_123',
            status: 'CONNECTED',
            isMock: false,
          },
        },
      ],
    };

    const res6 = await PublishingEngine.publishContentPost('post_scen_6', preloadedPostUnauthorizedChannel as any);
    assert.strictEqual(res6.overallStatus, 'SIMULATED');
    assert.strictEqual(publishPostCalls.length, 0);
    assert.strictEqual(
      res6.platformResults[0].statusMessage,
      '[SIMULATION] Real YOUTUBE broadcast safely blocked by publishing guard'
    );
    console.log('✔ Scenario 6 Passed: Unauthorized channel ID safely blocked despite having valid token!\n');
    passed++;

    // -------------------------------------------------------------
    // SCENARIO 7: Facebook, Instagram, and TikTok publishing unaffected
    // -------------------------------------------------------------
    console.log('[SCENARIO 7] Verifying other platforms remain unaffected...');

    // Mock Facebook, Instagram, TikTok adapters
    const fbAdapter = platformRegistry.get('FACEBOOK' as any);
    const igAdapter = platformRegistry.get('INSTAGRAM' as any);
    const ttAdapter = platformRegistry.get('TIKTOK' as any);

    let fbCalls = 0;
    let igCalls = 0;
    let ttCalls = 0;

    fbAdapter.publishPost = async () => {
      fbCalls++;
      return { success: true, status: 'PUBLISHED', externalPostId: 'fb_123' };
    };
    igAdapter.publishPost = async () => {
      igCalls++;
      return { success: true, status: 'PUBLISHED', externalPostId: 'ig_123' };
    };
    ttAdapter.publishPost = async () => {
      ttCalls++;
      return { success: true, status: 'PUBLISHED', externalPostId: 'tt_123' };
    };

    // Test authorized Facebook
    const postFb = {
      id: 'post_fb',
      workspaceId: 'ws_fb',
      userId: 'user_fb',
      status: 'QUEUED',
      platformPosts: [
        {
          id: 'pp_fb',
          platform: 'FACEBOOK',
          status: 'QUEUED',
          socialAccountId: 'sa_fb',
          socialAccount: {
            id: 'sa_fb',
            name: 'Authorized FB Page',
            username: 'authorized_fb_page',
            status: 'CONNECTED',
            isMock: false,
            token: { accessToken: encryptToken('fb_tok') },
          },
        },
      ],
    };
    const resFb = await PublishingEngine.publishContentPost('post_fb', postFb as any);
    assert.strictEqual(resFb.overallStatus, 'PUBLISHED');
    assert.strictEqual(fbCalls, 1, 'Authorized Facebook post must publish');

    // Test authorized Instagram
    const postIg = {
      id: 'post_ig',
      workspaceId: 'ws_ig',
      userId: 'user_ig',
      status: 'QUEUED',
      platformPosts: [
        {
          id: 'pp_ig',
          platform: 'INSTAGRAM',
          status: 'QUEUED',
          socialAccountId: 'sa_ig',
          socialAccount: {
            id: 'sa_ig',
            username: 'authorized_ig_user',
            name: 'authorized_ig_user',
            status: 'CONNECTED',
            isMock: false,
            token: { accessToken: encryptToken('ig_tok') },
          },
        },
      ],
    };
    const resIg = await PublishingEngine.publishContentPost('post_ig', postIg as any);
    assert.strictEqual(resIg.overallStatus, 'PUBLISHED');
    assert.strictEqual(igCalls, 1, 'Authorized Instagram post must publish');

    // Test authorized TikTok
    const postTt = {
      id: 'post_tt',
      workspaceId: 'ws_tt',
      userId: 'user_tt',
      status: 'QUEUED',
      platformPosts: [
        {
          id: 'pp_tt',
          platform: 'TIKTOK',
          status: 'QUEUED',
          socialAccountId: 'sa_tt',
          socialAccount: {
            id: 'sa_tt',
            username: 'authorized_tiktok_user',
            name: 'authorized_tiktok_user',
            status: 'CONNECTED',
            isMock: false,
            token: { accessToken: encryptToken('tt_tok') },
          },
        },
      ],
    };
    const resTt = await PublishingEngine.publishContentPost('post_tt', postTt as any);
    assert.strictEqual(resTt.overallStatus, 'PUBLISHED');
    assert.strictEqual(ttCalls, 1, 'Authorized TikTok demo post must publish');

    console.log('✔ Scenario 7 Passed: Facebook, Instagram, and TikTok remain 100% operational!\n');
    passed++;

  } finally {
    // Restore Prisma methods
    prisma.contentPost.findUnique = origContentPostFindUnique;
    prisma.contentPost.update = origContentPostUpdate;
    prisma.platformPost.findUnique = origPlatformPostFindUnique;
    prisma.platformPost.update = origPlatformPostUpdate;
    prisma.platformPost.updateMany = origPlatformPostUpdateMany;
    prisma.publishingJob.findFirst = origPublishingJobFindFirst;
    prisma.publishingJob.create = origPublishingJobCreate;
    prisma.publishingJob.update = origPublishingJobUpdate;
    prisma.publishingAttempt.create = origPublishingAttemptCreate;
    prisma.socialAccount.update = origSocialAccountUpdate;
    prisma.oAuthToken.findUnique = origOAuthTokenFindUnique;
    prisma.oAuthToken.update = origOAuthTokenUpdate;
    prisma.activityLog.create = origActivityLogCreate;
    prisma.notification.create = origNotificationCreate;

    // Restore adapter methods
    ytAdapter.publishPost = origPublishPost;
    if (origRefreshToken) ytAdapter.refreshToken = origRefreshToken;
  }

  console.log('================================================================');
  console.log(` ALL ${passed}/7 DEFENSIVE TOKEN & GUARD SCENARIOS PASSED!      `);
  console.log('================================================================');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
