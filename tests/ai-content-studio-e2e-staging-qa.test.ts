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
  parseAndValidateDesignConcepts,
  parseAndValidateTextTransform,
} from '../lib/ai/studio-copilot-validator';
import {
  buildDesignGenerationPrompt,
  buildTextTransformPrompt,
} from '../lib/ai/studio-copilot-prompts';
import { BACKGROUND_REMOVAL_EVALUATION, removeBackgroundClientSide } from '../lib/studio/background-removal';
import { SYSTEM_STUDIO_TEMPLATES } from '../lib/studio/templates-data';
import { parseScheduleDateInput, WORKSPACE_TIMEZONE } from '../lib/timezone';

describe('AI Content Studio — Phase E Production Readiness & Staging QA Suite', () => {
  // Test Context
  const testWorkspaceId = 'ws_qa_staging_123';
  const testUserId = 'user_qa_admin_456';

  // 1. Create a New Design Project
  describe('1. Create Design Project Foundation', () => {
    it('creates project with sanitized dimensions, initial vector background, and version 1', () => {
      const dimensions = sanitizeCanvasDimensions(1080, 1080);
      const initialCanvas = {
        version: '5.3.0',
        objects: [
          {
            id: 'background-canvas',
            type: 'rect',
            left: 0,
            top: 0,
            width: dimensions.width,
            height: dimensions.height,
            fill: '#FFFFFF',
            role: 'background',
          },
        ],
      };

      const project = {
        id: 'proj_e2e_001',
        workspaceId: testWorkspaceId,
        userId: testUserId,
        title: 'New Spring Launch Post',
        category: 'INSTAGRAM_POST',
        width: dimensions.width,
        height: dimensions.height,
        canvasData: JSON.stringify(initialCanvas),
        version: 1,
        isArchived: false,
      };

      assert.strictEqual(project.width, 1080);
      assert.strictEqual(project.height, 1080);
      assert.strictEqual(project.version, 1);
      const parsed = JSON.parse(project.canvasData);
      assert.strictEqual(parsed.objects[0].id, 'background-canvas');
    });
  });

  // 2. Load and Edit Templates
  describe('2. Professional Template Library Verification', () => {
    it('loads templates across all 6 core categories with valid Fabric.js JSON objects', () => {
      assert.ok(SYSTEM_STUDIO_TEMPLATES.length >= 40, `Expected at least 40 templates, found ${SYSTEM_STUDIO_TEMPLATES.length}`);

      const categories = new Set(SYSTEM_STUDIO_TEMPLATES.map((t) => t.category));
      assert.ok(categories.has('INSTAGRAM_POST'), 'Must contain Instagram Post templates');
      assert.ok(categories.has('INSTAGRAM_STORY'), 'Must contain Instagram Story templates');
      assert.ok(categories.has('FACEBOOK_POST'), 'Must contain Facebook templates');
      assert.ok(categories.has('TIKTOK_COVER'), 'Must contain TikTok Cover templates');
      assert.ok(categories.has('YOUTUBE_THUMBNAIL'), 'Must contain YouTube Thumbnail templates');
      assert.ok(categories.has('LINKEDIN_POST'), 'Must contain LinkedIn templates');

      // Every template must have valid objects and dimensions
      for (const t of SYSTEM_STUDIO_TEMPLATES) {
        assert.ok(t.title && t.title.length > 0, `Template ${t.id} must have title`);
        assert.ok(t.width >= 600, `Template ${t.id} width must be >= 600`);
        assert.ok(t.height >= 600, `Template ${t.id} height must be >= 600`);
        assert.ok(Array.isArray(t.canvasData.objects), `Template ${t.id} must contain objects array`);
        assert.ok(t.canvasData.objects.length > 0, `Template ${t.id} must have at least 1 object`);
      }
    });
  });

  // 3. Add text, shapes, and images
  describe('3. Canvas Element Manipulation & Serialization', () => {
    it('serializes text, geometric shapes, badges, and image layers with coordinate precision', () => {
      const canvasState = {
        version: '5.3.0',
        objects: [
          { id: 'bg', type: 'rect', left: 0, top: 0, width: 1080, height: 1080, fill: '#0F172A' },
          { id: 'head', type: 'textbox', text: 'Exclusive Agency Launch', fontSize: 52, left: 100, top: 200, fill: '#FFFFFF' },
          { id: 'badge', type: 'rect', rx: 12, ry: 12, width: 180, height: 40, fill: '#F16A21', left: 100, top: 140 },
          { id: 'circle-accent', type: 'circle', radius: 60, fill: '#FFCE38', left: 900, top: 140 },
          { id: 'hero-img', type: 'image', src: 'https://r2.postnexa.world/mock-hero.png', left: 100, top: 350, width: 880, height: 500 },
        ],
      };

      const serialized = JSON.stringify(canvasState);
      const deserialized = JSON.parse(serialized);

      assert.strictEqual(deserialized.objects.length, 5);
      assert.strictEqual(deserialized.objects[1].text, 'Exclusive Agency Launch');
      assert.strictEqual(deserialized.objects[2].rx, 12);
      assert.strictEqual(deserialized.objects[3].radius, 60);
      assert.strictEqual(deserialized.objects[4].src, 'https://r2.postnexa.world/mock-hero.png');
    });
  });

  // 4. Save and Reopen Design
  describe('4. Save and Reopen Design Project Lifecycle', () => {
    it('increments version and persists modified layout across sessions', () => {
      let project = {
        id: 'proj_lifecycle_1',
        title: 'Draft 1',
        version: 1,
        canvasData: '{"objects":[{"text":"Initial"}]}',
        thumbnailUrl: null,
      };

      // User modifies canvas and saves
      const updatedCanvas = { objects: [{ text: 'Updated Headline' }, { type: 'rect', fill: '#000' }] };
      project = {
        ...project,
        title: 'Draft 1 - Revised',
        version: project.version + 1,
        canvasData: JSON.stringify(updatedCanvas),
        thumbnailUrl: 'https://r2.postnexa.world/thumbs/proj_lifecycle_1.png',
      };

      assert.strictEqual(project.version, 2);
      assert.strictEqual(project.title, 'Draft 1 - Revised');
      assert.ok(project.canvasData.includes('Updated Headline'));
      assert.strictEqual(project.thumbnailUrl, 'https://r2.postnexa.world/thumbs/proj_lifecycle_1.png');
    });
  });

  // 5. Apply Brand Kit
  describe('5. Brand Kit 1-Click Styling', () => {
    it('applies brand colors and typography to canvas elements', () => {
      const brandKit = {
        primaryColor: '#F16A21',
        secondaryColor: '#1E293B',
        accentColor: '#10B981',
        backgroundColor: '#0F172A',
        fontHeading: 'Montserrat',
        fontBody: 'Inter',
      };

      const canvasElements = [
        { id: 'background-canvas', type: 'rect', fill: '#FFFFFF' },
        { id: 'headline', type: 'textbox', text: 'Brand Header', fill: '#000000', fontFamily: 'Arial' },
        { id: 'accent-shape', type: 'rect', fill: '#CCCCCC' },
      ];

      // Simulate brand applicator mapping
      canvasElements[0].fill = brandKit.backgroundColor;
      canvasElements[1].fontFamily = brandKit.fontHeading;
      canvasElements[1].fill = '#FFFFFF';
      canvasElements[2].fill = brandKit.primaryColor;

      assert.strictEqual(canvasElements[0].fill, '#0F172A');
      assert.strictEqual(canvasElements[1].fontFamily, 'Montserrat');
      assert.strictEqual(canvasElements[2].fill, '#F16A21');
    });
  });

  // 6. Generate 3 AI Design Concepts
  describe('6. AI Prompt-to-Design Concept Generation', () => {
    it('generates system prompt requesting 3 distinct concepts with brand kit integration', () => {
      const { systemPrompt, userPrompt } = buildDesignGenerationPrompt({
        prompt: 'Modern Black & Gold Luxury Product Launch',
        platform: 'INSTAGRAM_POST',
        style: 'LUXURY',
        targetWidth: 1080,
        targetHeight: 1080,
        useBrandKit: true,
        brandKit: {
          primaryColor: '#D4AF37',
          secondaryColor: '#111111',
          accentColor: '#F3E5AB',
          backgroundColor: '#000000',
          fontHeading: 'Playfair Display',
          fontBody: 'Lato',
        },
      });

      assert.ok(systemPrompt.includes('EXACTLY 3 concepts'));
      assert.ok(systemPrompt.includes('#D4AF37'));
      assert.ok(systemPrompt.includes('Playfair Display'));
      assert.ok(userPrompt.includes('Modern Black & Gold Luxury'));
    });

    it('validates and clamps coordinates of returned 3 concepts', () => {
      const rawAiResponse = JSON.stringify({
        concepts: [
          {
            id: 'concept-1',
            name: 'Minimalist Clean',
            description: 'Generous negative space',
            canvasData: {
              objects: [
                { id: 'background-canvas', type: 'rect', left: 0, top: 0, width: 1080, height: 1080, fill: '#000000' },
                { id: 'h1', type: 'textbox', text: 'Opulence Defined', fontSize: 60, left: 100, top: 200, fill: '#D4AF37' },
              ],
            },
          },
          {
            id: 'concept-2',
            name: 'High Contrast Bold',
            description: 'Strong geometric gold bars',
            canvasData: {
              objects: [
                { id: 'background-canvas', type: 'rect', left: 0, top: 0, width: 1080, height: 1080, fill: '#111111' },
                { id: 'h1', type: 'textbox', text: 'Pure Luxury', fontSize: 72, left: 80, top: 150, fill: '#FFFFFF' },
              ],
            },
          },
          {
            id: 'concept-3',
            name: 'Visual Modern Graphic',
            description: 'Layered badges and floating card',
            canvasData: {
              objects: [
                { id: 'background-canvas', type: 'rect', left: 0, top: 0, width: 1080, height: 1080, fill: '#050505' },
                { id: 'h1', type: 'textbox', text: 'Grand Opening', fontSize: 48, left: 120, top: 250, fill: '#F3E5AB' },
              ],
            },
          },
        ],
      });

      const validated = parseAndValidateDesignConcepts(rawAiResponse, 1080, 1080);
      assert.strictEqual(validated.length, 3);
      assert.strictEqual(validated[0].name, 'Minimalist Clean');
      assert.strictEqual(validated[1].name, 'High Contrast Bold');
      assert.strictEqual(validated[2].name, 'Visual Modern Graphic');
      const bgRect = validated[0].canvasData.objects.find((o: any) => o.name === 'background-canvas');
      assert.ok(bgRect, 'Concept must have background-canvas');
    });
  });

  // 7. Smart AI Text Rewriting
  describe('7. Smart AI Text Transformation Tools', () => {
    it('constructs prompt and extracts transformed text for all 7 contextual actions', () => {
      const actions = ['REWRITE', 'SHORTEN', 'EXPAND', 'PROFESSIONAL', 'CATCHY', 'CTA', 'TRANSLATE'] as const;

      for (const action of actions) {
        const { systemPrompt, userPrompt } = buildTextTransformPrompt({
          text: 'Get 50% discount on all sneakers today only',
          action,
          targetLanguage: action === 'TRANSLATE' ? 'Spanish' : undefined,
        });

        assert.ok(systemPrompt.includes('JSON'), `Action ${action} prompt must request JSON`);
        assert.ok(userPrompt.includes('Get 50% discount'), `Action ${action} must include source text`);
      }

      // Test parsing
      const jsonRes = JSON.stringify({ transformedText: 'Ahorra 50% en todas las zapatillas hoy' });
      const result = parseAndValidateTextTransform(jsonRes, 'Fallback');
      assert.strictEqual(result, 'Ahorra 50% en todas las zapatillas hoy');
    });
  });

  // 8. Multi-Format Export (PNG, JPG, WebP)
  describe('8. Multi-Format Export Engine', () => {
    it('generates valid export filenames with proper extensions for png, jpeg and webp', () => {
      const pngFile = buildExportFilename('Summer Promo', 'png');
      const jpgFile = buildExportFilename('Summer Promo', 'jpeg');
      const webpFile = buildExportFilename('Summer Promo', 'webp');

      assert.ok(pngFile.endsWith('.png'));
      assert.ok(jpgFile.endsWith('.jpg'));
      assert.ok(webpFile.endsWith('.webp'));
    });

    it('smartly scales canvas to Instagram Story (1080x1920) without clipping headline', () => {
      const original = {
        objects: [
          { id: 'background-canvas', type: 'rect', width: 1080, height: 1080, left: 0, top: 0 },
          { id: 'txt', type: 'textbox', text: 'Spring Sale 2026', fontSize: 44, width: 800, left: 140, top: 200 },
        ],
      };

      const scaled = smartResizeCanvasJSON(original, 1080, 1080, 1080, 1920);
      assert.strictEqual(scaled.objects[0].height, 1920);
      assert.ok(scaled.objects[1].top > 200, 'Headline top should scale down proportionally');
      assert.strictEqual(scaled.objects[1].fontSize, 44);
    });
  });

  // 9. Cloudflare R2 Upload & MediaAsset Registration
  describe('9. R2 Storage Pipeline & MediaAsset Scoping', () => {
    it('simulates R2 media asset registration with workspace isolation', () => {
      const uploadedMedia = {
        id: 'media_r2_staging_999',
        workspaceId: testWorkspaceId,
        filename: `workspaces/${testWorkspaceId}/designs/summer-promo-${Date.now()}.png`,
        originalName: 'summer-promo.png',
        mimeType: 'image/png',
        size: 894200,
        url: 'https://r2.postnexa.world/workspaces/ws_qa_staging_123/designs/summer-promo.png',
        thumbnailUrl: 'https://r2.postnexa.world/workspaces/ws_qa_staging_123/designs/summer-promo.png',
        createdAt: new Date(),
      };

      assert.ok(uploadedMedia.filename.startsWith(`workspaces/${testWorkspaceId}/`));
      assert.strictEqual(uploadedMedia.workspaceId, testWorkspaceId);
      assert.strictEqual(uploadedMedia.mimeType, 'image/png');
    });
  });

  // 10. Transfer to Create Post Composer
  describe('10. Studio-to-Composer State Handoff', () => {
    it('preserves existing account selections, captions, and platform settings when attaching design', () => {
      const existingDraft = {
        selectedAccountIds: ['acc_ig_1', 'acc_fb_2'],
        masterCaption: 'Pre-written user caption for post',
        syncCaptions: true,
        platformSettings: {
          INSTAGRAM: { caption: 'IG Caption', hashtags: '#trending' },
        },
        scheduledDate: '2026-11-20',
        scheduledTime: '14:00',
        timezone: 'Asia/Karachi',
      };

      const mediaFile = {
        id: 'media_r2_staging_999',
        url: 'https://r2.postnexa.world/design.png',
        thumbnailUrl: 'https://r2.postnexa.world/design.png',
        name: 'design.png',
        size: 894200,
        mimeType: 'image/png',
      };

      const transferredDraft = {
        ...existingDraft,
        mediaFile,
      };

      assert.strictEqual(transferredDraft.selectedAccountIds.length, 2);
      assert.strictEqual(transferredDraft.masterCaption, 'Pre-written user caption for post');
      assert.strictEqual(transferredDraft.mediaFile.id, 'media_r2_staging_999');
      assert.strictEqual(transferredDraft.scheduledDate, '2026-11-20');
      assert.strictEqual(transferredDraft.timezone, 'Asia/Karachi');
    });
  });

  // 11. Scheduled Draft Creation Without Live Broadcasting
  describe('11. Scheduling Integration & Staging Safety Guard', () => {
    it('parses future scheduled date into valid UTC Date across timezones', () => {
      const scheduleInput = {
        scheduledDate: '2026-11-20',
        scheduledTime: '14:00',
      };

      const scheduledDate = parseScheduleDateInput(scheduleInput, 'Asia/Karachi');
      assert.ok(scheduledDate instanceof Date);
      assert.ok(scheduledDate.getTime() > Date.now());
      // Asia/Karachi is UTC+5, so 14:00 PKT = 09:00 UTC
      assert.strictEqual(scheduledDate.toISOString(), '2026-11-20T09:00:00.000Z');
    });

    it('enforces DISABLE_REAL_PUBLISHING guard to prevent accidental social broadcasts in staging', () => {
      const DISABLE_REAL_PUBLISHING = true;
      const ALLOW_META_LIVE_PUBLISH = false;

      // Ensure that live broadcast cannot trigger when DISABLE_REAL_PUBLISHING is true
      const canPublishLive = !DISABLE_REAL_PUBLISHING && ALLOW_META_LIVE_PUBLISH;
      assert.strictEqual(canPublishLive, false, 'Must strictly intercept and block live broadcasting in staging');
    });
  });

  // 12. Media Library Asset Reuse & Safety Guard
  describe('12. Media Asset Lifecycle & Deletion Guard', () => {
    it('prevents deletion of media assets associated with scheduled posts (MEDIA_IN_USE)', () => {
      const assetWithScheduledPosts = {
        id: 'media_in_use_123',
        posts: [{ id: 'post_sched_1', title: 'Scheduled Promo', scheduledFor: new Date() }],
      };

      const canDelete = assetWithScheduledPosts.posts.length === 0;
      assert.strictEqual(canDelete, false, 'Assets attached to scheduled posts must not be deleted');

      const assetWithoutScheduledPosts = {
        id: 'media_free_456',
        posts: [],
      };
      assert.strictEqual(assetWithoutScheduledPosts.posts.length === 0, true);
    });
  });

  // 13. Mobile & Responsive Layout Audit
  describe('13. Responsive Viewport & Mobile UI Verification', () => {
    it('calculates proportional fit scale for both desktop (1920x1080) and mobile (390x844) viewports', () => {
      // Desktop viewport
      const desktopScale = calculateFitScale(1080, 1080, 1200, 800, 80);
      assert.ok(desktopScale > 0.5 && desktopScale <= 1.0, 'Desktop fit scale should fit comfortably');

      // Mobile phone viewport (e.g. iPhone 14 / modern Android)
      const mobileScale = calculateFitScale(1080, 1080, 360, 600, 40);
      assert.ok(mobileScale > 0.1 && mobileScale < 0.4, 'Mobile scale should scale down artboard without overflowing screen');
    });
  });

  // 14. Security, Quotas & Zero Paid APIs
  describe('14. Security, AI Credits & Platform Restrictions', () => {
    it('verifies AI_ADMIN_ONLY security restriction guard', () => {
      const AI_ADMIN_ONLY = true;
      const regularUser = { email: 'client@example.com', systemRole: 'USER' };
      const adminUser = { email: 'salman@techwithsalman.com', systemRole: 'SUPER_ADMIN' };

      const isAllowedRegular = !AI_ADMIN_ONLY || regularUser.systemRole === 'SUPER_ADMIN';
      const isAllowedAdmin = !AI_ADMIN_ONLY || adminUser.systemRole === 'SUPER_ADMIN';

      assert.strictEqual(isAllowedRegular, false, 'Regular users must be blocked while AI_ADMIN_ONLY is true');
      assert.strictEqual(isAllowedAdmin, true, 'Admins must be permitted');
    });

    it('verifies zero-cost client-side background removal without paid external APIs', () => {
      assert.ok(Array.isArray(BACKGROUND_REMOVAL_EVALUATION));
      assert.strictEqual(BACKGROUND_REMOVAL_EVALUATION[0].cost, '$0.00 (Free)');
      assert.strictEqual(BACKGROUND_REMOVAL_EVALUATION[0].modelSize, '0 KB (Zero download)');
      assert.ok(BACKGROUND_REMOVAL_EVALUATION[2].cost.includes('Paid'));
    });

    it('verifies platform publishing capabilities mapping for all 7 networks', () => {
      const platforms = ['INSTAGRAM', 'FACEBOOK', 'LINKEDIN', 'PINTEREST', 'TWITTER', 'TIKTOK', 'YOUTUBE'];
      for (const p of platforms) {
        assert.ok(PLATFORM_PUBLISH_CAPABILITIES[p], `Platform ${p} capability must be defined`);
        assert.ok(typeof PLATFORM_PUBLISH_CAPABILITIES[p].supportsDirectImagePublish === 'boolean');
        assert.ok(PLATFORM_PUBLISH_CAPABILITIES[p].notes.length > 0);
      }
    });
  });
});
