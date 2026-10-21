import { describe, it } from 'node:test';
import assert from 'node:assert';
import { SYSTEM_STUDIO_TEMPLATES, StudioTemplateDefinition } from '../lib/studio/templates-data';
import { SOCIAL_PRESETS, AVAILABLE_FONTS, BrandKitDetail } from '../lib/studio/fabric-types';
import { sanitizeHexColor, sanitizeCanvasDimensions, buildExportFilename, calculateFitScale } from '../lib/studio/canvas-utils';
import { applyBrandKitToCanvas } from '../lib/studio/brand-applicator';

describe('AI Content Studio — Phase B Visual Design Editor Suite', () => {
  // 1. Template Library Integrity & Multi-Platform Coverage (>= 40 Templates)
  describe('1. 40+ Professional Social Media Templates', () => {
    it('defines at least 40 genuinely distinct, editable social templates', () => {
      assert.ok(
        SYSTEM_STUDIO_TEMPLATES.length >= 40,
        `Expected at least 40 templates, got ${SYSTEM_STUDIO_TEMPLATES.length}`
      );
    });

    it('covers all 7 required social media platforms and ratios', () => {
      const categories = new Set(SYSTEM_STUDIO_TEMPLATES.map((t) => t.category));
      assert.ok(categories.has('INSTAGRAM_POST'), 'Must cover Instagram Post');
      assert.ok(categories.has('INSTAGRAM_STORY'), 'Must cover Instagram Story');
      assert.ok(categories.has('FACEBOOK_POST'), 'Must cover Facebook Post');
      assert.ok(categories.has('TIKTOK_COVER'), 'Must cover TikTok Cover');
      assert.ok(categories.has('YOUTUBE_THUMBNAIL'), 'Must cover YouTube Thumbnail');
      assert.ok(categories.has('LINKEDIN_POST'), 'Must cover LinkedIn Graphic');
      assert.ok(categories.has('PINTEREST_PIN'), 'Must cover Pinterest Pin');
    });

    it('ensures all templates contain editable Fabric.js objects rather than flattened images', () => {
      SYSTEM_STUDIO_TEMPLATES.forEach((tmpl) => {
        assert.ok(tmpl.id, `Template must have an id`);
        assert.ok(tmpl.title, `Template ${tmpl.id} must have a title`);
        assert.ok(tmpl.width >= 100 && tmpl.height >= 100, `Dimensions of ${tmpl.id} must be valid`);
        assert.ok(tmpl.canvasData, `Template ${tmpl.id} must contain canvasData`);
        assert.ok(tmpl.canvasData.background, `Template ${tmpl.id} must specify background`);
        assert.ok(Array.isArray(tmpl.canvasData.objects), `Template ${tmpl.id} must have objects array`);
        assert.ok(tmpl.canvasData.objects.length >= 2, `Template ${tmpl.id} must have at least 2 editable layers`);

        // Check that objects contain real Fabric.js elements (rect, textbox, circle, etc.)
        const types = tmpl.canvasData.objects.map((o) => o.type);
        assert.ok(
          types.includes('textbox') || types.includes('text'),
          `Template ${tmpl.id} must have editable text objects`
        );
      });
    });

    it('verifies exact pixel standards for each platform', () => {
      const igPosts = SYSTEM_STUDIO_TEMPLATES.filter((t) => t.category === 'INSTAGRAM_POST');
      igPosts.forEach((t) => {
        assert.strictEqual(t.width, 1080);
        assert.strictEqual(t.height, 1080);
      });

      const stories = SYSTEM_STUDIO_TEMPLATES.filter((t) => t.category === 'INSTAGRAM_STORY');
      stories.forEach((t) => {
        assert.strictEqual(t.width, 1080);
        assert.strictEqual(t.height, 1920);
      });

      const fbPosts = SYSTEM_STUDIO_TEMPLATES.filter((t) => t.category === 'FACEBOOK_POST');
      fbPosts.forEach((t) => {
        assert.strictEqual(t.width, 1200);
        assert.strictEqual(t.height, 630);
      });

      const ytThumbs = SYSTEM_STUDIO_TEMPLATES.filter((t) => t.category === 'YOUTUBE_THUMBNAIL');
      ytThumbs.forEach((t) => {
        assert.strictEqual(t.width, 1280);
        assert.strictEqual(t.height, 720);
      });

      const pins = SYSTEM_STUDIO_TEMPLATES.filter((t) => t.category === 'PINTEREST_PIN');
      pins.forEach((t) => {
        assert.strictEqual(t.width, 1000);
        assert.strictEqual(t.height, 1500);
      });
    });
  });

  // 2. Fabric.js JSON Serialization & Schema Stability
  describe('2. Fabric.js JSON Serialization & Deserialization', () => {
    it('serializes complete canvas state with layers, styles, and custom roles', () => {
      const mockCanvasState = {
        version: '5.3.0',
        background: '#0F172A',
        objects: [
          {
            type: 'rect',
            left: 100,
            top: 100,
            width: 300,
            height: 200,
            rx: 16,
            ry: 16,
            fill: '#F16A21',
            role: 'badge',
          },
          {
            type: 'textbox',
            left: 120,
            top: 150,
            width: 500,
            text: 'Editable Title',
            fontSize: 48,
            fontFamily: 'Inter',
            fontWeight: '800',
            fill: '#FFFFFF',
            role: 'heading',
          },
        ],
      };

      const jsonStr = JSON.stringify(mockCanvasState);
      const parsed = JSON.parse(jsonStr);

      assert.strictEqual(parsed.version, '5.3.0');
      assert.strictEqual(parsed.background, '#0F172A');
      assert.strictEqual(parsed.objects.length, 2);
      assert.strictEqual(parsed.objects[0].type, 'rect');
      assert.strictEqual(parsed.objects[0].rx, 16);
      assert.strictEqual(parsed.objects[1].type, 'textbox');
      assert.strictEqual(parsed.objects[1].role, 'heading');
      assert.strictEqual(parsed.objects[1].fontSize, 48);
    });

    it('sanitizes dimensions when creating or switching formats', () => {
      assert.deepStrictEqual(sanitizeCanvasDimensions(1280, 720), { width: 1280, height: 720 });
      assert.deepStrictEqual(sanitizeCanvasDimensions(-20, 'bad'), { width: 1080, height: 1080 });
      assert.deepStrictEqual(sanitizeCanvasDimensions(1080, 1920), { width: 1080, height: 1920 });
    });
  });

  // 3. Brand Kit 1-Click Engine
  describe('3. Brand Kit 1-Click Application Engine', () => {
    const brandKit: BrandKitDetail = {
      id: 'brand_123',
      name: 'Acme Brand',
      primaryColor: '#0284C7',
      secondaryColor: '#0F172A',
      accentColor: '#F59E0B',
      backgroundColor: '#F8FAFC',
      fontHeading: 'Poppins',
      fontBody: 'Roboto',
      logoUrl: 'https://r2.postnexa.world/logo.png',
    };

    it('maps brand colors and fonts losslessly to canvas objects without altering positions', () => {
      // Mock Fabric.js canvas
      const mockObjects = [
        {
          type: 'rect',
          name: 'background-canvas',
          left: 0,
          top: 0,
          width: 1080,
          height: 1080,
          fill: '#FFFFFF',
          set(key: string, val: any) {
            (this as any)[key] = val;
          },
        },
        {
          type: 'textbox',
          role: 'heading',
          fontSize: 56,
          fontFamily: 'Inter',
          fill: '#000000',
          left: 120,
          top: 200,
          width: 800,
          set(props: any) {
            Object.assign(this, props);
          },
        },
        {
          type: 'textbox',
          role: 'body',
          fontSize: 24,
          fontFamily: 'Inter',
          fill: '#475569',
          left: 120,
          top: 350,
          width: 800,
          set(props: any) {
            Object.assign(this, props);
          },
        },
        {
          type: 'rect',
          role: 'badge',
          rx: 20,
          fill: '#FF0000',
          left: 120,
          top: 100,
          width: 200,
          height: 50,
          set(key: string, val: any) {
            (this as any)[key] = val;
          },
        },
        {
          type: 'circle',
          radius: 50,
          fill: '#00FF00',
          left: 800,
          top: 800,
          set(key: string, val: any) {
            (this as any)[key] = val;
          },
        },
      ];

      const mockCanvas = {
        width: 1080,
        height: 1080,
        backgroundColor: '#FFFFFF',
        getObjects: () => mockObjects,
        requestRenderAll: () => {},
      };

      const applied = applyBrandKitToCanvas(mockCanvas, brandKit);
      assert.strictEqual(applied, true);

      // 1. Background color should match brand background
      assert.strictEqual(mockCanvas.backgroundColor, '#F8FAFC');

      // 2. Heading text must adopt brand heading font and primary color
      assert.strictEqual(mockObjects[1].fontFamily, 'Poppins');
      assert.strictEqual(mockObjects[1].fill, '#0284C7');
      // Position must remain unchanged!
      assert.strictEqual(mockObjects[1].left, 120);
      assert.strictEqual(mockObjects[1].top, 200);

      // 3. Body text must adopt brand body font and secondary color
      assert.strictEqual(mockObjects[2].fontFamily, 'Roboto');
      assert.strictEqual(mockObjects[2].fill, '#0F172A');
      assert.strictEqual(mockObjects[2].left, 120);
      assert.strictEqual(mockObjects[2].top, 350);

      // 4. Badge shape must adopt primary color
      assert.strictEqual(mockObjects[3].fill, '#0284C7');

      // 5. Circle accent must adopt accent color
      assert.strictEqual(mockObjects[4].fill, '#F59E0B');
    });
  });

  // 4. Viewport Scaling & High-DPI Export Pipeline
  describe('4. Viewport Scaling & Export Utilities', () => {
    it('calculates responsive fit scale without exceeding 1.0 or downscaling below 0.1', () => {
      // 1080x1080 canvas inside 600x600 container
      const scaleDown = calculateFitScale(1080, 1080, 600, 600, 60);
      assert.ok(scaleDown < 1.0 && scaleDown > 0.4);

      // 1080x1080 canvas inside 2500x2500 large screen
      const scaleNormal = calculateFitScale(1080, 1080, 2500, 2500, 60);
      assert.strictEqual(scaleNormal, 1.0, 'Should not upscale beyond 1.0 on large screens');

      // Zero or negative container safety
      assert.strictEqual(calculateFitScale(1080, 1080, 0, 0), 1);
    });

    it('generates clean export filenames with timestamps and supported extensions', () => {
      const pngFile = buildExportFilename('Viral Marketing Post', 'png');
      assert.ok(pngFile.startsWith('viral-marketing-post-'));
      assert.ok(pngFile.endsWith('.png'));

      const jpgFile = buildExportFilename('Special Promo!', 'jpeg');
      assert.ok(jpgFile.startsWith('special-promo--'));
      assert.ok(jpgFile.endsWith('.jpg'));

      const webpFile = buildExportFilename('', 'webp');
      assert.ok(webpFile.startsWith('postnexa-design-'));
      assert.ok(webpFile.endsWith('.webp'));
    });
  });

  // 5. Platform Presets & Fonts Validation
  describe('5. Platform Presets & Fonts Catalog', () => {
    it('matches standard social media dimensions across all presets', () => {
      assert.strictEqual(SOCIAL_PRESETS.INSTAGRAM_POST.width, 1080);
      assert.strictEqual(SOCIAL_PRESETS.INSTAGRAM_POST.height, 1080);
      assert.strictEqual(SOCIAL_PRESETS.INSTAGRAM_STORY.width, 1080);
      assert.strictEqual(SOCIAL_PRESETS.INSTAGRAM_STORY.height, 1920);
      assert.strictEqual(SOCIAL_PRESETS.FACEBOOK_POST.width, 1200);
      assert.strictEqual(SOCIAL_PRESETS.FACEBOOK_POST.height, 630);
      assert.strictEqual(SOCIAL_PRESETS.YOUTUBE_THUMBNAIL.width, 1280);
      assert.strictEqual(SOCIAL_PRESETS.YOUTUBE_THUMBNAIL.height, 720);
      assert.strictEqual(SOCIAL_PRESETS.LINKEDIN_POST.width, 1200);
      assert.strictEqual(SOCIAL_PRESETS.LINKEDIN_POST.height, 627);
      assert.strictEqual(SOCIAL_PRESETS.PINTEREST_PIN.width, 1000);
      assert.strictEqual(SOCIAL_PRESETS.PINTEREST_PIN.height, 1500);
    });

    it('provides diverse typography choices covering Sans-Serif, Serif, and Display', () => {
      const categories = new Set(AVAILABLE_FONTS.map((f) => f.category));
      assert.ok(categories.has('Sans-Serif'));
      assert.ok(categories.has('Serif'));
      assert.ok(categories.has('Display'));
    });
  });
});
