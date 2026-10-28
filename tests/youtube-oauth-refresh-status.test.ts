import assert from 'assert';
import prisma from '../lib/prisma';
import { PublishingEngine } from '../lib/queue/publisher';
import { platformRegistry } from '../integrations';
import { encryptToken } from '../lib/crypto';
import { getEnv } from '../lib/env';

process.env.ENCRYPTION_KEY = '01234567890123456789012345678901';
process.env.DISABLE_REAL_PUBLISHING = 'true';
process.env.ALLOW_YOUTUBE_LIVE_PUBLISH = 'true';
process.env.YOUTUBE_LIVE_CHANNEL_ID = 'UC_AUTHORIZED_CHANNEL_123';

async function runTests() {
  console.log('================================================================');
  console.log(' POSTNEXA YOUTUBE OAUTH STATUS & GUARD REGRESSION TEST SUITE   ');
  console.log('================================================================\n');

  const authorizedChannelId = 'UC_AUTHORIZED_CHANNEL_123';
  const workspaceId = 'ws_test_001';
  const userId = 'user_test_001';
  const socialAccountId = 'sa_yt_001';
  const platformPostId = 'ppost_yt_001';
  const contentPostId = 'cpost_yt_001';

  // Back up original Prisma methods and adapter
  const originalPlatformPostFindUnique = prisma.platformPost.findUnique;
  const originalPlatformPostUpdateMany = prisma.platformPost.updateMany;
  const originalPlatformPostUpdate = prisma.platformPost.update;
  const originalContentPostFindUnique = prisma.contentPost.findUnique;
  const originalContentPostUpdate = prisma.contentPost.update;
  const originalSocialAccountUpdate = prisma.socialAccount.update;
  const originalOAuthTokenUpdate = prisma.oAuthToken.update;
  const originalPublishingJobFindFirst = prisma.publishingJob.findFirst;
  const originalPublishingJobCreate = prisma.publishingJob.create;
  const originalPublishingJobUpdate = prisma.publishingJob.update;
  const originalWorkspaceFindUnique = prisma.workspace.findUnique;
  const originalPublishingAttemptCreate = prisma.publishingAttempt.create;
  const originalActivityLogCreate = prisma.activityLog.create;
  const originalNotificationCreate = prisma.notification.create;

  const ytAdapter = platformRegistry.get('YOUTUBE');
  const originalRefreshToken = ytAdapter.refreshToken;
  const originalPublishPost = ytAdapter.publishPost;

  try {
    // --- TEST 1: EXPIRED status -> Successful Refresh -> CONNECTED -> Authorized Live Publishing ---
    console.log('[TEST 1] Testing EXPIRED -> Successful refresh -> Status CONNECTED -> Authorized publishing...');

    let dbAccountStatus = 'EXPIRED';
    let dbTokenUpdated = false;
    let adapterPublishCalled = false;
    let publishedAllowedLive = false;

    // Mock Workspace check
    (prisma.workspace as any).findUnique = async () => ({
      id: workspaceId,
      status: 'ACTIVE',
      suspendedReason: null,
    });

    // Mock ContentPost
    (prisma.contentPost as any).findUnique = async () => ({
      id: contentPostId,
      workspaceId,
      userId,
      title: 'YouTube Test',
      masterCaption: 'Testing YouTube upload status fix',
      scheduledFor: null,
      publishedAt: null,
      mediaAsset: null,
      platformPosts: [
        {
          id: platformPostId,
          contentPostId,
          socialAccountId,
          platform: 'YOUTUBE',
          customCaption: null,
          hashtags: null,
          contentType: 'VIDEO',
          visibility: 'PRIVATE',
          metadata: JSON.stringify({ youtubeTitle: 'YouTube Test' }),
          status: 'QUEUED',
          externalPostId: null,
          externalPostUrl: null,
          errorMessage: null,
          socialAccount: {
            id: socialAccountId,
            workspaceId,
            platform: 'YOUTUBE',
            platformAccountId: authorizedChannelId,
            name: 'Post Nexa',
            username: 'Post Nexa',
            status: 'EXPIRED', // Starting in EXPIRED state!
            isMock: false,
            token: {
              id: 'token_001',
              socialAccountId,
              accessToken: encryptToken('old_expired_access_token'),
              refreshToken: encryptToken('valid_refresh_token'),
              expiresAt: new Date(Date.now() - 1000 * 60), // Expired 1 min ago
            },
          },
        },
      ],
    });

    (prisma.contentPost as any).update = async () => ({ id: contentPostId });
    (prisma.platformPost as any).findUnique = async () => null;
    (prisma.platformPost as any).updateMany = async () => ({ count: 1 });
    (prisma.platformPost as any).update = async () => ({ id: platformPostId });
    (prisma.publishingJob as any).findFirst = async () => null;
    (prisma.publishingJob as any).create = async (args: any) => ({
      id: 'job_001',
      ...args.data,
    });
    (prisma.publishingJob as any).update = async () => ({ id: 'job_001' });
    (prisma.publishingAttempt as any).create = async (args: any) => ({ id: 'attempt_001', ...args.data });
    (prisma.activityLog as any).create = async () => ({ id: 'act_001' });
    (prisma.notification as any).create = async () => ({ id: 'notif_001' });

    (prisma.oAuthToken as any).update = async (args: any) => {
      dbTokenUpdated = true;
      return args.data;
    };

    (prisma.socialAccount as any).update = async (args: any) => {
      dbAccountStatus = args.data.status;
      return args.data;
    };

    // Mock Adapter Refresh & Publish
    ytAdapter.refreshToken = async (refreshToken: string) => {
      assert.strictEqual(refreshToken, 'valid_refresh_token', 'Must pass decrypted refresh token');
      return {
        accessToken: 'fresh_google_access_token_999',
        refreshToken: 'valid_refresh_token',
        expiresIn: 3600,
      };
    };

    ytAdapter.publishPost = async (payload: any) => {
      adapterPublishCalled = true;
      publishedAllowedLive = payload.allowRealPublishing === true;
      assert.strictEqual(payload.accessToken, 'fresh_google_access_token_999', 'Must use newly refreshed access token');
      return {
        success: true,
        status: 'PUBLISHED',
        externalPostId: 'yt_test_video_123',
        externalPostUrl: 'https://www.youtube.com/watch?v=yt_test_video_123',
        publishedAt: new Date(),
      };
    };

    const result1 = await PublishingEngine.publishContentPost(contentPostId);

    assert.strictEqual(dbTokenUpdated, true, 'Database token must be updated with refreshed access token');
    assert.strictEqual(dbAccountStatus, 'CONNECTED', 'SocialAccount status in DB must be restored to CONNECTED');
    assert.strictEqual(adapterPublishCalled, true, 'Real adapter.publishPost must be called (not intercepted by simulation)');
    assert.strictEqual(publishedAllowedLive, true, 'allowRealPublishing must be granted to authorized channel');
    assert.strictEqual(result1.overallStatus, 'PUBLISHED', 'Overall status must be PUBLISHED');

    console.log('✔ Test 1 Passed: EXPIRED account successfully refreshed, restored to CONNECTED, and published live!\n');

    // --- TEST 2: EXPIRED status -> Failed Refresh -> Account remains EXPIRED & publishing throws ---
    console.log('[TEST 2] Testing EXPIRED -> Failed refresh -> SocialAccount remains EXPIRED and publishing blocks...');

    let statusAfterFailedRefresh = 'CONNECTED';
    let failedRefreshCaught = false;

    ytAdapter.refreshToken = async () => {
      throw new Error('Google OAuth error: invalid_grant (token revoked)');
    };

    (prisma.socialAccount as any).update = async (args: any) => {
      statusAfterFailedRefresh = args.data.status;
      return args.data;
    };

    const result2 = await PublishingEngine.publishContentPost(contentPostId);

    assert.ok(
      result2.overallStatus === 'FAILED' || result2.overallStatus === 'RETRYING',
      `Publishing result must be FAILED or RETRYING. Got: ${result2.overallStatus}`
    );
    assert.strictEqual(statusAfterFailedRefresh, 'EXPIRED', 'SocialAccount status must remain EXPIRED when refresh fails');
    assert.ok(
      result2.platformResults[0].errorMessage?.includes('has expired and could not be refreshed'),
      `Platform error message must report session expiration. Got: ${result2.platformResults[0].errorMessage}`
    );

    console.log('✔ Test 2 Passed: Failed token refresh properly kept account as EXPIRED and safely blocked publishing!\n');

    // --- TEST 3: Strict YouTube Guard Invariants Preserved ---
    console.log('[TEST 3] Testing strict Channel ID mismatch safety check...');

    // If channel ID does not match YOUTUBE_LIVE_CHANNEL_ID:
    (prisma.contentPost as any).findUnique = async () => ({
      id: contentPostId,
      workspaceId,
      userId,
      title: 'YouTube Test',
      masterCaption: 'Testing YouTube upload channel guard',
      scheduledFor: null,
      publishedAt: null,
      mediaAsset: null,
      platformPosts: [
        {
          id: platformPostId,
          contentPostId,
          socialAccountId,
          platform: 'YOUTUBE',
          customCaption: null,
          hashtags: null,
          contentType: 'VIDEO',
          visibility: 'PRIVATE',
          metadata: JSON.stringify({ youtubeTitle: 'YouTube Test' }),
          status: 'QUEUED',
          externalPostId: null,
          externalPostUrl: null,
          errorMessage: null,
          socialAccount: {
            id: socialAccountId,
            workspaceId,
            platform: 'YOUTUBE',
            platformAccountId: 'UC_DIFFERENT_UNAUTHORIZED_CHANNEL', // Different channel!
            name: 'Unauthorized Channel',
            username: 'unauth_user',
            status: 'CONNECTED',
            isMock: false,
            token: {
              id: 'token_001',
              socialAccountId,
              accessToken: encryptToken('valid_access_token'),
              refreshToken: encryptToken('valid_refresh_token'),
              expiresAt: new Date(Date.now() + 1000 * 3600), // Valid for 1 hour
            },
          },
        },
      ],
    });

    ytAdapter.publishPost = async () => {
      throw new Error('publishPost should NOT be called for unauthorized channel ID!');
    };

    const result3 = await PublishingEngine.publishContentPost(contentPostId);
    assert.strictEqual(result3.overallStatus, 'SIMULATED', 'Unauthorized channel must be intercepted and simulated');
    assert.strictEqual(
      result3.platformResults[0].status,
      'SIMULATED',
      'Platform result must be SIMULATED'
    );

    console.log('✔ Test 3 Passed: Non-matching channel ID is safely intercepted and simulated!\n');

    console.log('================================================================');
    console.log(' ALL REGRESSION TESTS PASSED SUCCESSFULLY!                      ');
    console.log('================================================================\n');
  } finally {
    // Restore all mocked functions
    prisma.platformPost.findUnique = originalPlatformPostFindUnique;
    prisma.platformPost.updateMany = originalPlatformPostUpdateMany;
    prisma.platformPost.update = originalPlatformPostUpdate;
    prisma.contentPost.findUnique = originalContentPostFindUnique;
    prisma.contentPost.update = originalContentPostUpdate;
    prisma.socialAccount.update = originalSocialAccountUpdate;
    prisma.oAuthToken.update = originalOAuthTokenUpdate;
    prisma.publishingJob.findFirst = originalPublishingJobFindFirst;
    prisma.publishingJob.create = originalPublishingJobCreate;
    prisma.publishingJob.update = originalPublishingJobUpdate;
    prisma.workspace.findUnique = originalWorkspaceFindUnique;
    prisma.publishingAttempt.create = originalPublishingAttemptCreate;
    prisma.activityLog.create = originalActivityLogCreate;
    prisma.notification.create = originalNotificationCreate;

    ytAdapter.refreshToken = originalRefreshToken;
    ytAdapter.publishPost = originalPublishPost;
  }
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
