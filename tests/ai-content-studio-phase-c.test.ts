import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  buildDesignGenerationPrompt,
  buildTextTransformPrompt,
} from '../lib/ai/studio-copilot-prompts';
import {
  parseAndValidateDesignConcepts,
  parseAndValidateTextTransform,
} from '../lib/ai/studio-copilot-validator';
import { BACKGROUND_REMOVAL_EVALUATION } from '../lib/studio/background-removal';
import { PromptToDesignInput, TextTransformInput } from '../lib/ai/studio-copilot-types';

describe('AI Content Studio — Phase C Visual Copilot Suite', () => {
  // 1. Prompt-to-Design Prompt Builder & Brand Kit Integration
  describe('1. Prompt-to-Design Prompt Construction', () => {
    it('builds system and user prompts with target resolution and visual style', () => {
      const input: PromptToDesignInput = {
        prompt: 'Create a luxury real estate launch post with gold accents',
        platform: 'INSTAGRAM_POST',
        style: 'LUXURY',
        targetWidth: 1080,
        targetHeight: 1080,
      };

      const { systemPrompt, userPrompt } = buildDesignGenerationPrompt(input);

      assert.ok(systemPrompt.includes('1080x1080'), 'Must include resolution');
      assert.ok(systemPrompt.includes('LUXURY'), 'Must include selected style');
      assert.ok(systemPrompt.includes('EXACTLY 3 concepts'), 'Must instruct model to generate 3 concepts');
      assert.ok(userPrompt.includes('luxury real estate launch'), 'User prompt must contain query');
    });

    it('injects workspace brand kit colors and fonts when useBrandKit is true', () => {
      const input: PromptToDesignInput = {
        prompt: 'Modern SaaS feature announcement',
        platform: 'INSTAGRAM_STORY',
        style: 'DARK_TECH',
        useBrandKit: true,
        brandKit: {
          primaryColor: '#F16A21',
          secondaryColor: '#1E293B',
          accentColor: '#FFCE38',
          backgroundColor: '#0F172A',
          fontHeading: 'Montserrat',
          fontBody: 'Inter',
        },
        targetWidth: 1080,
        targetHeight: 1920,
      };

      const { systemPrompt } = buildDesignGenerationPrompt(input);

      assert.ok(systemPrompt.includes('#F16A21'), 'Must include brand primary color');
      assert.ok(systemPrompt.includes('#1E293B'), 'Must include brand secondary color');
      assert.ok(systemPrompt.includes('Montserrat'), 'Must include brand heading font');
      assert.ok(systemPrompt.includes('Inter'), 'Must include brand body font');
    });
  });

  // 2. Three Distinct Design Concepts Parser & Schema Validation
  describe('2. Design Concepts Parser & Schema Sanitization', () => {
    it('parses valid JSON containing 3 distinct design concepts', () => {
      const rawJson = JSON.stringify({
        concepts: [
          {
            id: 'concept-1',
            name: 'Midnight Gold',
            description: 'Dramatic black and gold contrast layout.',
            canvasData: {
              version: '5.3.0',
              background: '#000000',
              objects: [
                {
                  type: 'rect',
                  left: 80,
                  top: 80,
                  width: 240,
                  height: 48,
                  rx: 24,
                  fill: '#D4AF37',
                  role: 'badge',
                },
                {
                  type: 'textbox',
                  left: 80,
                  top: 180,
                  width: 920,
                  text: 'Exclusive VIP Access',
                  fontSize: 64,
                  fontWeight: '800',
                  fontFamily: 'Montserrat',
                  fill: '#FFFFFF',
                  role: 'heading',
                },
              ],
            },
          },
          {
            id: 'concept-2',
            name: 'Clean Editorial',
            description: 'Refined serif typography with structured card container.',
            canvasData: {
              version: '5.3.0',
              background: '#FAF7F2',
              objects: [
                {
                  type: 'textbox',
                  left: 100,
                  top: 200,
                  width: 880,
                  text: 'Simplicity is the Ultimate Sophistication',
                  fontSize: 52,
                  fontFamily: 'Playfair Display',
                  fill: '#1C1917',
                  role: 'heading',
                },
              ],
            },
          },
          {
            id: 'concept-3',
            name: 'Modern Split Grid',
            description: 'High conversion multi-panel promo layout.',
            canvasData: {
              version: '5.3.0',
              background: '#1E293B',
              objects: [
                {
                  type: 'rect',
                  left: 60,
                  top: 60,
                  width: 960,
                  height: 960,
                  fill: '#0F172A',
                },
                {
                  type: 'textbox',
                  left: 120,
                  top: 140,
                  width: 840,
                  text: 'Scale Your Agency Faster',
                  fontSize: 58,
                  fill: '#38BDF8',
                  role: 'heading',
                },
              ],
            },
          },
        ],
      });

      const concepts = parseAndValidateDesignConcepts(rawJson, 1080, 1080);

      assert.strictEqual(concepts.length, 3);
      assert.strictEqual(concepts[0].name, 'Midnight Gold');
      assert.strictEqual(concepts[0].canvasData.background, '#000000');
      assert.strictEqual(concepts[1].name, 'Clean Editorial');
      assert.strictEqual(concepts[2].name, 'Modern Split Grid');

      // Verify each concept has a background container rect
      concepts.forEach((c) => {
        const bgRect = c.canvasData.objects.find((o) => o.name === 'background-canvas');
        assert.ok(bgRect, `Concept ${c.id} must have background-canvas rect`);
        assert.strictEqual(bgRect.width, 1080);
        assert.strictEqual(bgRect.height, 1080);
      });
    });

    it('strips markdown code fences (```json ... ```) automatically', () => {
      const fenced = '```json\n{"concepts":[{"id":"c1","name":"Test","description":"desc","canvasData":{"background":"#FFFFFF","objects":[]}}]}\n```';
      const concepts = parseAndValidateDesignConcepts(fenced, 1080, 1080);

      assert.strictEqual(concepts.length, 1);
      assert.strictEqual(concepts[0].name, 'Test');
    });

    it('sanitizes coordinates and dimensions to prevent canvas boundary overflow', () => {
      const outOfBoundsJson = JSON.stringify({
        concepts: [
          {
            id: 'c1',
            name: 'Boundary Test',
            description: 'Coordinates test',
            canvasData: {
              background: '#111827',
              objects: [
                {
                  type: 'textbox',
                  left: 5000, // Out of bounds
                  top: -200, // Negative out of bounds
                  width: 3000,
                  fontSize: 400, // Oversized
                  text: 'Overflow text',
                },
              ],
            },
          },
        ],
      });

      const concepts = parseAndValidateDesignConcepts(outOfBoundsJson, 1080, 1080);
      const textObj = concepts[0].canvasData.objects.find((o) => o.type === 'textbox');

      assert.ok(textObj);
      assert.ok(textObj.left <= 1040, 'Left position must be clamped within canvas');
      assert.ok(textObj.top >= 0, 'Top position must not be negative');
      assert.ok(textObj.fontSize <= 120, 'Font size must be capped at 120px for safety');
    });

    it('throws descriptive error on invalid or empty AI response', () => {
      assert.throws(() => {
        parseAndValidateDesignConcepts('Sorry, I cannot fulfill this request.', 1080, 1080);
      }, /AI returned non-JSON response/);

      assert.throws(() => {
        parseAndValidateDesignConcepts('{"foo": "bar"}', 1080, 1080);
      }, /Malformed AI design concepts structure/);
    });
  });

  // 3. Smart AI Text Tools
  describe('3. Smart AI Text Tools', () => {
    it('constructs correct prompts for all 7 text actions', () => {
      const actions = [
        'REWRITE',
        'SHORTEN',
        'EXPAND',
        'PROFESSIONAL',
        'CATCHY',
        'CTA',
        'TRANSLATE',
      ] as const;

      actions.forEach((act) => {
        const input: TextTransformInput = {
          text: 'Supercharge your business with our AI suite today',
          action: act,
          targetLanguage: act === 'TRANSLATE' ? 'French' : undefined,
          platform: 'INSTAGRAM',
        };

        const { systemPrompt, userPrompt } = buildTextTransformPrompt(input);

        assert.ok(systemPrompt.includes(act));
        assert.ok(userPrompt.includes('Supercharge your business'));
        if (act === 'TRANSLATE') {
          assert.ok(userPrompt.includes('French'));
        }
      });
    });

    it('parses valid JSON text transform response', () => {
      const validOutput = '```json\n{"transformedText": "Scale 10X Faster With AI"}\n```';
      const result = parseAndValidateTextTransform(validOutput, 'Original');
      assert.strictEqual(result, 'Scale 10X Faster With AI');
    });

    it('falls back to raw text if model returns plain text without JSON', () => {
      const plainOutput = '"Unlock Explosive Organic Reach"';
      const result = parseAndValidateTextTransform(plainOutput, 'Original');
      assert.strictEqual(result, 'Unlock Explosive Organic Reach');
    });
  });

  // 4. Background Removal Engine Evaluation & Safe Client-Side Defaults
  describe('4. AI Background Removal Evaluation & Safety', () => {
    it('documents performance, model size, and costs across all methods', () => {
      assert.ok(BACKGROUND_REMOVAL_EVALUATION.length >= 3);

      const clientNative = BACKGROUND_REMOVAL_EVALUATION.find((e) =>
        e.method.includes('Browser Native')
      );
      assert.ok(clientNative);
      assert.strictEqual(clientNative?.modelSize, '0 KB (Zero download)');
      assert.ok(clientNative?.cost.includes('$0.00'));

      const cloudApi = BACKGROUND_REMOVAL_EVALUATION.find((e) =>
        e.method.includes('Commercial Cloud')
      );
      assert.ok(cloudApi);
      assert.ok(cloudApi?.cost.includes('Paid'));
      assert.ok(cloudApi?.limitations.includes('Not activated'));
    });
  });
});
