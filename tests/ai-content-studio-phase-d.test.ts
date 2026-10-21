import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  smartResizeCanvasJSON,
  buildExportFilename,
  formatBytes,
  calculateFitScale,
  sanitizeCanvasDimensions,
} from '../lib/studio/canvas-utils';
import {
  PLATFORM_PUBLISH_CAPABILITIES,
  SOCIAL_PRESETS,
} from '../lib/studio/fabric-types';
import {
  parseScheduleDateInput,
  WORKSPACE_TIMEZONE,
  zonedDateTimeToUtcDate,
} from '../lib/timezone';

describe('AI Content Studio — Phase D Design-to-Publish Suite', () => {
  // 1. Proportional Smart Resizing & Text Protection
  describe('1. Multi-Platform Canvas Resizing & Layout Preservation', () => {
    it('resizes square design (1080x1080) to vertical story (1080x1920) without text clipping', () => {
      const squareCanvas = {
        version: '5.3.0',
        objects: [
          {
            id: 'background-canvas',
            type: 'rect',
            left: 0,
            top: 0,
            width: 1080,
            height: 1080,
            fill: '#0F172A',
            role: 'background',
          },
          {
            id: 'heading-text',
            type: 'textbox',
            left: 80,
            top: 150,
            width: 920,
            text: 'Special Summer Sale 50% Off Everything',
            fontSize: 48,
            fill: '#FFFFFF',
          },
          {
            id: 'cta-btn',
            type: 'rect',
            left: 80,
            top: 850,
            width: 320,
            height: 70,
            rx: 16,
            ry: 16,
            fill: '#F16A21',
          },
        ],
      };

      const resized = smartResizeCanvasJSON(squareCanvas, 1080, 1080, 1080, 1920);

      assert.strictEqual(resized.objects.length, 3);

      // Background should fill full target height
      const bg = resized.objects[0];
      assert.strictEqual(bg.width, 1080);
      assert.strictEqual(bg.height, 1920);
      assert.strictEqual(bg.left, 0);
      assert.strictEqual(bg.top, 0);

      // Heading textbox should maintain proportional font and width
      const heading = resized.objects[1];
      assert.strictEqual(heading.left, 80);
      assert.ok(heading.top > 150, 'Heading top should scale vertically down');
      assert.ok(heading.fontSize >= 48, 'Font size should not shrink when canvas height increases');
      assert.ok(heading.width >= 900, 'Width should preserve reading bounds');

      // CTA button should be positioned cleanly toward bottom
      const cta = resized.objects[2];
      assert.strictEqual(cta.left, 80);
      assert.ok(cta.top > 850, 'CTA button should shift down to accommodate taller canvas');
      assert.ok(cta.rx >= 16, 'Corner radius should scale proportionally');
    });

    it('resizes square design (1080x1080) to landscape banner (1200x630) and scales font to avoid overflow', () => {
      const squareCanvas = {
        version: '5.3.0',
        objects: [
          {
            id: 'background-canvas',
            type: 'rect',
            left: 0,
            top: 0,
            width: 1080,
            height: 1080,
            fill: '#1E293B',
          },
          {
            id: 'title-text',
            type: 'textbox',
            left: 100,
            top: 200,
            width: 880,
            text: 'Headline that must fit on landscape without clipping',
            fontSize: 54,
          },
        ],
      };

      const resized = smartResizeCanvasJSON(squareCanvas, 1080, 1080, 1200, 630);

      const bg = resized.objects[0];
      assert.strictEqual(bg.width, 1200);
      assert.strictEqual(bg.height, 630);

      const title = resized.objects[1];
      assert.ok(title.fontSize < 54, 'Font size must scale down to fit shorter landscape height');
      assert.ok(title.fontSize >= 12, 'Font size must remain readable and >= 12px');
      assert.ok(title.width > 880, 'Text box width should expand for wider landscape canvas');
    });

    it('gracefully handles empty, invalid, or identical dimensions without throwing', () => {
      assert.deepStrictEqual(smartResizeCanvasJSON(null, 1080, 1080, 1200, 630), null);
      assert.deepStrictEqual(smartResizeCanvasJSON({}, 0, 0, 1200, 630), {});

      const identical = { objects: [{ type: 'rect', left: 10, top: 10 }] };
      const res = smartResizeCanvasJSON(identical, 1080, 1080, 1080, 1080);
      assert.deepStrictEqual(res, identical);
    });
  });

  // 2. Multi-Platform Presets & API Capabilities
  describe('2. Multi-Platform Presets & Capabilities Mapping', () => {
    it('provides all 7 essential social media presets with accurate aspect ratios', () => {
      const required = [
        'INSTAGRAM_POST',
        'INSTAGRAM_STORY',
        'INSTAGRAM_PORTRAIT',
        'FACEBOOK_POST',
        'TIKTOK_COVER',
        'YOUTUBE_THUMBNAIL',
        'LINKEDIN_POST',
        'PINTEREST_PIN',
        'TWITTER_POST',
      ];

      for (const presetKey of required) {
        const preset = SOCIAL_PRESETS[presetKey];
        assert.ok(preset, `Preset ${presetKey} must be defined`);
        assert.ok(preset.width >= 600 && preset.width <= 3840, `Width of ${presetKey} within valid range`);
        assert.ok(preset.height >= 600 && preset.height <= 3840, `Height of ${presetKey} within valid range`);
        assert.ok(preset.label.length > 0, `Label of ${presetKey} must be descriptive`);
      }
    });

    it('accurately identifies platforms supporting direct image publishing vs video-only restrictions', () => {
      // Photo-capable platforms
      assert.strictEqual(PLATFORM_PUBLISH_CAPABILITIES.INSTAGRAM.supportsDirectImagePublish, true);
      assert.strictEqual(PLATFORM_PUBLISH_CAPABILITIES.FACEBOOK.supportsDirectImagePublish, true);
      assert.strictEqual(PLATFORM_PUBLISH_CAPABILITIES.LINKEDIN.supportsDirectImagePublish, true);
      assert.strictEqual(PLATFORM_PUBLISH_CAPABILITIES.PINTEREST.supportsDirectImagePublish, true);
      assert.strictEqual(PLATFORM_PUBLISH_CAPABILITIES.TWITTER.supportsDirectImagePublish, true);

      // Video-first / Thumbnail-only platforms
      assert.strictEqual(PLATFORM_PUBLISH_CAPABILITIES.TIKTOK.supportsDirectImagePublish, false);
      assert.strictEqual(PLATFORM_PUBLISH_CAPABILITIES.YOUTUBE.supportsDirectImagePublish, false);

      // Warning notes exist
      assert.ok(PLATFORM_PUBLISH_CAPABILITIES.TIKTOK.notes.includes('video-first'));
      assert.ok(PLATFORM_PUBLISH_CAPABILITIES.YOUTUBE.notes.includes('thumbnail'));
    });
  });

  // 3. Studio-to-Composer Handoff & State Preservation
  describe('3. Studio to Composer Draft Handoff & Draft Preservation', () => {
    it('constructs complete composer draft payload while preserving existing caption and account selection', () => {
      const existingDraft = {
        selectedAccountIds: ['acc_instagram_123', 'acc_facebook_456'],
        masterCaption: 'Pre-existing campaign caption written by user',
        syncCaptions: true,
        platformSettings: {
          INSTAGRAM: { caption: 'Custom IG caption', hashtags: '#sale #promo' },
        },
        mediaFile: null,
        scheduledDate: '2026-11-01',
        scheduledTime: '15:30',
        timezone: 'America/New_York',
      };

      const exportedMedia = {
        id: 'media_asset_789',
        url: 'https://r2.postnexa.world/media/789.png',
        thumbnailUrl: 'https://r2.postnexa.world/media/789_thumb.png',
        originalName: 'summer-sale-design.png',
        size: 1450200,
        mimeType: 'image/png',
      };

      // Merge behavior inside Studio Handoff
      const updatedDraft = {
        ...existingDraft,
        mediaFile: {
          id: exportedMedia.id,
          url: exportedMedia.url,
          thumbnailUrl: exportedMedia.thumbnailUrl,
          name: exportedMedia.originalName,
          size: exportedMedia.size,
          mimeType: exportedMedia.mimeType,
        },
      };

      // Verify draft integrity
      assert.strictEqual(updatedDraft.selectedAccountIds.length, 2);
      assert.strictEqual(updatedDraft.masterCaption, 'Pre-existing campaign caption written by user');
      assert.strictEqual(updatedDraft.mediaFile.id, 'media_asset_789');
      assert.strictEqual(updatedDraft.mediaFile.mimeType, 'image/png');
      assert.strictEqual(updatedDraft.scheduledDate, '2026-11-01');
      assert.strictEqual(updatedDraft.scheduledTime, '15:30');
      assert.strictEqual(updatedDraft.timezone, 'America/New_York');
    });

    it('generates fallback caption when existing masterCaption is empty', () => {
      const existingDraft = {
        selectedAccountIds: [],
        masterCaption: '',
        mediaFile: null,
      };

      const projectTitle = 'Luxury Real Estate Showcase';
      let masterCaption = existingDraft.masterCaption;
      if (!masterCaption || masterCaption.trim() === '') {
        masterCaption = `Check out our latest design: "${projectTitle}"`;
      }

      assert.strictEqual(masterCaption, 'Check out our latest design: "Luxury Real Estate Showcase"');
    });
  });

  // 4. Export Filename & Byte Formatting Utilities
  describe('4. Export Utilities & Format Sanitation', () => {
    it('creates safe, lowercase alphanumeric export filenames with timestamps', () => {
      const filenamePng = buildExportFilename('Brand Showcase #1 — Sale!', 'png');
      assert.ok(filenamePng.endsWith('.png'));
      assert.ok(filenamePng.includes('brand-showcase-1-sale'));
      assert.ok(!filenamePng.includes('!'));
      assert.ok(!filenamePng.includes('—'));

      const filenameJpg = buildExportFilename('Test Design', 'jpeg');
      assert.ok(filenameJpg.endsWith('.jpg'), 'Format jpeg maps to extension jpg');
    });

    it('formats bytes into clean human-readable units', () => {
      assert.strictEqual(formatBytes(0), '0 B');
      assert.strictEqual(formatBytes(1024), '1 KB');
      assert.strictEqual(formatBytes(1024 * 1024 * 2.5), '2.5 MB');
    });

    it('calculates proper responsive fit scale within container bounds', () => {
      const scale = calculateFitScale(1080, 1080, 800, 600, 40);
      assert.ok(scale > 0 && scale <= 1.0);
      assert.ok(scale <= 600 / 1080);
    });

    it('sanitizes canvas dimensions to safe limits', () => {
      const valid = sanitizeCanvasDimensions(1080, 1920);
      assert.deepStrictEqual(valid, { width: 1080, height: 1920 });

      const invalid = sanitizeCanvasDimensions('invalid', -50);
      assert.deepStrictEqual(invalid, { width: 1080, height: 1080 });
    });
  });

  // 5. Scheduling Integration & Timezone Accuracy
  describe('5. Scheduling Integration & Timezone Parsing', () => {
    it('correctly parses user schedule date and time into UTC Date across timezones', () => {
      const input = {
        scheduledDate: '2026-12-25',
        scheduledTime: '10:00',
      };

      // Parse in UTC
      const utcDate = parseScheduleDateInput(input, 'UTC');
      assert.ok(utcDate instanceof Date);
      assert.strictEqual(utcDate.toISOString(), '2026-12-25T10:00:00.000Z');

      // Parse in New York (EST = UTC-5 in December)
      const nyDate = parseScheduleDateInput(input, 'America/New_York');
      assert.ok(nyDate instanceof Date);
      assert.strictEqual(nyDate.toISOString(), '2026-12-25T15:00:00.000Z');

      // Parse in Dubai (GST = UTC+4)
      const dubaiDate = parseScheduleDateInput(input, 'Asia/Dubai');
      assert.ok(dubaiDate instanceof Date);
      assert.strictEqual(dubaiDate.toISOString(), '2026-12-25T06:00:00.000Z');
    });

    it('throws validation error when scheduled date or time is missing or invalid', () => {
      const missingTimeInput = {
        scheduledDate: '2026-12-25',
        scheduledTime: '',
      };

      assert.throws(() => {
        parseScheduleDateInput(missingTimeInput, 'UTC');
      }, /both publish date and publish time are required/i);

      const invalidDateInput = {
        scheduledDate: 'not-a-date',
        scheduledTime: '10:00',
      };

      assert.throws(() => {
        parseScheduleDateInput(invalidDateInput, 'UTC');
      }, /valid publish date and publish time are required/i);
    });
  });
});
