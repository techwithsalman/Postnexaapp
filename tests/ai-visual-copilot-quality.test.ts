import test, { describe } from 'node:test';
import assert from 'node:assert';
import {
  parseAndValidateDesignConcepts,
  extractCtaCopyFromPrompt,
  isColorDark,
} from '../lib/ai/studio-copilot-validator';
import { buildDesignGenerationPrompt, hasMediaAssetIntent } from '../lib/ai/studio-copilot-prompts';
import {
  getImageProviderStatus,
  generateAiImage,
  generateGeminiRasterImage,
  GEMINI_IMAGE_MODELS,
} from '../lib/ai/image-generator';

describe('AI Visual Copilot — Design Quality & CTA Upgrade Suite', () => {
  describe('1. CTA Text Extraction & Integrity Synthesis', () => {
    test('extracts custom CTA button copy from user prompts', () => {
      const p1 = 'Create a modern Instagram post. Add a Get Started Today button. Clean professional design';
      assert.strictEqual(extractCtaCopyFromPrompt(p1), 'Get Started Today');

      const p2 = 'Design a luxury banner with a "Claim Your Free Trial" button';
      assert.strictEqual(extractCtaCopyFromPrompt(p2), 'Claim Your Free Trial');

      const p3 = 'Promo post with button: Start Exploring Now';
      assert.strictEqual(extractCtaCopyFromPrompt(p3), 'Start Exploring Now');

      const p4 = 'Generic announcement post without button request';
      assert.strictEqual(extractCtaCopyFromPrompt(p4), 'Get Started Today');
    });

    test('automatically synthesizes centered editable textbox when CTA rect has no text', () => {
      const rawAiWithEmptyCta = JSON.stringify({
        concepts: [
          {
            id: 'c-test-1',
            name: 'Hero Tech',
            description: 'SaaS layout with empty CTA rect.',
            canvasData: {
              background: '#0F172A',
              objects: [
                {
                  type: 'textbox',
                  left: 80,
                  top: 140,
                  width: 800,
                  text: 'Grow Your Brand with PostNexa',
                  fontSize: 54,
                  role: 'heading',
                },
                // Intentionally emit an empty CTA rectangle (the exact production bug reported)
                {
                  type: 'rect',
                  left: 80,
                  top: 450,
                  width: 280,
                  height: 60,
                  rx: 30,
                  ry: 30,
                  fill: '#F16A21',
                  role: 'cta',
                  name: 'cta-badge',
                },
              ],
            },
          },
        ],
      });

      const userPrompt = 'Create an Instagram post. Headline: Grow Your Brand with PostNexa. Add a Get Started Today button.';
      const validated = parseAndValidateDesignConcepts(rawAiWithEmptyCta, 1080, 1080, userPrompt);
      const objects = validated[0].canvasData.objects;

      // Find CTA shape and CTA text
      const ctaRect = objects.find((o) => o.type === 'rect' && o.role === 'cta');
      const ctaText = objects.find((o) => o.type === 'textbox' && o.role === 'cta');

      assert.ok(ctaRect, 'CTA rectangle must exist');
      assert.ok(ctaText, 'CTA textbox must be synthesized and present');
      assert.strictEqual(ctaText.text, 'Get Started Today', 'Synthesized text must match user prompt');
      assert.strictEqual(ctaText.textAlign, 'center');
      assert.strictEqual(ctaText.fill, '#FFFFFF', 'Text must have high contrast on orange button');

      // Verify centering
      assert.strictEqual(ctaText.left, ctaRect.left + 10);
      assert.ok(ctaText.top >= ctaRect.top && ctaText.top <= ctaRect.top + ctaRect.height);
    });

    test('synthesizes both CTA button shape and text if prompt requested button but AI forgot it completely', () => {
      const rawAiWithoutAnyCta = JSON.stringify({
        concepts: [
          {
            id: 'c-test-2',
            name: 'Minimal Card',
            description: 'No CTA at all.',
            canvasData: {
              background: '#0A0E1A',
              objects: [
                {
                  type: 'textbox',
                  left: 80,
                  top: 140,
                  width: 800,
                  text: 'Grow Your Brand with PostNexa',
                  fontSize: 54,
                  role: 'heading',
                },
              ],
            },
          },
        ],
      });

      const userPrompt = 'Add a Get Started Today button';
      const validated = parseAndValidateDesignConcepts(rawAiWithoutAnyCta, 1080, 1080, userPrompt);
      const objects = validated[0].canvasData.objects;

      const ctaRect = objects.find((o) => o.type === 'rect' && o.role === 'cta');
      const ctaText = objects.find((o) => o.type === 'textbox' && o.role === 'cta');

      assert.ok(ctaRect, 'Should synthesize missing CTA rect');
      assert.ok(ctaText, 'Should synthesize missing CTA text');
      assert.strictEqual(ctaText.text, 'Get Started Today');
    });

    test('enforces prominent CTA button dimensions and large font size on 1080x1080 canvases', () => {
      const rawAiWithSmallCta = JSON.stringify({
        concepts: [
          {
            id: 'c-test-cta-scale',
            name: 'Hero Tech',
            description: 'SaaS layout with small CTA button.',
            canvasData: {
              background: '#0F172A',
              objects: [
                {
                  type: 'textbox',
                  left: 80,
                  top: 140,
                  width: 800,
                  text: 'Grow Your Brand with PostNexa',
                  role: 'heading',
                },
                {
                  type: 'rect',
                  left: 80,
                  top: 500,
                  width: 200,
                  height: 50,
                  fill: '#F16A21',
                  role: 'cta',
                  name: 'cta-badge',
                },
              ],
            },
          },
        ],
      });

      const validated = parseAndValidateDesignConcepts(rawAiWithSmallCta, 1080, 1080, 'Add a Get Started Today button');
      const objects = validated[0].canvasData.objects;
      const ctaRect = objects.find((o) => o.type === 'rect' && o.role === 'cta');
      const ctaText = objects.find((o) => o.type === 'textbox' && o.role === 'cta');

      assert.ok(ctaRect, 'CTA rect must exist');
      assert.ok(ctaText, 'CTA text must exist');
      assert.ok(ctaRect.height >= 72, `CTA button height ${ctaRect.height} must be >= 72px for high impact`);
      assert.ok(ctaRect.width >= 360, `CTA button width ${ctaRect.width} must be >= 360px for prominent touch target`);
      assert.ok(ctaText.fontSize >= 24, `CTA text font size ${ctaText.fontSize} must be >= 24px for mobile readability`);
    });
  });

  describe('2. Contrast Calculation & Bounds Clamping', () => {
    test('correctly evaluates light vs dark color luminance', () => {
      assert.strictEqual(isColorDark('#000000'), true);
      assert.strictEqual(isColorDark('#0F172A'), true);
      assert.strictEqual(isColorDark('#1E3A8A'), true);
      assert.strictEqual(isColorDark('#F16A21'), true); // Orange is perceived dark enough for white text
      assert.strictEqual(isColorDark('#FFFFFF'), false);
      assert.strictEqual(isColorDark('#FFCE38'), false); // Bright yellow is light, requires dark text
      assert.strictEqual(isColorDark('#F8FAFC'), false);
    });

    test('scales headline typography to >= 74px on 1080x1080 artboards for bold readability', () => {
      const rawAiWithSmallHeadline = JSON.stringify({
        concepts: [
          {
            id: 'c-test-headline-scale',
            name: 'Hero Tech',
            description: 'SaaS layout with 50px headline.',
            canvasData: {
              background: '#0F172A',
              objects: [
                {
                  type: 'textbox',
                  left: 80,
                  top: 140,
                  width: 800,
                  text: 'Grow Your Brand with PostNexa',
                  fontSize: 50,
                  role: 'heading',
                  name: 'headline',
                },
              ],
            },
          },
        ],
      });

      const validated = parseAndValidateDesignConcepts(rawAiWithSmallHeadline, 1080, 1080);
      const headline = validated[0].canvasData.objects.find((o) => o.role === 'heading');
      assert.ok(headline, 'Headline must exist');
      assert.ok(headline.fontSize >= 74, `Headline font size ${headline.fontSize} must be >= 74px on 1080x1080 canvas`);
    });

    test('clamps out-of-bounds coordinates to maintain 40px safe margin', () => {
      const rawWithOverflow = JSON.stringify({
        concepts: [
          {
            id: 'c-test-3',
            name: 'Overflow Test',
            description: 'Testing bounds clamping.',
            canvasData: {
              background: '#FFFFFF',
              objects: [
                {
                  type: 'textbox',
                  left: -100, // Should be clamped to >= 40
                  top: 1500, // Should be clamped to <= 1080 - 60
                  width: 2000, // Should be clamped to fit artboard
                  text: 'Boundary Clamped Text',
                },
              ],
            },
          },
        ],
      });

      const validated = parseAndValidateDesignConcepts(rawWithOverflow, 1080, 1080);
      const textObj = validated[0].canvasData.objects.find((o) => o.text === 'Boundary Clamped Text');

      assert.ok(textObj);
      assert.ok(textObj.left >= 40, `left ${textObj.left} should be >= 40`);
      assert.ok(textObj.top <= 1080 - 60, `top ${textObj.top} should be <= 1020`);
      assert.ok(textObj.left + textObj.width <= 1080, `Right edge should not exceed 1080`);
    });
  });

  describe('3. Real Media Library & Screenshot Ingestion', () => {
    test('sanitizes and preserves image objects with resolved media proxy URLs', () => {
      const rawWithImage = JSON.stringify({
        concepts: [
          {
            id: 'c-test-4',
            name: 'Product Mockup Concept',
            description: 'Layout with real product screenshot.',
            canvasData: {
              background: '#0F172A',
              objects: [
                {
                  type: 'image',
                  left: 100,
                  top: 300,
                  width: 500,
                  height: 400,
                  src: 'workspaces/workspace123/videos/screenshot.png',
                },
                {
                  type: 'textbox',
                  left: 100,
                  top: 100,
                  text: 'Product Dashboard Feature',
                  role: 'heading',
                },
              ],
            },
          },
        ],
      });

      const validated = parseAndValidateDesignConcepts(rawWithImage, 1080, 1080);
      const imageObj = validated[0].canvasData.objects.find((o) => o.type === 'image');

      assert.ok(imageObj, 'Image object must be preserved');
      assert.strictEqual(
        imageObj.src,
        '/api/media/workspaces/workspace123/videos/screenshot.png',
        'Should route relative R2 key through /api/media proxy'
      );
      assert.strictEqual(imageObj.crossOrigin, 'anonymous');
    });

    test('embeds workspace media items into the system prompt when provided', () => {
      const promptData = buildDesignGenerationPrompt({
        prompt: 'Modern SaaS post with screenshot',
        targetWidth: 1080,
        targetHeight: 1080,
        workspaceMedia: [
          {
            id: 'media-1',
            url: 'https://app.postnexa.world/api/media/workspaces/ws1/videos/shot.png',
            originalName: 'PostNexa Dashboard Screenshot.png',
          },
        ],
      });

      assert.ok(
        promptData.systemPrompt.includes('PostNexa Dashboard Screenshot.png'),
        'System prompt must reference available workspace media'
      );
      assert.ok(
        promptData.systemPrompt.includes('WORKSPACE MEDIA ASSETS'),
        'System prompt must include media section'
      );
    });

    test('strictly filters media assets based on prompt intent', () => {
      // General marketing prompt should NOT trigger media injection
      const generalPrompt = 'Create a modern Instagram post for PostNexa using orange, white and dark navy colors. Headline: Grow Your Brand with PostNexa. Add a Get Started Today button. Clean professional design.';
      assert.strictEqual(hasMediaAssetIntent(generalPrompt), false, 'General marketing prompt must not trigger media injection');

      // Prompts with explicit asset keywords should trigger media inclusion
      assert.strictEqual(hasMediaAssetIntent('Include our product screenshot'), true);
      assert.strictEqual(hasMediaAssetIntent('Place our logo in the top right'), true);
      assert.strictEqual(hasMediaAssetIntent('Add photo of the dashboard app mockup'), true);
      assert.strictEqual(hasMediaAssetIntent('Design with uploaded image'), true);
    });
  });

  describe('4. Three Distinct Archetypes Enforcement', () => {
    test('system prompt explicitly mandates 3 distinct architectural archetypes', () => {
      const promptData = buildDesignGenerationPrompt({
        prompt: 'Create 3 distinct concepts for PostNexa',
        targetWidth: 1080,
        targetHeight: 1080,
      });

      assert.ok(
        promptData.systemPrompt.includes('Concept 1 (SaaS Command Center & Analytics Showcase — Hero Dark)'),
        'Must specify Archetype 1'
      );
      assert.ok(
        promptData.systemPrompt.includes('Concept 2 (Multi-Platform Matrix & Feature Authority — Split Editorial Light)'),
        'Must specify Archetype 2'
      );
      assert.ok(
        promptData.systemPrompt.includes('Concept 3 (Dark Mode Tech Glow & Live Stat Cockpit — High-Voltage Dark)'),
        'Must specify Archetype 3'
      );
      assert.ok(
        promptData.systemPrompt.includes('MANDATORY PROMINENT CTA PAIRING'),
        'Must mandate paired CTA button container and label'
      );
    });
  });

  describe('5. VIP AI Image Generation Tiers, Gating & Safety', () => {
    test('returns accurate Gemini image provider configuration and pricing tiers', () => {
      const status = getImageProviderStatus();
      assert.strictEqual(status.provider, 'Google Gemini Image API');
      assert.strictEqual(status.defaultModel, GEMINI_IMAGE_MODELS.FLASH);
      assert.strictEqual(status.vipModel, GEMINI_IMAGE_MODELS.PRO);
      assert.ok(status.models.flash.costPerImage.includes('$0.067'));
      assert.ok(status.models.pro.costPerImage.includes('$0.134'));
      assert.strictEqual(status.models.flash.credits, 3);
      assert.strictEqual(status.models.pro.credits, 6);
      assert.deepStrictEqual(status.supportedAspectRatios, ['1:1', '4:5', '9:16', '16:9']);
    });

    test('strictly blocks paid Gemini image generation when ENABLE_AI_IMAGE_GENERATION is false', async () => {
      const result = await generateGeminiRasterImage({
        prompt: 'Modern Instagram marketing poster for PostNexa',
        aspectRatio: '1:1',
        qualityTier: 'flash',
      });
      assert.strictEqual(result.success, false);
      assert.strictEqual(result.gated, true);
      assert.ok(result.error?.includes('ENABLE_AI_IMAGE_GENERATION=true'));
    });

    test('strictly blocks legacy generation when ENABLE_AI_IMAGE_GENERATION is false', async () => {
      const result = await generateAiImage({ prompt: 'A futuristic holographic SaaS dashboard' });
      assert.strictEqual(result.success, false);
      assert.ok(result.error?.includes('ENABLE_AI_IMAGE_GENERATION=true'));
    });
  });
});
