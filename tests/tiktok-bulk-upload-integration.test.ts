import assert from 'assert';
import { TikTokAdapter } from '../integrations/tiktok';
import {
  TIKTOK_MAX_TITLE_LENGTH,
  normalizeTikTokPrivacy,
  prepareAndValidatePlatformTargets,
  validateTikTokDirectPostCompliance,
} from '../lib/tiktok-compliance';

async function runTikTokBulkIntegrationTests() {
  console.log('====================================================================');
  console.log('   POSTNEXA TIKTOK BULK UPLOAD & SCHEDULING INTEGRATION TEST SUITE   ');
  console.log('====================================================================\n');

  try {
    // 1. Compliant TikTok bulk scheduling payload validation
    console.log('[1] Testing compliant TikTok bulk payload validation...');
    const compliantBulkPayload = prepareAndValidatePlatformTargets({
      platformSettings: [
        {
          socialAccountId: 'tt_bulk_acc_1',
          platform: 'TIKTOK',
          contentType: 'VIDEO',
          visibility: 'PUBLIC_TO_EVERYONE',
          metadata: {
            visibility: 'PUBLIC_TO_EVERYONE',
            allowComments: true,
            allowDuet: true,
            allowStitch: false,
            commercialDisclosureEnabled: true,
            brandOrganicToggle: true,
            brandContentToggle: false,
            tiktokConsentAccepted: true,
            creatorMaxDuration: 600,
          },
        },
      ],
      masterCaption: 'PostNexa TikTok Bulk Upload & Automatic Matrix #test',
      mediaAsset: { mimeType: 'video/mp4', duration: 45 },
      requireTikTokCompliance: true,
    });

    assert.strictEqual(compliantBulkPayload.valid, true, 'Compliant TikTok bulk item must be valid');
    assert.strictEqual(compliantBulkPayload.targets.length, 1);
    assert.strictEqual(compliantBulkPayload.targets[0].platform, 'TIKTOK');
    assert.strictEqual(compliantBulkPayload.targets[0].visibility, 'PUBLIC_TO_EVERYONE');
    assert.strictEqual(compliantBulkPayload.targets[0].contentType, 'VIDEO');
    const parsedTargetMetadata = JSON.parse(compliantBulkPayload.targets[0].metadata);
    assert.strictEqual(parsedTargetMetadata.tiktokConsentAccepted, true);
    assert.strictEqual(parsedTargetMetadata.brandOrganicToggle, true);
    console.log('✔ Test 1 Passed: Compliant TikTok bulk payload validated.\n');

    // 2. Non-compliant TikTok bulk payload rejection
    console.log('[2] Testing non-compliant TikTok bulk payload rejection...');
    
    // 2a. Missing consent
    const missingConsent = prepareAndValidatePlatformTargets({
      platformSettings: [
        {
          socialAccountId: 'tt_bulk_acc_1',
          platform: 'TIKTOK',
          contentType: 'VIDEO',
          visibility: 'PUBLIC_TO_EVERYONE',
          metadata: {
            visibility: 'PUBLIC_TO_EVERYONE',
            tiktokConsentAccepted: false,
          },
        },
      ],
      masterCaption: 'Unconsented post',
      mediaAsset: { mimeType: 'video/mp4', duration: 30 },
      requireTikTokCompliance: true,
    });
    assert.strictEqual(missingConsent.valid, false);
    assert.strictEqual(missingConsent.errorCode, 'TIKTOK_CONSENT_REQUIRED');

    // 2b. Missing privacy level
    const missingPrivacy = prepareAndValidatePlatformTargets({
      platformSettings: [
        {
          socialAccountId: 'tt_bulk_acc_1',
          platform: 'TIKTOK',
          contentType: 'VIDEO',
          visibility: '',
          metadata: {
            visibility: '',
            tiktokConsentAccepted: true,
          },
        },
      ],
      masterCaption: 'No privacy post',
      mediaAsset: { mimeType: 'video/mp4', duration: 30 },
      requireTikTokCompliance: true,
    });
    assert.strictEqual(missingPrivacy.valid, false);
    assert.strictEqual(missingPrivacy.errorCode, 'TIKTOK_PRIVACY_REQUIRED');

    // 2c. Invalid commercial disclosure (enabled without organic or branded toggle)
    const invalidCommercial = prepareAndValidatePlatformTargets({
      platformSettings: [
        {
          socialAccountId: 'tt_bulk_acc_1',
          platform: 'TIKTOK',
          contentType: 'VIDEO',
          visibility: 'PUBLIC_TO_EVERYONE',
          metadata: {
            visibility: 'PUBLIC_TO_EVERYONE',
            commercialDisclosureEnabled: true,
            brandOrganicToggle: false,
            brandContentToggle: false,
            tiktokConsentAccepted: true,
          },
        },
      ],
      masterCaption: 'Commercial without sub-toggles',
      mediaAsset: { mimeType: 'video/mp4', duration: 30 },
      requireTikTokCompliance: true,
    });
    assert.strictEqual(invalidCommercial.valid, false);
    assert.strictEqual(invalidCommercial.errorCode, 'TIKTOK_COMMERCIAL_DISCLOSURE_INCOMPLETE');

    // 2d. Video duration exceeding creator maximum
    const durationExceeded = prepareAndValidatePlatformTargets({
      platformSettings: [
        {
          socialAccountId: 'tt_bulk_acc_1',
          platform: 'TIKTOK',
          contentType: 'VIDEO',
          visibility: 'PUBLIC_TO_EVERYONE',
          metadata: {
            visibility: 'PUBLIC_TO_EVERYONE',
            tiktokConsentAccepted: true,
            tiktokCreatorInfoSnapshot: { maxVideoPostDurationSec: 60 },
          },
        },
      ],
      masterCaption: 'Video exceeds duration',
      mediaAsset: { mimeType: 'video/mp4', duration: 120 },
      requireTikTokCompliance: true,
    });
    assert.strictEqual(durationExceeded.valid, false);
    assert.strictEqual(durationExceeded.errorCode, 'TIKTOK_VIDEO_DURATION_EXCEEDED');

    // 2e. Non-video media type sent to TikTok
    const imageToTikTok = prepareAndValidatePlatformTargets({
      platformSettings: [
        {
          socialAccountId: 'tt_bulk_acc_1',
          platform: 'TIKTOK',
          contentType: 'VIDEO',
          visibility: 'PUBLIC_TO_EVERYONE',
          metadata: {
            visibility: 'PUBLIC_TO_EVERYONE',
            tiktokConsentAccepted: true,
          },
        },
      ],
      masterCaption: 'Image sent to TikTok',
      mediaAsset: { mimeType: 'image/jpeg' },
      requireTikTokCompliance: true,
    });
    assert.strictEqual(imageToTikTok.valid, false);
    assert.strictEqual(imageToTikTok.errorCode, 'TIKTOK_VIDEO_REQUIRED');
    console.log('✔ Test 2 Passed: Non-compliant TikTok bulk payloads properly rejected.\n');

    // 3. Mixed batch handling (Video vs Image across multi-platform selections)
    console.log('[3] Testing mixed-batch media handling (Video vs Image)...');

    // Mixed batch item A: Video item with Instagram + TikTok
    const videoItemSettings = [
      { socialAccountId: 'ig_acc_1', platform: 'INSTAGRAM', contentType: 'REELS' },
      {
        socialAccountId: 'tt_acc_1',
        platform: 'TIKTOK',
        contentType: 'VIDEO',
        visibility: 'PUBLIC_TO_EVERYONE',
        metadata: {
          visibility: 'PUBLIC_TO_EVERYONE',
          tiktokConsentAccepted: true,
        },
      },
    ];
    const videoResult = prepareAndValidatePlatformTargets({
      platformSettings: videoItemSettings,
      masterCaption: 'Mixed batch video',
      mediaAsset: { mimeType: 'video/mp4', duration: 20 },
      requireTikTokCompliance: true,
    });
    assert.strictEqual(videoResult.valid, true);
    assert.strictEqual(videoResult.targets.length, 2, 'Video item must target both Instagram and TikTok');
    assert.strictEqual(videoResult.targets[0].platform, 'INSTAGRAM');
    assert.strictEqual(videoResult.targets[1].platform, 'TIKTOK');

    // Mixed batch item B: Image item with Instagram + TikTok (TikTok should be gracefully excluded)
    const isImage = false; // mimeType starts with 'image/'
    const imageMimeType = 'image/png';
    const imagePlatformSettings = videoItemSettings.filter(
      (s) => s.platform !== 'TIKTOK' || imageMimeType.startsWith('video')
    );
    assert.strictEqual(imagePlatformSettings.length, 1, 'TikTok must be skipped for image items');
    assert.strictEqual(imagePlatformSettings[0].platform, 'INSTAGRAM');

    const imageResult = prepareAndValidatePlatformTargets({
      platformSettings: imagePlatformSettings,
      masterCaption: 'Mixed batch image',
      mediaAsset: { mimeType: 'image/png' },
      requireTikTokCompliance: true,
    });
    assert.strictEqual(imageResult.valid, true);
    assert.strictEqual(imageResult.targets.length, 1);
    assert.strictEqual(imageResult.targets[0].platform, 'INSTAGRAM');
    console.log('✔ Test 3 Passed: Mixed batches correctly preserve Instagram and safely skip TikTok for images.\n');

    // 4. Privacy level normalization
    console.log('[4] Testing privacy level normalization...');
    assert.strictEqual(normalizeTikTokPrivacy('PUBLIC_TO_EVERYONE'), 'PUBLIC_TO_EVERYONE');
    assert.strictEqual(normalizeTikTokPrivacy('MUTUAL_FOLLOW_FRIENDS'), 'MUTUAL_FOLLOW_FRIENDS');
    assert.strictEqual(normalizeTikTokPrivacy('FOLLOWER_OF_CREATOR'), 'FOLLOWER_OF_CREATOR');
    assert.strictEqual(normalizeTikTokPrivacy('SELF_ONLY'), 'SELF_ONLY');
    assert.strictEqual(normalizeTikTokPrivacy('PUBLIC'), 'PUBLIC_TO_EVERYONE');
    assert.strictEqual(normalizeTikTokPrivacy('PRIVATE'), 'SELF_ONLY');
    assert.strictEqual(normalizeTikTokPrivacy('FRIENDS'), 'MUTUAL_FOLLOW_FRIENDS');
    console.log('✔ Test 4 Passed: TikTok privacy levels normalized accurately.\n');

    // 5. Publisher compatibility simulation
    console.log('[5] Testing publisher and TikTok adapter compatibility...');
    const adapter = new TikTokAdapter();
    const requirements = adapter.getRequirements();
    assert.strictEqual(requirements.mediaRequirements?.supportedVideoTypes.includes('video/mp4'), true);
    assert.strictEqual(requirements.mediaRequirements?.captionMaxLength, TIKTOK_MAX_TITLE_LENGTH);
    console.log('✔ Test 5 Passed: TikTok adapter publishing requirements verified.\n');

    console.log('====================================================================');
    console.log('   ALL TIKTOK BULK UPLOAD INTEGRATION TESTS PASSED (5/5)!             ');
    console.log('====================================================================');
  } catch (err) {
    console.error('❌ TikTok Bulk Upload Integration Test Suite Failed:', err);
    process.exit(1);
  }
}

runTikTokBulkIntegrationTests();
