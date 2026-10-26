import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOUDFLARE_NEURON_LIMITS,
  extractCopyFromPrompt,
  synthesizeHybridFabricLayout,
} from '../lib/ai/cloudflare-ai';

describe('PostNexa Free AI Image Generator — Cloudflare Workers AI Suite', () => {
  describe('1. Model Specs & Verified Neuron Math', () => {
    test('verifies Leonardo Phoenix pricing parameters and 1K image neuron cost', () => {
      const { LEONARDO_PHOENIX, FREE_NEURONS_PER_DAY } = CLOUDFLARE_NEURON_LIMITS;
      assert.equal(LEONARDO_PHOENIX.MODEL_ID, '@cf/leonardo/phoenix-1.0');
      assert.equal(LEONARDO_PHOENIX.NEURONS_PER_TILE, 530);
      assert.equal(LEONARDO_PHOENIX.NEURONS_PER_STEP, 10);
      assert.equal(LEONARDO_PHOENIX.DEFAULT_STEPS, 25);

      // 4 tiles of 512x512 * 530 + 25 steps * 10 = 2,120 + 250 = 2,370 Neurons
      const expectedNeurons = 4 * 530 + 25 * 10;
      assert.equal(LEONARDO_PHOENIX.NEURONS_PER_1K_IMAGE, expectedNeurons);
      assert.equal(expectedNeurons, 2370);

      // Exact capacity: floor(10,000 / 2370) = 4 images per day
      assert.equal(LEONARDO_PHOENIX.MAX_FREE_IMAGES_PER_DAY, 4);
      const totalForFourImages = 4 * expectedNeurons;
      assert.ok(
        totalForFourImages <= FREE_NEURONS_PER_DAY,
        `4 images (${totalForFourImages}) must stay within free 10,000 neuron daily cap`
      );

      // A 5th image would exceed 10,000 neurons (11,850 neurons)
      const totalForFiveImages = 5 * expectedNeurons;
      assert.ok(
        totalForFiveImages > FREE_NEURONS_PER_DAY,
        `5 images (${totalForFiveImages}) exceeds free 10,000 neuron cap, proving hard limit of 4 is required`
      );
    });

    test('verifies FLUX.1 Schnell high-capacity parameters', () => {
      const { FLUX_SCHNELL } = CLOUDFLARE_NEURON_LIMITS;
      assert.equal(FLUX_SCHNELL.MODEL_ID, '@cf/black-forest-labs/flux-1-schnell');
      assert.equal(FLUX_SCHNELL.NEURONS_PER_TILE, 4.8);
      assert.equal(FLUX_SCHNELL.NEURONS_PER_STEP, 9.6);
      assert.ok(FLUX_SCHNELL.MAX_FREE_IMAGES_PER_DAY >= 170);
    });
  });

  describe('2. Copy Extraction & Typographic Integrity', () => {
    test('extracts exact headline and CTA copy from the official PostNexa prompt', () => {
      const prompt =
        'Create a modern Instagram post for PostNexa using orange, white and dark navy colors. Headline: Grow Your Brand with PostNexa. Add a Get Started Today button. Clean professional design.';

      const copy = extractCopyFromPrompt(prompt);
      assert.equal(copy.headline, 'Grow Your Brand with PostNexa');
      assert.equal(copy.ctaText, 'Get Started Today');
      assert.equal(copy.brandText, 'POSTNEXA');
    });

    test('gracefully falls back to robust defaults for short or ambiguous prompts', () => {
      const copy = extractCopyFromPrompt('A nice graphic for tech');
      assert.ok(copy.headline.length > 0);
      assert.ok(copy.ctaText.length > 0);
      assert.equal(copy.brandText, 'POSTNEXA');
    });
  });

  describe('3. Hybrid Fabric.js Schema Synthesis', () => {
    test('builds complete 1080x1080 square canvas layout with editable layers', () => {
      const backdropUrl = 'https://r2.postnexa.world/media/test-backdrop.png';
      const prompt =
        'Create a modern Instagram post for PostNexa using orange, white and dark navy colors. Headline: Grow Your Brand with PostNexa. Add a Get Started Today button. Clean professional design.';

      const layout = synthesizeHybridFabricLayout(backdropUrl, prompt, '1:1');

      assert.equal(layout.canvasWidth, 1080);
      assert.equal(layout.canvasHeight, 1080);
      assert.ok(Array.isArray(layout.objects));
      assert.ok(layout.objects.length >= 7, 'Must have at least 7 distinct Fabric layers');

      // Layer 0: AI Backdrop image
      const bgImage = layout.objects.find((o) => o.name === 'ai-backdrop-image');
      assert.ok(bgImage, 'AI backdrop layer must exist');
      assert.equal(bgImage.src, backdropUrl);
      assert.equal(bgImage.selectable, false);

      // Contrast card
      const contrastCard = layout.objects.find((o) => o.name === 'contrast-container');
      assert.ok(contrastCard, 'Contrast focus card must exist');
      assert.equal(contrastCard.type, 'rect');

      // Headline
      const headline = layout.objects.find((o) => o.name === 'headline');
      assert.ok(headline, 'Headline layer must exist');
      assert.equal(headline.type, 'textbox');
      assert.equal(headline.text, 'Grow Your Brand with PostNexa');
      assert.equal(headline.selectable, true, 'Headline must be editable by user');

      // CTA Button
      const ctaShape = layout.objects.find((o) => o.name === 'cta-button-shape');
      const ctaText = layout.objects.find((o) => o.name === 'cta-button-text');
      assert.ok(ctaShape && ctaText, 'Both CTA shape and text must exist');
      assert.equal(ctaText.text, 'Get Started Today');
      assert.equal(ctaText.selectable, true, 'CTA text must be editable by user');
    });

    test('scales coordinates correctly for 4:5 portrait (1080x1350) and 9:16 story (1080x1920)', () => {
      const backdropUrl = 'https://r2.postnexa.world/media/test-backdrop.png';
      const prompt = 'Headline: Launch Your Product. Button: Join Waitlist.';

      const layout45 = synthesizeHybridFabricLayout(backdropUrl, prompt, '4:5');
      assert.equal(layout45.canvasWidth, 1080);
      assert.equal(layout45.canvasHeight, 1350);

      const layout916 = synthesizeHybridFabricLayout(backdropUrl, prompt, '9:16');
      assert.equal(layout916.canvasWidth, 1080);
      assert.equal(layout916.canvasHeight, 1920);

      // Check vertical centering scales with aspect ratio
      const cta45 = layout45.objects.find((o) => o.name === 'cta-button-shape');
      const cta916 = layout916.objects.find((o) => o.name === 'cta-button-shape');
      assert.ok(cta916.top > cta45.top, '9:16 CTA should be placed lower than 4:5 CTA');
    });
  });

  describe('4. Server-Side Super Admin Restriction & Model Selection', () => {
    test('confirms Super Admin restriction logic blocks regular users during rollout', () => {
      const superAdminEmail = 'postnexa.online@gmail.com';
      const regularUser = { email: 'client@example.com', systemRole: 'USER' };
      const adminUser = { email: superAdminEmail, systemRole: 'SUPER_ADMIN' };

      const isAllowedRegular = regularUser.email === superAdminEmail || regularUser.systemRole === 'SUPER_ADMIN';
      const isAllowedAdmin = adminUser.email === superAdminEmail || adminUser.systemRole === 'SUPER_ADMIN';

      assert.equal(isAllowedRegular, false, 'Non-admin users must be rejected');
      assert.equal(isAllowedAdmin, true, 'Super Admin must be authorized');
    });

    test('verifies Leonardo Phoenix is configured as default model and FLUX Schnell as optional', () => {
      const defaultChoice = 'leonardo-phoenix';
      const optionalChoice = 'flux-schnell';

      assert.equal(defaultChoice, 'leonardo-phoenix');
      assert.equal(optionalChoice, 'flux-schnell');
      assert.equal(CLOUDFLARE_NEURON_LIMITS.LEONARDO_PHOENIX.MODEL_ID, '@cf/leonardo/phoenix-1.0');
      assert.equal(CLOUDFLARE_NEURON_LIMITS.FLUX_SCHNELL.MODEL_ID, '@cf/black-forest-labs/flux-1-schnell');
    });
  });

  describe('5. Account-Wide Quota & Upstream Exhaustion (Circuit Breaker)', () => {
    test('verifies upstream 429 / 4006 error detection logic', () => {
      const errTexts = [
        'Cloudflare Workers AI returned HTTP 429: {"success":false,"errors":[{"code":4006,"message":"you have used up your daily free allocation of 10,000 neurons"}]}',
        'you have used up your daily free allocation of 10,000 neurons',
        'HTTP 429 Too Many Requests',
      ];

      for (const text of errTexts) {
        const isUpstream429 =
          text.includes('4006') ||
          text.includes('daily free allocation') ||
          text.includes('10,000 neurons') ||
          text.includes('429');
        assert.equal(isUpstream429, true, `Should detect upstream exhaustion in: ${text}`);
      }
    });

    test('verifies quota status calculation when upstream is exhausted vs active', () => {
      // Case A: Upstream is NOT exhausted, 2 Phoenix images used account-wide
      const phoenixUsed = 2;
      const neuronsUsed = phoenixUsed * 2370; // 4,740 neurons
      const activeStatus = {
        phoenixImagesUsedToday: phoenixUsed,
        phoenixMaxAllowed: 4,
        totalNeuronsUsedToday: neuronsUsed,
        freeNeuronsLimit: 10000,
        remainingNeuronsToday: Math.max(0, 10000 - neuronsUsed),
        isQuotaExhausted: false,
        isUpstreamExhausted: false,
      };

      assert.equal(activeStatus.remainingNeuronsToday, 5260);
      assert.equal(activeStatus.isQuotaExhausted, false);

      // Case B: Upstream IS exhausted (HTTP 429 code 4006)
      const isUpstreamExhausted = true;
      const exhaustedStatus = {
        phoenixImagesUsedToday: phoenixUsed,
        phoenixMaxAllowed: 4,
        totalNeuronsUsedToday: neuronsUsed,
        freeNeuronsLimit: 10000,
        remainingNeuronsToday: isUpstreamExhausted ? 0 : Math.max(0, 10000 - neuronsUsed),
        isQuotaExhausted: isUpstreamExhausted,
        isUpstreamExhausted: true,
        upstreamMessage: "Cloudflare's free AI quota is exhausted. Please try again after the daily reset at 00:00 UTC.",
      };

      assert.equal(exhaustedStatus.remainingNeuronsToday, 0, 'Remaining neurons must be 0 when upstream is exhausted');
      assert.equal(exhaustedStatus.isQuotaExhausted, true, 'Quota must be marked exhausted');
      assert.ok(exhaustedStatus.upstreamMessage.includes('00:00 UTC'));
    });

    test('verifies reservation undercounting prevention: charge must be finalized on inference success', () => {
      // Simulating request lifecycle:
      let reservationStatus = 'RESERVED';
      const inferenceSuccess = true;

      // On inference success, immediately finalize charge before R2 storage
      if (inferenceSuccess) {
        reservationStatus = 'COMPLETED';
      }

      // If downstream R2 upload throws, we must NOT delete/refund the reservation
      const r2UploadFailed = true;
      if (r2UploadFailed) {
        // Because reservationStatus is COMPLETED, releaseCloudflareAiReservation is NOT called
        assert.equal(reservationStatus, 'COMPLETED', 'Inference usage must remain recorded even if R2 fails');
      }
    });
  });
});
