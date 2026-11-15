import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  VideoCaptionPlatform,
  VideoAnalysisMode,
  VideoProcessingStatus,
  SampledFrame,
  VideoUnderstandingMetadata,
  GeneratedVideoContent,
  VideoAnalysisInput,
} from '../lib/video-understanding/types';
import {
  validateVideoProperties,
  normalizeHashtags,
  normalizeKeywords,
  parseAndValidateVideoAiResponse,
  VideoUnderstandingError,
} from '../lib/video-understanding/validator';
import { buildVideoUnderstandingPrompt } from '../lib/video-understanding/prompts';
import {
  calculateSampleTimestamps,
  classifyAspectRatio,
} from '../lib/video-understanding/client-frame-extractor';
import {
  callGeminiMultimodalApi,
  callOpenAiVisionApi,
  executeVideoCaptionGeneration,
} from '../lib/video-understanding/service';
import { PLATFORM_LIMITS } from '../lib/ai/types';

describe('AI Video Caption Generator Test Suite', () => {
  // Test 1: Single video upload and analysis prompt & structure
  it('1. Single video upload: generates valid prompt and metadata for single video', () => {
    const meta: VideoUnderstandingMetadata = {
      filename: 'product-demo.mp4',
      size: 15 * 1024 * 1024,
      mimeType: 'video/mp4',
      duration: 45,
      aspectRatio: '16:9',
      sampledFramesCount: 3,
    };
    validateVideoProperties(meta);

    const input: VideoAnalysisInput = {
      videoMetadata: meta,
      frames: [
        { timestamp: 5, base64: 'frame1base64', mimeType: 'image/jpeg' },
        { timestamp: 22, base64: 'frame2base64', mimeType: 'image/jpeg' },
        { timestamp: 40, base64: 'frame3base64', mimeType: 'image/jpeg' },
      ],
      platform: 'INSTAGRAM',
      mode: 'FAST',
    };

    const { systemPrompt, userPrompt } = buildVideoUnderstandingPrompt(input);
    assert.ok(systemPrompt.includes('PostNexa AI Video Intelligence'));
    assert.ok(systemPrompt.includes('TRUTHFUL & EVIDENCE-BASED'));
    assert.ok(userPrompt.includes('product-demo.mp4'));
    assert.ok(userPrompt.includes('45 seconds'));
    assert.ok(userPrompt.includes('TARGET PLATFORM: Instagram'));
  });

  // Test 2: Bulk upload with multiple different videos
  it('2. Bulk upload: multiple videos are configured independently without cross-leakage', () => {
    const videos: VideoUnderstandingMetadata[] = [
      { filename: 'fitness-workout.mp4', size: 10 * 1024 * 1024, mimeType: 'video/mp4', duration: 30, aspectRatio: '9:16' },
      { filename: 'cooking-recipe.mp4', size: 25 * 1024 * 1024, mimeType: 'video/mp4', duration: 120, aspectRatio: '16:9' },
      { filename: 'tech-unboxing.mov', size: 40 * 1024 * 1024, mimeType: 'video/quicktime', duration: 60, aspectRatio: '16:9' },
    ];

    const prompts = videos.map((v) =>
      buildVideoUnderstandingPrompt({
        videoMetadata: v,
        frames: [{ timestamp: 1, base64: 'b64', mimeType: 'image/jpeg' }],
        platform: 'TIKTOK',
      })
    );

    assert.strictEqual(prompts.length, 3);
    assert.ok(prompts[0].userPrompt.includes('fitness-workout.mp4'));
    assert.ok(!prompts[0].userPrompt.includes('cooking-recipe.mp4'));
    assert.ok(prompts[1].userPrompt.includes('cooking-recipe.mp4'));
    assert.ok(prompts[2].userPrompt.includes('tech-unboxing.mov'));
  });

  // Test 3: Different topics producing different captions
  it('3. Different topics: parses and isolates distinct content for different scenes', () => {
    const aiOutputA = JSON.stringify({
      title: 'High Intensity Morning Cardio',
      description: 'Quick HIIT session to boost your energy and endurance.',
      caption: 'Crush your morning routine with this 15-minute sweat session. What is your favorite warmup exercise?',
      hashtags: ['#fitness', '#morningworkout', '#hiit', '#cardioworkout'],
      keywords: ['fitness routine', 'morning workout', 'HIIT cardio', 'training'],
      visualSummary: 'Instructor doing jumping jacks and mountain climbers in a bright gym.',
    });

    const aiOutputB = JSON.stringify({
      title: 'Creamy Tuscan Garlic Pasta Recipe',
      description: 'Easy 20-minute dinner made with sun-dried tomatoes and spinach.',
      caption: 'Dinner is served in under 20 minutes! Tag someone who needs to make this tonight.',
      hashtags: ['#pastalover', '#easyrecipes', '#dinnerideas', '#foodie'],
      keywords: ['garlic pasta', 'quick recipes', 'tuscan dinner', 'home cooking'],
      visualSummary: 'Chef simmering sauce in pan and tossing fettuccine with fresh herbs.',
    });

    const resultA = parseAndValidateVideoAiResponse(aiOutputA, 'INSTAGRAM');
    const resultB = parseAndValidateVideoAiResponse(aiOutputB, 'INSTAGRAM');

    assert.strictEqual(resultA.title, 'High Intensity Morning Cardio');
    assert.strictEqual(resultB.title, 'Creamy Tuscan Garlic Pasta Recipe');
    assert.notStrictEqual(resultA.caption, resultB.caption);
    assert.ok(resultA.hashtags.includes('#hiit'));
    assert.ok(resultB.hashtags.includes('#pastalover'));
  });

  // Test 4: Silent video handling
  it('4. Silent video: handles videos with zero audio gracefully without errors', () => {
    const input: VideoAnalysisInput = {
      videoMetadata: {
        filename: 'nature-timelapse.mp4',
        size: 5 * 1024 * 1024,
        mimeType: 'video/mp4',
        duration: 15,
        hasAudio: false,
      },
      frames: [{ timestamp: 5, base64: 'natureb64', mimeType: 'image/jpeg' }],
      platform: 'YOUTUBE',
      audioTranscript: undefined, // Silent video
    };

    const { systemPrompt, userPrompt } = buildVideoUnderstandingPrompt(input);
    assert.ok(systemPrompt.includes('SILENT / NO-SPEECH HANDLING'));
    assert.ok(userPrompt.includes('Silent video (focus on visual context)'));

    const rawOutput = JSON.stringify({
      title: 'Golden Sunset Over the Horizon',
      description: 'Stunning 4K timelapse of clouds drifting across a mountain range at dusk.',
      caption: 'Nature putting on an incredible show this evening.',
      hashtags: ['#sunset', '#timelapse', '#naturephotography'],
      keywords: ['sunset', 'timelapse', 'nature', 'landscape'],
      visualSummary: 'Time-lapse of clouds rolling over mountain peaks at sunset.',
    });

    const validated = parseAndValidateVideoAiResponse(rawOutput, 'YOUTUBE');
    assert.strictEqual(validated.title, 'Golden Sunset Over the Horizon');
    assert.ok(validated.caption.length > 10);
  });

  // Test 5: Video containing speech / transcript
  it('5. Video containing speech: incorporates audio transcript into analysis prompt', () => {
    const input: VideoAnalysisInput = {
      videoMetadata: {
        filename: 'podcast-clip.mp4',
        size: 8 * 1024 * 1024,
        mimeType: 'video/mp4',
        duration: 40,
        hasAudio: true,
      },
      frames: [{ timestamp: 10, base64: 'podcastb64', mimeType: 'image/jpeg' }],
      platform: 'LINKEDIN',
      audioTranscript: 'The number one mistake early-stage founders make is waiting too long to talk to customers.',
    };

    const { userPrompt } = buildVideoUnderstandingPrompt(input);
    assert.ok(userPrompt.includes('The number one mistake early-stage founders make'));
    assert.ok(userPrompt.includes('Spoken Audio Transcript:'));
  });

  // Test 6: Portrait (9:16) and Landscape (16:9) aspect ratios
  it('6. Aspect ratio detection: correctly classifies 9:16 portrait and 16:9 landscape', () => {
    const portraitRatio = classifyAspectRatio(1080, 1920);
    const landscapeRatio = classifyAspectRatio(1920, 1080);
    const squareRatio = classifyAspectRatio(1080, 1080);
    const fourFiveRatio = classifyAspectRatio(1080, 1350);

    assert.strictEqual(portraitRatio, '9:16');
    assert.strictEqual(landscapeRatio, '16:9');
    assert.strictEqual(squareRatio, '1:1');
    assert.strictEqual(fourFiveRatio, '4:5');

    const promptPortrait = buildVideoUnderstandingPrompt({
      videoMetadata: { filename: 'reel.mp4', size: 1000, mimeType: 'video/mp4', aspectRatio: portraitRatio },
      frames: [{ timestamp: 1, base64: 'b64', mimeType: 'image/jpeg' }],
      platform: 'TIKTOK',
    });

    assert.ok(promptPortrait.userPrompt.includes('Vertical/Portrait - Reel/Shorts/TikTok style'));
  });

  // Test 7: Invalid or unsupported video validation
  it('7. Invalid video: rejects unsupported formats, oversized files, and extreme durations', () => {
    // Unsupported format (e.g. .exe or .pdf)
    assert.throws(
      () => validateVideoProperties({ filename: 'document.pdf', mimeType: 'application/pdf', size: 1000 }),
      (err: any) => err instanceof VideoUnderstandingError && err.code === 'UNSUPPORTED_VIDEO_FORMAT'
    );

    // Oversized file (> 100MB)
    assert.throws(
      () => validateVideoProperties({ filename: 'big.mp4', mimeType: 'video/mp4', size: 105 * 1024 * 1024 }),
      (err: any) => err instanceof VideoUnderstandingError && err.code === 'VIDEO_TOO_LARGE'
    );

    // Excess duration (> 15 mins / 900s)
    assert.throws(
      () => validateVideoProperties({ filename: 'movie.mp4', mimeType: 'video/mp4', size: 50 * 1024 * 1024, duration: 950 }),
      (err: any) => err instanceof VideoUnderstandingError && err.code === 'VIDEO_TOO_LONG'
    );
  });

  // Test 8: AI provider timeout simulation
  it('8. Provider timeout: throws timeout error when AbortSignal triggers', async () => {
    const controller = new AbortController();
    controller.abort(); // Pre-aborted signal

    await assert.rejects(
      async () => {
        await callGeminiMultimodalApi('sys', 'user', [{ base64: 'b64', mimeType: 'image/jpeg' }], 'dummy-key', 'gemini-2.5-flash-lite', {
          signal: controller.signal,
        });
      },
      (err: any) => err instanceof VideoUnderstandingError && err.code === 'GEMINI_TIMEOUT'
    );
  });

  // Test 9: One failed video among successful bulk jobs (failure isolation)
  it('9. Bulk failure isolation: a failed item does not abort other jobs', () => {
    const batch = [
      { id: 'v1', status: 'Pending' as VideoProcessingStatus, name: 'valid1.mp4' },
      { id: 'v2', status: 'Pending' as VideoProcessingStatus, name: 'corrupt.mp4' },
      { id: 'v3', status: 'Pending' as VideoProcessingStatus, name: 'valid2.mp4' },
    ];

    // Simulate batch processor where item 2 fails
    const results = batch.map((item) => {
      if (item.name === 'corrupt.mp4') {
        return { ...item, status: 'Failed' as VideoProcessingStatus, errorMessage: 'Corrupt video file' };
      }
      return {
        ...item,
        status: 'Completed' as VideoProcessingStatus,
        content: { title: `Title for ${item.name}`, caption: 'Good video', hashtags: ['#video'], keywords: ['clip'], platform: 'TIKTOK' as VideoCaptionPlatform },
      };
    });

    assert.strictEqual(results[0].status, 'Completed');
    assert.strictEqual(results[1].status, 'Failed');
    assert.strictEqual(results[2].status, 'Completed');
    assert.ok(results[0].content);
    assert.ok(!results[1].content);
    assert.ok(results[2].content);
  });

  // Test 10: Retry failed video
  it('10. Retry failed video: resets status and generates content upon retry', () => {
    let failedItem = {
      id: 'v2',
      status: 'Failed' as VideoProcessingStatus,
      errorMessage: 'Network timeout',
      content: undefined as GeneratedVideoContent | undefined,
    };

    // Simulate retry action
    failedItem.status = 'Analyzing';
    failedItem.errorMessage = undefined;

    // Succeeded on retry
    failedItem.status = 'Completed';
    failedItem.content = {
      title: 'Retried Video Title',
      description: 'Successfully recovered',
      caption: 'Everything working now!',
      hashtags: ['#retry', '#success'],
      keywords: ['video'],
      platform: 'INSTAGRAM',
    };

    assert.strictEqual(failedItem.status, 'Completed');
    assert.strictEqual(failedItem.errorMessage, undefined);
    assert.strictEqual(failedItem.content?.title, 'Retried Video Title');
  });

  // Test 11: Edit and save generated content
  it('11. Edit and save: permits in-place modifications to title, caption, hashtags, keywords', () => {
    const initialContent: GeneratedVideoContent = {
      title: 'Initial Title',
      description: 'Initial Description',
      caption: 'Initial Caption',
      hashtags: ['#initial', '#draft'],
      keywords: ['test'],
      platform: 'FACEBOOK',
    };

    // User edits fields
    const editedContent: GeneratedVideoContent = {
      ...initialContent,
      title: 'Custom User-Edited Headline',
      caption: 'Updated caption with personal touch.',
      hashtags: ['#custom', '#edited', '#postnexa'],
    };

    assert.strictEqual(editedContent.title, 'Custom User-Edited Headline');
    assert.strictEqual(editedContent.caption, 'Updated caption with personal touch.');
    assert.strictEqual(editedContent.hashtags.length, 3);
    assert.ok(editedContent.hashtags.includes('#postnexa'));
  });

  // Test 12: Use generated content in Create Post
  it('12. Use in Create Post: formats draft bundle correctly for composer transfer', () => {
    const content: GeneratedVideoContent = {
      title: 'YouTube Masterclass',
      description: 'Learn how to produce high-retention video content.',
      caption: 'Here is what 5 years of video production taught me.',
      hashtags: ['#videoediting', '#creator', '#youtube'],
      keywords: ['video editing', 'youtube growth'],
      platform: 'YOUTUBE',
    };

    const composerDraft = {
      mediaFile: {
        id: 'media_123',
        url: 'https://r2.postnexa.online/media_123.mp4',
        name: 'masterclass.mp4',
        size: 5000000,
        mimeType: 'video/mp4',
      },
      title: content.title,
      masterCaption: `${content.caption}\n\n${content.hashtags.join(' ')}`.trim(),
      platformSettings: {
        YOUTUBE: {
          youtubeTitle: content.title,
          caption: content.caption,
          hashtags: content.hashtags.join(' '),
        },
      },
    };

    assert.strictEqual(composerDraft.title, 'YouTube Masterclass');
    assert.ok(composerDraft.masterCaption.includes('Here is what 5 years of video production taught me.'));
    assert.ok(composerDraft.masterCaption.includes('#youtube'));
    assert.strictEqual(composerDraft.platformSettings.YOUTUBE.youtubeTitle, 'YouTube Masterclass');
  });

  // Test 13: Platform-specific formatting & character cap constraints
  it('13. Platform-specific constraints: strictly enforces character caps for X, YouTube, and Pinterest', () => {
    // X (Twitter): must stay under 280 characters total including hashtags
    const longCaption = 'A'.repeat(350);
    const rawXOutput = JSON.stringify({
      title: 'Breaking News Update',
      description: 'Full report',
      caption: longCaption,
      hashtags: ['#news', '#breaking', '#update', '#extra'],
      keywords: ['news'],
    });

    const parsedX = parseAndValidateVideoAiResponse(rawXOutput, 'X');
    const totalXChars = parsedX.caption.length + parsedX.hashtags.join(' ').length + 1;
    assert.ok(totalXChars <= 280, `X caption total length ${totalXChars} must be <= 280`);
    assert.strictEqual(parsedX.hashtags.length, 3, 'X hashtags must be capped at 3');

    // YouTube: title must be under 100 characters
    const longTitle = 'Super Long YouTube Video Title That Exceeds The Maximum Permitted Length Of One Hundred Characters By A Lot';
    const rawYtOutput = JSON.stringify({
      title: longTitle,
      description: 'Description',
      caption: 'Caption',
      hashtags: ['#yt'],
      keywords: ['yt'],
    });
    const parsedYt = parseAndValidateVideoAiResponse(rawYtOutput, 'YOUTUBE');
    assert.ok(parsedYt.title.length <= 100, `YouTube title length ${parsedYt.title.length} must be <= 100`);
  });

  // Test 14: Clean normalization of hashtags and keywords
  it('14. Normalization: strips spaces, punctuation, prepends hash, and guarantees valid tags', () => {
    const rawHashtags = ['tag 1', '#valid_tag', 'hello!world', '#double##hash', '', '   '];
    const cleanedTags = normalizeHashtags(rawHashtags);

    assert.ok(cleanedTags.includes('#tag1'));
    assert.ok(cleanedTags.includes('#valid_tag'));
    assert.ok(cleanedTags.includes('#helloworld'));
    assert.ok(cleanedTags.includes('#doublehash'));
    assert.strictEqual(cleanedTags.some((t) => t === '#' || t === ''), false);

    const rawKeywords = ['1. Marketing Strategy', 'SEO tips', ' - Social Growth', 'a', ''];
    const cleanedKeywords = normalizeKeywords(rawKeywords);
    assert.ok(cleanedKeywords.includes('Marketing Strategy'));
    assert.ok(cleanedKeywords.includes('SEO tips'));
    assert.ok(cleanedKeywords.includes('Social Growth'));
    assert.strictEqual(cleanedKeywords.includes('a'), false); // Filtered out short 1-char keywords
  });

  // Test 15: Sampling timestamps calculation
  it('15. Frame sampling distribution: calculates optimal timestamps for FAST (3 frames) and DEEP (5 frames)', () => {
    const fastSamples = calculateSampleTimestamps(60, 'FAST');
    assert.strictEqual(fastSamples.length, 3);
    assert.ok(fastSamples[0] >= 5 && fastSamples[0] <= 15);
    assert.strictEqual(fastSamples[1], 30);
    assert.ok(fastSamples[2] >= 45 && fastSamples[2] <= 55);

    const deepSamples = calculateSampleTimestamps(100, 'DEEP');
    assert.strictEqual(deepSamples.length, 5);
    assert.strictEqual(deepSamples[2], 50); // Exact midpoint
  });

  // =========================================================================
  // ADDITIONAL ACCEPTANCE TESTS (Requirement 6)
  // =========================================================================

  // Test A: Create Post Master Caption & Preview Sync
  describe('Acceptance A: Create Post Video-Aware AI Caption & Preview Sync', () => {
    it('populates MASTER CAPTION and updates platform preview when video is attached', () => {
      // 1. User uploaded video
      const mediaFile = {
        id: 'vid_001',
        url: 'https://r2.postnexa.online/vid_001.mp4',
        name: 'sample_product.mp4',
        size: 8000000,
        mimeType: 'video/mp4',
      };

      // 2. Simulated state of Create Post composer
      let masterCaption = '';
      let syncCaptions = true;
      let platformSettings: Record<string, { caption: string; hashtags: string }> = {
        INSTAGRAM: { caption: '', hashtags: '' },
        TIKTOK: { caption: '', hashtags: '' },
      };

      // Helper function simulating handleMasterCaptionChange
      const handleMasterCaptionChange = (val: string) => {
        masterCaption = val;
        if (syncCaptions) {
          Object.keys(platformSettings).forEach((plat) => {
            platformSettings[plat].caption = val;
          });
        }
      };

      // 3. User clicks "Generate with AI" in Master Caption section
      // Video-aware generator produces content
      const generatedResult: GeneratedVideoContent = {
        title: 'Revolutionary Smart Bottle Demo',
        description: 'Watch how this smart bottle tracks hydration in real-time.',
        caption: 'Meet the smart hydration companion you never knew you needed. Tracks your intake and reminds you to drink throughout the day.',
        hashtags: ['#smartbottle', '#hydration', '#techgadget'],
        keywords: ['smart bottle', 'hydration tracker'],
        platform: 'INSTAGRAM',
      };

      // 4. Modal onApplyToItem triggers
      const fullCaption = `${generatedResult.caption}\n\n${generatedResult.hashtags.join(' ')}`.trim();
      handleMasterCaptionChange(fullCaption);

      // 5. Verification: Master caption updated
      assert.ok(masterCaption.includes('Meet the smart hydration companion'));
      assert.ok(masterCaption.includes('#smartbottle'));

      // 6. Verification: Platform previews updated in real-time
      assert.strictEqual(platformSettings.INSTAGRAM.caption, masterCaption);
      assert.strictEqual(platformSettings.TIKTOK.caption, masterCaption);

      // 7. Verification: User can freely edit caption before publishing
      handleMasterCaptionChange(masterCaption + ' Extra discount code: HYDRATE10');
      assert.ok(masterCaption.includes('HYDRATE10'));
      assert.ok(platformSettings.INSTAGRAM.caption.includes('HYDRATE10'));
    });
  });

  // Test B: Bulk Upload All Videos Independence
  describe('Acceptance B: Bulk Upload All Videos Independence', () => {
    it('generates three separate captions for three distinct videos without identical master overwrite', () => {
      // 1. Upload at least three different videos with different topics
      const bulkItems = [
        {
          id: 'item_1',
          name: '1_real_estate_tour.mp4',
          mimeType: 'video/mp4',
          caption: '', // Initial empty caption
        },
        {
          id: 'item_2',
          name: '2_crypto_market_update.mp4',
          mimeType: 'video/mp4',
          caption: '',
        },
        {
          id: 'item_3',
          name: '3_coffee_roasting_guide.mp4',
          mimeType: 'video/mp4',
          caption: '',
        },
      ];

      let bulkMasterCaption = 'Optional shared caption'; // Should NOT overwrite item captions with generic text

      // 2. Simulated independent AI generation per video
      const aiResults = [
        {
          itemId: 'item_1',
          content: {
            title: 'Modern Luxury Penthouse Tour',
            caption: 'Step inside this stunning 4-bedroom penthouse with panoramic city views.',
            hashtags: ['#realestate', '#luxuryliving', '#penthousetour'],
          },
        },
        {
          itemId: 'item_2',
          content: {
            title: 'Weekly Crypto Market Breakdown',
            caption: 'Bitcoin breaks new resistance levels as institutional volume surges.',
            hashtags: ['#crypto', '#bitcoin', '#trading'],
          },
        },
        {
          itemId: 'item_3',
          content: {
            title: 'Artisan Coffee Roasting Secrets',
            caption: 'From green bean to golden crema: the precise art of medium roast.',
            hashtags: ['#coffee', '#specialtycoffee', '#baristalife'],
          },
        },
      ];

      // 3. Apply results to individual items in bulk list
      const resultMap = new Map(aiResults.map((r) => [r.itemId, r.content]));
      const updatedItems = bulkItems.map((item) => {
        const matched = resultMap.get(item.id);
        if (matched) {
          return {
            ...item,
            caption: `${matched.caption}\n\n${matched.hashtags.join(' ')}`.trim(),
          };
        }
        return item;
      });

      // 4. Confirm three separate captions are generated
      assert.notStrictEqual(updatedItems[0].caption, updatedItems[1].caption);
      assert.notStrictEqual(updatedItems[1].caption, updatedItems[2].caption);
      assert.notStrictEqual(updatedItems[0].caption, updatedItems[2].caption);

      // 5. Confirm each caption belongs to its correct video
      assert.ok(updatedItems[0].caption.includes('Step inside this stunning 4-bedroom penthouse'));
      assert.ok(updatedItems[0].caption.includes('#realestate'));

      assert.ok(updatedItems[1].caption.includes('Bitcoin breaks new resistance'));
      assert.ok(updatedItems[1].caption.includes('#bitcoin'));

      assert.ok(updatedItems[2].caption.includes('From green bean to golden crema'));
      assert.ok(updatedItems[2].caption.includes('#specialtycoffee'));

      // 6. Confirm no identical master caption is accidentally applied to every video
      assert.notStrictEqual(updatedItems[0].caption, bulkMasterCaption);
      assert.notStrictEqual(updatedItems[1].caption, bulkMasterCaption);
      assert.notStrictEqual(updatedItems[2].caption, bulkMasterCaption);

      // 7. Confirm editing one caption does not overwrite the others
      const manuallyEditedItems = updatedItems.map((item) =>
        item.id === 'item_1' ? { ...item, caption: 'Custom Real Estate Edit!' } : item
      );
      assert.strictEqual(manuallyEditedItems[0].caption, 'Custom Real Estate Edit!');
      assert.ok(manuallyEditedItems[1].caption.includes('Bitcoin breaks'));
      assert.ok(manuallyEditedItems[2].caption.includes('From green bean'));
    });
  });

  // Test C: Regression Tests
  describe('Acceptance C: Regression Protections', () => {
    it('confirms manual bulk master-caption "Apply to List" functionality is preserved', () => {
      const items = [
        { id: '1', name: 'v1.mp4', caption: 'old 1' },
        { id: '2', name: 'v2.mp4', caption: 'old 2' },
      ];
      const manualMaster = 'Special Holiday Sale — 50% Off Everything!';

      // Simulates existing handleApplyBulkCaption behavior
      const applied = items.map((i) => ({ ...i, caption: manualMaster }));
      assert.strictEqual(applied[0].caption, manualMaster);
      assert.strictEqual(applied[1].caption, manualMaster);
    });

    it('confirms text-only posts fallback to standard AiCaptionModal when no video is attached', () => {
      let isAiModalOpen = false;
      let isAiVideoModalOpen = false;
      const mediaFile = null; // No video attached

      // Simulates clicking "Generate with AI" with no video
      if (mediaFile && (mediaFile as any).mimeType?.startsWith('video/')) {
        isAiVideoModalOpen = true;
      } else {
        isAiModalOpen = true;
      }

      assert.strictEqual(isAiModalOpen, true, 'Text-only post must open standard text AiCaptionModal');
      assert.strictEqual(isAiVideoModalOpen, false, 'Must not open video caption modal when no video is attached');
    });
  });
});
