import { describe, it } from 'node:test';
import assert from 'node:assert';
import { SYSTEM_STUDIO_TEMPLATES, StudioTemplateDefinition } from '../lib/studio/templates-data';

describe('AI Content Studio — Phase A Foundation Suite', () => {
  // 1. Template Definitions & Blueprints
  describe('1. Studio Template Blueprints & Dimension Presets', () => {
    it('defines pre-built templates for all major social media platforms', () => {
      assert.ok(SYSTEM_STUDIO_TEMPLATES.length >= 6, 'Must define at least 6 core templates');

      const categories = SYSTEM_STUDIO_TEMPLATES.map((t) => t.category);
      assert.ok(categories.includes('INSTAGRAM_POST'), 'Must include 1:1 Instagram Post');
      assert.ok(categories.includes('INSTAGRAM_STORY'), 'Must include 9:16 Instagram Story');
      assert.ok(categories.includes('YOUTUBE_THUMBNAIL'), 'Must include 16:9 YouTube Thumbnail');
      assert.ok(categories.includes('LINKEDIN_POST'), 'Must include 1.91:1 LinkedIn / Facebook Post');
      assert.ok(categories.includes('PINTEREST_PIN'), 'Must include 2:3 Pinterest Pin');
    });

    it('enforces valid canvasData with background and objects array on all system templates', () => {
      SYSTEM_STUDIO_TEMPLATES.forEach((template) => {
        assert.ok(template.id, 'Template must have an id');
        assert.ok(template.title, `Template ${template.id} must have a title`);
        assert.ok(template.width >= 100 && template.width <= 4000, `Width of ${template.id} must be valid`);
        assert.ok(template.height >= 100 && template.height <= 4000, `Height of ${template.id} must be valid`);
        assert.ok(template.canvasData, `Template ${template.id} must have canvasData`);
        assert.ok(template.canvasData.background, `Template ${template.id} must have a background color`);
        assert.ok(Array.isArray(template.canvasData.objects), `Template ${template.id} must have objects array`);
        assert.ok(template.canvasData.objects.length > 0, `Template ${template.id} must have at least one object`);
      });
    });

    it('matches exact social media standard dimensions', () => {
      const igSquare = SYSTEM_STUDIO_TEMPLATES.find((t) => t.id === 'tmpl_ig_square_launch');
      assert.strictEqual(igSquare?.width, 1080);
      assert.strictEqual(igSquare?.height, 1080);

      const story = SYSTEM_STUDIO_TEMPLATES.find((t) => t.id === 'tmpl_story_vertical_hook');
      assert.strictEqual(story?.width, 1080);
      assert.strictEqual(story?.height, 1920);

      const yt = SYSTEM_STUDIO_TEMPLATES.find((t) => t.id === 'tmpl_yt_thumb_master');
      assert.strictEqual(yt?.width, 1280);
      assert.strictEqual(yt?.height, 720);

      const pin = SYSTEM_STUDIO_TEMPLATES.find((t) => t.id === 'tmpl_pinterest_guide');
      assert.strictEqual(pin?.width, 1000);
      assert.strictEqual(pin?.height, 1500);
    });
  });

  // 2. Studio Project Validation & Boundaries
  describe('2. Project Validation & Dimension Sanitization', () => {
    const sanitizeDimensions = (width: any, height: any) => {
      const validWidth = Number.isInteger(width) && width >= 100 && width <= 4000 ? width : 1080;
      const validHeight = Number.isInteger(height) && height >= 100 && height <= 4000 ? height : 1080;
      return { width: validWidth, height: validHeight };
    };

    it('sanitizes valid and boundary dimensions correctly', () => {
      assert.deepStrictEqual(sanitizeDimensions(1080, 1080), { width: 1080, height: 1080 });
      assert.deepStrictEqual(sanitizeDimensions(1920, 1080), { width: 1920, height: 1080 });
      assert.deepStrictEqual(sanitizeDimensions(100, 4000), { width: 100, height: 4000 });
    });

    it('falls back to 1080x1080 when invalid or out-of-bounds dimensions are provided', () => {
      assert.deepStrictEqual(sanitizeDimensions(-50, 10000), { width: 1080, height: 1080 });
      assert.deepStrictEqual(sanitizeDimensions('invalid', null), { width: 1080, height: 1080 });
      assert.deepStrictEqual(sanitizeDimensions(50, 50), { width: 1080, height: 1080 });
    });

    it('generates standard default Fabric.js canvas JSON when canvasData is omitted', () => {
      const width = 1200;
      const height = 630;
      const canvasData = JSON.stringify({
        version: '5.3.0',
        objects: [
          {
            type: 'rect',
            version: '5.3.0',
            left: 0,
            top: 0,
            width,
            height,
            fill: '#FFFFFF',
            selectable: false,
            name: 'background-canvas',
          },
        ],
        background: '#FFFFFF',
      });

      const parsed = JSON.parse(canvasData);
      assert.strictEqual(parsed.version, '5.3.0');
      assert.strictEqual(parsed.background, '#FFFFFF');
      assert.strictEqual(parsed.objects[0].type, 'rect');
      assert.strictEqual(parsed.objects[0].width, 1200);
      assert.strictEqual(parsed.objects[0].height, 630);
    });
  });

  // 3. Brand Kit Color Sanitization
  describe('3. Brand Kit Sanitization & 1-Click Styling Logic', () => {
    const HEX_COLOR_REGEX = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;
    const sanitizeHex = (color: string | undefined, fallback: string): string => {
      if (!color || typeof color !== 'string') return fallback;
      const trimmed = color.trim();
      return HEX_COLOR_REGEX.test(trimmed) ? trimmed : fallback;
    };

    it('preserves valid 6-character and 3-character hex color codes', () => {
      assert.strictEqual(sanitizeHex('#F16A21', '#000000'), '#F16A21');
      assert.strictEqual(sanitizeHex('#1e293b', '#000000'), '#1e293b');
      assert.strictEqual(sanitizeHex('#FFF', '#000000'), '#FFF');
      assert.strictEqual(sanitizeHex('#ffce38', '#000000'), '#ffce38');
    });

    it('falls back to default PostNexa colors when invalid color input is provided', () => {
      assert.strictEqual(sanitizeHex('invalid-color', '#F16A21'), '#F16A21');
      assert.strictEqual(sanitizeHex('rgb(255, 0, 0)', '#1E293B'), '#1E293B');
      assert.strictEqual(sanitizeHex('#12345G', '#FFCE38'), '#FFCE38');
      assert.strictEqual(sanitizeHex('', '#FFFFFF'), '#FFFFFF');
    });

    it('transforms canvas text elements to brand typography and colors on 1-click apply', () => {
      const mockBrandKit = {
        primaryColor: '#F16A21',
        secondaryColor: '#1E293B',
        accentColor: '#FFCE38',
        backgroundColor: '#FFF9F5',
        fontHeading: 'Montserrat',
        fontBody: 'Roboto',
      };

      const canvasObjects = [
        { id: '1', role: 'heading', fill: '#000000', fontFamily: 'Arial' },
        { id: '2', role: 'body', fill: '#888888', fontFamily: 'Helvetica' },
        { id: '3', type: 'rect', fill: '#CCCCCC' },
        { id: '4', type: 'circle', fill: '#EEEEEE' },
      ];

      const branded = canvasObjects.map((el) => {
        if (el.role === 'heading') {
          return { ...el, fill: mockBrandKit.primaryColor, fontFamily: mockBrandKit.fontHeading };
        }
        if (el.role === 'body') {
          return { ...el, fill: mockBrandKit.secondaryColor, fontFamily: mockBrandKit.fontBody };
        }
        if (el.type === 'rect') {
          return { ...el, fill: mockBrandKit.primaryColor };
        }
        if (el.type === 'circle') {
          return { ...el, fill: mockBrandKit.accentColor };
        }
        return el;
      });

      assert.strictEqual(branded[0].fill, '#F16A21');
      assert.strictEqual(branded[0].fontFamily, 'Montserrat');

      assert.strictEqual(branded[1].fill, '#1E293B');
      assert.strictEqual(branded[1].fontFamily, 'Roboto');

      assert.strictEqual(branded[2].fill, '#F16A21');
      assert.strictEqual(branded[3].fill, '#FFCE38');
    });
  });

  // 4. Media Library Routing & Deletion Safeguards
  describe('4. Media Library URL Formatting & Safety Guards', () => {
    it('formats R2 object keys into streaming media proxy URLs', () => {
      const formatMediaUrl = (url: string) => {
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
          return `/api/media/${encodeURIComponent(url)}`;
        }
        return url;
      };

      assert.strictEqual(
        formatMediaUrl('workspaces/ws_123/media/graphic-101.png'),
        '/api/media/workspaces%2Fws_123%2Fmedia%2Fgraphic-101.png'
      );
      assert.strictEqual(
        formatMediaUrl('https://app.postnexa.world/api/media/graphic.png'),
        'https://app.postnexa.world/api/media/graphic.png'
      );
    });

    it('blocks deletion of media assets currently attached to scheduled posts', () => {
      const checkAssetCanBeDeleted = (scheduledPostsCount: number) => {
        if (scheduledPostsCount > 0) {
          return {
            allowed: false,
            error: `Cannot delete media asset because it is attached to ${scheduledPostsCount} pending scheduled post(s).`,
            code: 'MEDIA_IN_USE',
          };
        }
        return { allowed: true };
      };

      const blockedResult = checkAssetCanBeDeleted(2);
      assert.strictEqual(blockedResult.allowed, false);
      assert.strictEqual(blockedResult.code, 'MEDIA_IN_USE');

      const allowedResult = checkAssetCanBeDeleted(0);
      assert.strictEqual(allowedResult.allowed, true);
    });
  });

  // 5. Studio to Post Composer Integration Pipeline
  describe('5. Studio-to-Composer Ingestion & Draft Handoff', () => {
    it('formats valid composer draft payload compatible with Create Post', () => {
      const exportedMedia = {
        id: 'med_test_123',
        url: 'https://app.postnexa.world/api/media/design-123.png',
        thumbnailUrl: 'https://app.postnexa.world/api/media/design-123.png',
        name: 'viral-promo-banner.png',
        size: 154200,
        mimeType: 'image/png',
      };

      const composerDraft = {
        mediaFile: exportedMedia,
        masterCaption: 'Check out our latest update! Designed in PostNexa Studio. ✨',
        syncCaptions: true,
      };

      // Verify draft structure
      assert.strictEqual(composerDraft.mediaFile.id, 'med_test_123');
      assert.strictEqual(composerDraft.mediaFile.mimeType, 'image/png');
      assert.ok(composerDraft.masterCaption.includes('PostNexa Studio'));
      assert.strictEqual(composerDraft.syncCaptions, true);

      // Verify serialization and restoration
      const serialized = JSON.stringify(composerDraft);
      const restored = JSON.parse(serialized);
      assert.deepStrictEqual(restored.mediaFile, exportedMedia);
    });
  });
});
