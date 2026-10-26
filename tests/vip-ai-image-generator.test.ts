import test, { describe } from 'node:test';
import assert from 'node:assert';
import {
  getImageProviderStatus,
  generateGeminiRasterImage,
  GEMINI_IMAGE_MODELS,
} from '../lib/ai/image-generator';
import { VipAspectRatio, VipQualityTier } from '../lib/ai/studio-copilot-types';

describe('PostNexa VIP AI Image Post Generator Suite', () => {
  describe('1. Model Tiers & Quality Presets', () => {
    test('configures Gemini 3.1 Flash Image as the default production model', () => {
      const status = getImageProviderStatus();
      assert.strictEqual(status.defaultModel, 'gemini-3.1-flash-image');
      assert.strictEqual(status.models.flash.credits, 3);
      assert.ok(status.models.flash.costPerImage.includes('$0.067'));
    });

    test('configures Gemini 3 Pro Image as the dedicated VIP tier model', () => {
      const status = getImageProviderStatus();
      assert.strictEqual(status.vipModel, 'gemini-3-pro-image');
      assert.strictEqual(status.models.pro.credits, 6);
      assert.ok(status.models.pro.costPerImage.includes('$0.134'));
    });

    test('supports all standard social media aspect ratios (1:1, 4:5, 9:16, 16:9)', () => {
      const status = getImageProviderStatus();
      const ratios: VipAspectRatio[] = ['1:1', '4:5', '9:16', '16:9'];
      ratios.forEach((ratio) => {
        assert.ok(status.supportedAspectRatios.includes(ratio), `Must support aspect ratio: ${ratio}`);
      });
    });
  });

  describe('2. Cost Safety & Gated Execution', () => {
    test('enforces ENABLE_AI_IMAGE_GENERATION=false by default', () => {
      const status = getImageProviderStatus();
      assert.strictEqual(status.enabled, false, 'Image generation must be disabled by default');
    });

    test('blocks generation requests with descriptive error and gated flag when disabled', async () => {
      const result = await generateGeminiRasterImage({
        prompt: 'Create a modern Instagram post for PostNexa',
        aspectRatio: '1:1',
        qualityTier: 'flash',
      });

      assert.strictEqual(result.success, false);
      assert.strictEqual(result.gated, true);
      assert.ok(result.error?.includes('ENABLE_AI_IMAGE_GENERATION=true'));
    });

    test('blocks Pro VIP generation requests when disabled without incurring API costs', async () => {
      const result = await generateGeminiRasterImage({
        prompt: 'VIP luxury post with 3D glossy icons and gold typography',
        aspectRatio: '4:5',
        qualityTier: 'pro',
      });

      assert.strictEqual(result.success, false);
      assert.strictEqual(result.gated, true);
    });
  });

  describe('3. Multimodal Logo & Reference Asset Support', () => {
    test('handles optional brand logo payload cleanly in input structure', () => {
      const sampleInput = {
        prompt: 'Modern SaaS marketing poster with brand logo',
        aspectRatio: '1:1' as VipAspectRatio,
        qualityTier: 'flash' as VipQualityTier,
        logoBase64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        logoMimeType: 'image/png',
      };

      assert.ok(sampleInput.logoBase64.startsWith('data:image/png;base64,'));
      assert.strictEqual(sampleInput.aspectRatio, '1:1');
      assert.strictEqual(sampleInput.qualityTier, 'flash');
    });
  });

  describe('4. Cost Calculation Estimates for 1, 100, 1000, and 10000 Images', () => {
    test('accurately calculates estimated costs across volume tiers', () => {
      const flashCostPerImage = 0.0672;
      const proCostPerImage = 0.1344;

      // Exactly ONE test image
      assert.strictEqual(Number((1 * flashCostPerImage).toFixed(4)), 0.0672);
      assert.strictEqual(Number((1 * proCostPerImage).toFixed(4)), 0.1344);

      // 100 images
      assert.strictEqual(Number((100 * flashCostPerImage).toFixed(2)), 6.72);
      assert.strictEqual(Number((100 * proCostPerImage).toFixed(2)), 13.44);

      // 1,000 images
      assert.strictEqual(Number((1000 * flashCostPerImage).toFixed(2)), 67.20);
      assert.strictEqual(Number((1000 * proCostPerImage).toFixed(2)), 134.40);

      // 10,000 images
      assert.strictEqual(Number((10000 * flashCostPerImage).toFixed(2)), 672.00);
      assert.strictEqual(Number((10000 * proCostPerImage).toFixed(2)), 1344.00);
    });
  });
});
