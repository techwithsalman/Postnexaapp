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

  // 5. Canvas Rendering & Apply Concept Integrity
  describe('5. Canvas Rendering & Apply Concept Integrity', () => {
    const rawAiOutput = JSON.stringify({
      concepts: [
        {
          id: 'concept-1',
          name: 'Black & Gold Luxury',
          description: 'High converting luxury agency post.',
          canvasData: {
            background: '#0F172A',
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
                top: 160,
                width: 920,
                text: 'Exclusive VIP Digital Marketing',
                fontSize: 60,
                fontWeight: '800',
                fontFamily: 'Montserrat',
                fill: '#FFFFFF',
                role: 'heading',
              },
              {
                type: 'textbox',
                left: 80,
                top: 260,
                width: 920,
                text: 'We scale luxury brands with proven ROI',
                fontSize: 24,
                fontFamily: 'Inter',
                fill: '#94A3B8',
                role: 'body',
              },
            ],
          },
        },
        {
          id: 'concept-2',
          name: 'Clean Card Minimal',
          description: 'Structured card layout for digital agency.',
          canvasData: {
            background: '#FAF7F2',
            objects: [
              {
                type: 'textbox',
                left: 100,
                top: 200,
                width: 880,
                text: 'Scale Your Agency Faster',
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
          name: 'High Impact Editorial',
          description: 'Bold editorial typography.',
          canvasData: {
            background: '#18181B',
            objects: [
              {
                type: 'textbox',
                left: 60,
                top: 120,
                width: 960,
                text: 'The Future of Digital Growth',
                fontSize: 64,
                fontFamily: 'Inter',
                fill: '#F16A21',
                role: 'heading',
              },
            ],
          },
        },
      ],
    });

    it('ensures all 3 generated concepts have valid background, objects, and styles array', () => {
      const concepts = parseAndValidateDesignConcepts(rawAiOutput, 1080, 1080);
      assert.strictEqual(concepts.length, 3);

      concepts.forEach((concept, idx) => {
        assert.ok(concept.id, `Concept ${idx} must have an ID`);
        assert.ok(concept.name, `Concept ${idx} must have a name`);
        assert.ok(concept.canvasData, `Concept ${idx} must have canvasData`);
        assert.ok(concept.canvasData.background, `Concept ${idx} must have background`);
        assert.ok(concept.canvasData.backgroundColor, `Concept ${idx} must have backgroundColor`);
        assert.ok(Array.isArray(concept.canvasData.objects), `Concept ${idx} must have objects array`);
        assert.ok(concept.canvasData.objects.length >= 2, `Concept ${idx} must have at least 2 objects`);

        // Check background-canvas rect
        const bgRect = concept.canvasData.objects[0];
        assert.strictEqual(bgRect.type, 'rect');
        assert.strictEqual(bgRect.name, 'background-canvas');
        assert.strictEqual(bgRect.selectable, false);
        assert.strictEqual(bgRect.fill, concept.canvasData.background);

        // Check textboxes: MUST have styles array to prevent Fabric stylesToArray crash
        const textboxes = concept.canvasData.objects.filter((o) => o.type === 'textbox');
        assert.ok(textboxes.length >= 1, `Concept ${idx} must contain at least 1 textbox`);
        textboxes.forEach((tb) => {
          assert.ok(Array.isArray(tb.styles), 'Textbox must have an initialized styles array');
          assert.ok(tb.text && tb.text.length > 0, 'Textbox must have non-empty text');
          assert.ok(tb.fontSize >= 14 && tb.fontSize <= 120, 'Font size must be in safe range');
          assert.ok(tb.fill, 'Textbox must have fill color');
        });
      });
    });

    it('simulates Fabric.js canvas loading and serialization without stylesToArray crash', () => {
      const concepts = parseAndValidateDesignConcepts(rawAiOutput, 1080, 1080);

      concepts.forEach((concept) => {
        // Test that serialized data can be round-tripped through JSON stringify/parse
        const serialized = JSON.stringify(concept.canvasData);
        const parsed = JSON.parse(serialized);

        assert.strictEqual(parsed.version, '5.3.0');
        assert.strictEqual(parsed.background, concept.canvasData.background);
        assert.strictEqual(parsed.objects.length, concept.canvasData.objects.length);

        parsed.objects.forEach((obj: any) => {
          if (obj.type === 'textbox') {
            assert.ok(Array.isArray(obj.styles), 'Styles must be array after serialization');
          }
        });
      });
    });

    it('verifies saving concept and reopening preserves the applied design', () => {
      const concepts = parseAndValidateDesignConcepts(rawAiOutput, 1080, 1080);
      const chosenConcept = concepts[0];

      // Simulate applying concept: autosave payload to project canvasData
      const savedCanvasDataString = JSON.stringify(chosenConcept.canvasData);

      // Simulate reopening project: loadProject parses canvasData
      const reopenedData = JSON.parse(savedCanvasDataString);

      assert.strictEqual(reopenedData.background, '#0F172A');
      assert.strictEqual(reopenedData.backgroundColor, '#0F172A');
      assert.strictEqual(reopenedData.objects.length, chosenConcept.canvasData.objects.length);

      const bgObject = reopenedData.objects.find((o: any) => o.name === 'background-canvas');
      assert.ok(bgObject);
      assert.strictEqual(bgObject.fill, '#0F172A');

      const headlineObj = reopenedData.objects.find((o: any) => o.role === 'heading');
      assert.ok(headlineObj);
      assert.strictEqual(headlineObj.text, 'Exclusive VIP Digital Marketing');
      assert.ok(Array.isArray(headlineObj.styles));
    });
  });
});
