import assert from 'assert';
import { TikTokAdapter } from '../integrations/tiktok';
import {
  TIKTOK_MAX_TITLE_LENGTH,
  getTikTokCommercialBadgeLabel,
  getTikTokPrivacyLabel,
  normalizeTikTokPrivacy,
  prepareAndValidatePlatformTargets,
  validateTikTokDirectPostCompliance,
} from '../lib/tiktok-compliance';
import { isTikTokSandbox } from '../lib/tiktok-oauth';

async function runComplianceTests() {
  console.log('====================================================================');
  console.log('   POSTNEXA TIKTOK DIRECT POST AUDIT COMPLIANCE VERIFICATION SUITE   ');
  console.log('====================================================================\n');

  const adapter = new TikTokAdapter();
  const originalFetch = global.fetch;

  try {
    // 1. Point 1: Creator Info & Posting Availability (No fake PUBLIC fallback on error)
    console.log('[1] Testing Creator Info availability & failure non-fallback...');
    (global as any).fetch = async (url: string | URL | Request) => {
      const urlStr = url.toString();
      if (urlStr.includes('/v2/post/publish/creator_info/query/')) {
        return new Response(
          JSON.stringify({
            data: {},
            error: {
              code: 'spam_risk_too_many_posts',
              message: 'Creator reached daily posting limit',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${urlStr}`);
    };

    const rateLimitedInfo = await adapter.queryCreatorInfoDetailed('act.real_token');
    assert.strictEqual(rateLimitedInfo.canPost, false, 'Rate-limited creator must have canPost=false');
    assert.strictEqual(rateLimitedInfo.errorCode, 'spam_risk_too_many_posts');
    assert.deepStrictEqual(rateLimitedInfo.privacyLevelOptions, [], 'Must NOT fabricate PUBLIC_TO_EVERYONE fallback on API error');

    const blockedPublish = await adapter.publishPost({
      caption: 'Test',
      mediaUrl: 'https://pub-test.r2.dev/video.mp4',
      mediaType: 'VIDEO',
      visibility: 'PUBLIC_TO_EVERYONE',
      accessToken: 'act.real_token',
      platformAccountId: 'tt_1',
      isMock: false,
    });
    assert.strictEqual(blockedPublish.success, false);
    assert.strictEqual(blockedPublish.errorCode, 'spam_risk_too_many_posts');
    console.log('✔ Test 1 Passed.\n');

    // 2. Point 1: Video duration limit check
    console.log('[2] Testing Video Duration Limit enforcement...');
    const durationFail = validateTikTokDirectPostCompliance({
      contentType: 'VIDEO',
      visibility: 'PUBLIC_TO_EVERYONE',
      caption: 'Long video test',
      mediaMimeType: 'video/mp4',
      mediaDurationSeconds: 185,
      creatorInfo: {
        canPost: true,
        privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
        maxVideoPostDurationSec: 180,
      },
      metadata: { tiktokConsentAccepted: true },
    });
    assert.strictEqual(durationFail.valid, false);
    assert.strictEqual(durationFail.errorCode, 'TIKTOK_VIDEO_DURATION_EXCEEDED');
    console.log('✔ Test 2 Passed.\n');

    // 3. Point 2: No default privacy, interaction toggles default OFF, caption cap 2200
    console.log('[3] Testing Privacy required, default OFF interactions, & 2,200 title cap...');
    assert.strictEqual(adapter.getRequirements().mediaRequirements?.captionMaxLength, TIKTOK_MAX_TITLE_LENGTH);
    assert.strictEqual(normalizeTikTokPrivacy(''), '');
    assert.strictEqual(getTikTokPrivacyLabel('FOLLOWER_OF_CREATOR'), 'Followers');

    const missingPrivacy = validateTikTokDirectPostCompliance({
      contentType: 'VIDEO',
      visibility: '',
      caption: 'Test',
      mediaMimeType: 'video/mp4',
      metadata: { tiktokConsentAccepted: true },
    });
    assert.strictEqual(missingPrivacy.valid, false);
    assert.strictEqual(missingPrivacy.errorCode, 'TIKTOK_PRIVACY_REQUIRED');

    const tooLongTitle = validateTikTokDirectPostCompliance({
      contentType: 'VIDEO',
      visibility: 'PUBLIC_TO_EVERYONE',
      caption: 'a'.repeat(2201),
      mediaMimeType: 'video/mp4',
      metadata: { tiktokConsentAccepted: true },
    });
    assert.strictEqual(tooLongTitle.valid, false);
    assert.strictEqual(tooLongTitle.errorCode, 'TIKTOK_TITLE_TOO_LONG');

    let capturedInitBody: any = null;
    (global as any).fetch = async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.includes('/v2/post/publish/creator_info/query/')) {
        return new Response(
          JSON.stringify({
            error: { code: 'ok' },
            data: {
              creator_username: 'postnexa_official',
              creator_nickname: 'PostNexa Official',
              privacy_level_options: ['PUBLIC_TO_EVERYONE', 'FOLLOWER_OF_CREATOR', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'],
              comment_disabled: true, // Creator globally disabled comments
              duet_disabled: false,
              stitch_disabled: false,
              max_video_post_duration_sec: 600,
            },
          }),
          { status: 200 }
        );
      }
      if (urlStr.includes('/v2/post/publish/video/init/')) {
        capturedInitBody = JSON.parse(init?.body as string);
        return new Response(
          JSON.stringify({
            error: { code: 'ok' },
            data: {
              publish_id: 'v_pub_compliant_001',
              upload_url: 'https://upload.tiktok.com/compliant_upload',
            },
          }),
          { status: 200 }
        );
      }
      if (urlStr.includes('upload.tiktok.com')) {
        return new Response('', { status: 200 });
      }
      if (urlStr.includes('/v2/post/publish/status/fetch/')) {
        return new Response(
          JSON.stringify({
            error: { code: 'ok' },
            data: { status: 'PUBLISH_COMPLETE', public_post_id: '777888999' },
          }),
          { status: 200 }
        );
      }
      if (urlStr.includes('.mp4')) {
        return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${urlStr}`);
    };

    const optInCheck = await adapter.publishPost({
      caption: 'Default interaction check',
      hashtags: '#postnexa',
      mediaUrl: 'https://pub-test.r2.dev/video.mp4',
      mediaType: 'VIDEO',
      visibility: 'PUBLIC_TO_EVERYONE',
      accessToken: 'act.real_token',
      platformAccountId: 'tt_1',
      isMock: false,
      metadata: {
        // User opted into comments (must be overridden by creator comment_disabled=true), omitted duet/stitch (must default OFF)
        allowComments: true,
        tiktokConsentAccepted: true,
        enforceDirectPostCompliance: true,
      },
    });
    assert.strictEqual(optInCheck.success, true);
    assert.strictEqual(optInCheck.status, 'PUBLISHED');
    assert.strictEqual(
      optInCheck.externalPostUrl,
      'https://www.tiktok.com/@postnexa_official/video/777888999',
      'Published URL must use real creator handle instead of @creator'
    );
    assert.strictEqual(capturedInitBody.post_info.disable_comment, true, 'Creator-disabled comments must send disable_comment=true');
    assert.strictEqual(capturedInitBody.post_info.disable_duet, true, 'Omitted duet must default OFF (disable_duet=true)');
    assert.strictEqual(capturedInitBody.post_info.disable_stitch, true, 'Omitted stitch must default OFF (disable_stitch=true)');
    assert.strictEqual(capturedInitBody.post_info.brand_content_toggle, false);
    assert.strictEqual(capturedInitBody.post_info.brand_organic_toggle, false);
    console.log('✔ Test 3 Passed.\n');

    // 4. Point 3: Commercial Content Disclosure Rules & Private Lock
    console.log('[4] Testing Commercial Content Disclosure (Your brand, Branded content, SELF_ONLY lock)...');
    assert.strictEqual(getTikTokCommercialBadgeLabel(false, true, true), null);
    assert.strictEqual(getTikTokCommercialBadgeLabel(true, true, false), 'Promotional content');
    assert.strictEqual(getTikTokCommercialBadgeLabel(true, false, true), 'Paid partnership');
    assert.strictEqual(getTikTokCommercialBadgeLabel(true, true, true), 'Paid partnership');

    const incompleteDisclosure = validateTikTokDirectPostCompliance({
      contentType: 'VIDEO',
      visibility: 'PUBLIC_TO_EVERYONE',
      caption: 'Promo test',
      mediaMimeType: 'video/mp4',
      metadata: {
        commercialDisclosureEnabled: true,
        brandOrganicToggle: false,
        brandContentToggle: false,
        tiktokConsentAccepted: true,
      },
    });
    assert.strictEqual(incompleteDisclosure.valid, false);
    assert.strictEqual(incompleteDisclosure.errorCode, 'TIKTOK_COMMERCIAL_DISCLOSURE_INCOMPLETE');

    const brandedPrivateForbidden = await adapter.publishPost({
      caption: 'Branded test',
      mediaUrl: 'https://pub-test.r2.dev/video.mp4',
      mediaType: 'VIDEO',
      visibility: 'SELF_ONLY',
      accessToken: 'act.real_token',
      platformAccountId: 'tt_1',
      isMock: false,
      metadata: {
        commercialDisclosureEnabled: true,
        brandContentToggle: true,
        tiktokConsentAccepted: true,
        enforceDirectPostCompliance: true,
      },
    });
    assert.strictEqual(brandedPrivateForbidden.success, false);
    assert.strictEqual(brandedPrivateForbidden.errorCode, 'TIKTOK_BRANDED_CONTENT_PRIVATE_FORBIDDEN');

    capturedInitBody = null;
    const commercialPublish = await adapter.publishPost({
      caption: 'Sponsored reel',
      hashtags: '#ad',
      mediaUrl: 'https://pub-test.r2.dev/video.mp4',
      mediaType: 'VIDEO',
      visibility: 'PUBLIC_TO_EVERYONE',
      accessToken: 'act.real_token',
      platformAccountId: 'tt_1',
      isMock: false,
      metadata: {
        commercialDisclosureEnabled: true,
        brandOrganicToggle: true,
        brandContentToggle: true,
        allowDuet: true,
        tiktokConsentAccepted: true,
        enforceDirectPostCompliance: true,
      },
    });
    assert.strictEqual(commercialPublish.success, true);
    assert.strictEqual(capturedInitBody.post_info.brand_organic_toggle, true);
    assert.strictEqual(capturedInitBody.post_info.brand_content_toggle, true);
    assert.strictEqual(capturedInitBody.post_info.disable_duet, false, 'Explicitly checked duet must send disable_duet=false');
    console.log('✔ Test 4 Passed.\n');

    // 5. Point 4 & API / Bulk Upload Gate + Multi-Platform Compatibility
    console.log('[5] Testing Consent Gate, Bulk Upload rejection, & Multi-Platform preservation...');
    const unconsentedApiAttempt = prepareAndValidatePlatformTargets({
      platformSettings: [
        {
          socialAccountId: 'tt_acc_1',
          platform: 'TIKTOK',
          contentType: 'VIDEO',
          visibility: 'PUBLIC_TO_EVERYONE',
          metadata: {
            commercialDisclosureEnabled: false,
            tiktokConsentAccepted: false,
          },
        },
      ],
      masterCaption: 'Hello TikTok',
      mediaAsset: { mimeType: 'video/mp4', duration: 15 },
      requireTikTokCompliance: true,
    });
    assert.strictEqual(unconsentedApiAttempt.valid, false);
    assert.strictEqual(unconsentedApiAttempt.errorCode, 'TIKTOK_CONSENT_REQUIRED');

    const bulkWithoutCompliance = prepareAndValidatePlatformTargets({
      platformSettings: [
        {
          socialAccountId: 'tt_acc_1',
          platform: 'TIKTOK',
          contentType: 'VIDEO',
          visibility: 'PUBLIC',
        },
      ],
      masterCaption: 'Bulk item',
      requireTikTokCompliance: true,
    });
    assert.strictEqual(bulkWithoutCompliance.valid, false);

    // Verify Instagram/Facebook/YouTube remain 100% unaffected
    const multiPlatformPass = prepareAndValidatePlatformTargets({
      platformSettings: [
        {
          socialAccountId: 'ig_1',
          platform: 'INSTAGRAM',
          contentType: 'REELS',
        },
        {
          socialAccountId: 'fb_1',
          platform: 'FACEBOOK',
          contentType: 'POST',
        },
        {
          socialAccountId: 'tt_1',
          platform: 'TIKTOK',
          contentType: 'VIDEO',
          visibility: 'PUBLIC_TO_EVERYONE',
          metadata: {
            commercialDisclosureEnabled: true,
            brandOrganicToggle: true,
            brandContentToggle: false,
            tiktokConsentAccepted: true,
          },
        },
      ],
      masterCaption: 'Compliant multi-platform launch',
      mediaAsset: { mimeType: 'video/mp4', duration: 25 },
      requireTikTokCompliance: true,
    });
    assert.strictEqual(multiPlatformPass.valid, true);
    assert.strictEqual(multiPlatformPass.targets[0].visibility, 'PUBLIC');
    assert.strictEqual(multiPlatformPass.targets[1].visibility, 'PUBLIC');
    assert.strictEqual(multiPlatformPass.targets[2].visibility, 'PUBLIC_TO_EVERYONE');

    // Environment check
    const origKey = process.env.TIKTOK_CLIENT_KEY;
    const origEnv = process.env.TIKTOK_ENVIRONMENT;
    process.env.TIKTOK_CLIENT_KEY = 'sbaw3b0mwvyk1n00ce';
    process.env.TIKTOK_ENVIRONMENT = 'production';
    assert.strictEqual(isTikTokSandbox(), false, 'Explicit production env must override sb prefix');
    delete process.env.TIKTOK_ENVIRONMENT;
    assert.strictEqual(isTikTokSandbox(), true, 'Unset env preserves sandbox default for sb prefix');
    process.env.TIKTOK_CLIENT_KEY = origKey;
    if (origEnv !== undefined) process.env.TIKTOK_ENVIRONMENT = origEnv;

    console.log('✔ Test 5 Passed.\n');
    console.log('====================================================================');
    console.log('   ALL TIKTOK DIRECT POST COMPLIANCE TESTS PASSED (5/5 GROUPS)!       ');
    console.log('====================================================================');
  } finally {
    global.fetch = originalFetch;
  }
}

runComplianceTests().catch((err) => {
  console.error('❌ TikTok Compliance Test Suite Failed:', err);
  process.exit(1);
});
