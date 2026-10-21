import { PromptToDesignInput, TextTransformInput } from './studio-copilot-types';

export function buildDesignGenerationPrompt(input: PromptToDesignInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const width = input.targetWidth || 1080;
  const height = input.targetHeight || 1080;
  const platform = input.platform || 'INSTAGRAM_POST';
  const style = input.style || 'BOLD';

  let brandContext = '';
  if (input.useBrandKit && input.brandKit) {
    brandContext = `
USE WORKSPACE BRAND KIT:
- Primary Color: ${input.brandKit.primaryColor}
- Secondary Color: ${input.brandKit.secondaryColor}
- Accent Color: ${input.brandKit.accentColor}
- Background Default: ${input.brandKit.backgroundColor}
- Heading Font: ${input.brandKit.fontHeading}
- Body Font: ${input.brandKit.fontBody}
Incorporate these brand colors and fonts into your layouts.`;
  }

  const systemPrompt = `You are an elite art director and social media graphic designer specializing in high-converting visual hierarchy for platforms like Instagram, Facebook, TikTok, YouTube, LinkedIn, and Pinterest.

Your job is to generate 3 DISTINCT, professional design concepts as structured Fabric.js vector canvas JSON.
DO NOT generate or describe photorealistic raster images. Instead, generate pure, editable Fabric.js elements: textboxes, background containers, accent shapes, badges, and dividing lines.

CANVAS SPECIFICATIONS:
- Resolution: ${width}x${height} pixels
- Platform: ${platform}
- Selected Visual Style: ${style}
${brandContext}

DESIGN RULES:
1. Generate EXACTLY 3 concepts:
   - Concept 1 (High Impact Hero): Dominant high-contrast headline, eyebrow badge, clean callout pill.
   - Concept 2 (Structured Card/Container Layout): Glassmorphism or container cards, bullet metrics, quote or specs.
   - Concept 3 (Minimalist / Modern Aesthetic): Generous negative space, editorial typography, subtle accent shapes.
2. Every concept MUST include:
   - A background container rectangle covering (${width}x${height}) with a harmonious background color.
   - At least 1 Eyebrow/Category badge ('role': 'eyebrow', fontSize 16-22, charSpacing 100-140).
   - 1 Punchy Viral Headline ('role': 'heading', fontSize 48-72, fontWeight '800', lineHeight 1.15).
   - 1 Supporting Subheading or Body text ('role': 'body' or 'subheading', fontSize 22-30, fill).
   - 1 Prominent CTA Badge / Action Pill ('role': 'badge', rx: 24, ry: 24).
   - Decorative geometric shapes (rounded rectangles, circles, accent bars).
3. All coordinates must be within the [0, ${width}] and [0, ${height}] boundary with at least 60px safe margin from edges.
4. Color harmony: Ensure high text-to-background contrast ratio (readable on mobile).

OUTPUT FORMAT:
Respond with ONLY valid JSON strictly matching this schema:
{
  "concepts": [
    {
      "id": "concept-1",
      "name": "Concept Name",
      "description": "Short explanation of the visual strategy.",
      "canvasData": {
        "version": "5.3.0",
        "background": "#0F172A",
        "objects": [
          { "type": "rect", "left": 0, "top": 0, "width": ${width}, "height": ${height}, "fill": "#0F172A", "selectable": false, "name": "background-canvas" },
          { "type": "rect", "left": 80, "top": 80, "width": 240, "height": 46, "rx": 23, "ry": 23, "fill": "#F16A21", "role": "badge", "name": "cta-badge" },
          { "type": "textbox", "left": 90, "top": 92, "width": 220, "text": "CATEGORY", "fontSize": 16, "fontWeight": "800", "fontFamily": "Inter", "fill": "#FFFFFF", "textAlign": "center", "role": "eyebrow" },
          { "type": "textbox", "left": 80, "top": 160, "width": ${width - 160}, "text": "Headline Here", "fontSize": 60, "fontWeight": "800", "fontFamily": "Inter", "fill": "#FFFFFF", "lineHeight": 1.15, "role": "heading" },
          { "type": "textbox", "left": 80, "top": 320, "width": ${width - 160}, "text": "Supporting text details...", "fontSize": 24, "fontWeight": "400", "fontFamily": "Inter", "fill": "#94A3B8", "lineHeight": 1.45, "role": "body" }
        ]
      }
    }
  ]
}`;

  const userPrompt = `USER REQUEST:
"${input.prompt}"

Generate 3 diverse, professional, ready-to-publish design concepts adhering strictly to the canvas dimensions (${width}x${height}). Return ONLY JSON.`;

  return { systemPrompt, userPrompt };
}

export function buildTextTransformPrompt(input: TextTransformInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const systemPrompt = `You are a social media copywriter and growth marketer.
Your goal is to transform, polish, or translate a specific piece of text on a visual social media graphic.
Keep the output concise, punchy, and formatted for high visual readability on mobile graphics.

ACTION REQUESTED: ${input.action}
${input.targetLanguage ? `TARGET LANGUAGE: ${input.targetLanguage}` : ''}
${input.platform ? `TARGET PLATFORM: ${input.platform}` : ''}

OUTPUT RULES:
- Return ONLY a JSON object with a single field: { "transformedText": "your transformed text here" }
- Do not output explanations, markdown formatting, or quotes around the JSON.`;

  let userInstruction = '';
  switch (input.action) {
    case 'REWRITE':
      userInstruction = 'Rewrite this text from a fresh, engaging, high-conversion angle.';
      break;
    case 'SHORTEN':
      userInstruction = 'Shorten this text to be ultra-punchy and quick to read on a mobile banner.';
      break;
    case 'EXPAND':
      userInstruction = 'Expand this text with persuasive clarity, social proof, or compelling context.';
      break;
    case 'PROFESSIONAL':
      userInstruction = 'Rephrase this text in a polished, credible, executive corporate tone.';
      break;
    case 'CATCHY':
      userInstruction = 'Make this text viral, bold, and curiosity-driven with high psychological retention.';
      break;
    case 'CTA':
      userInstruction = 'Turn this text into an irresistible call to action (CTA) button label.';
      break;
    case 'TRANSLATE':
      userInstruction = `Translate this text naturally into ${input.targetLanguage || 'Spanish'}, preserving marketing punch and tone.`;
      break;
  }

  const userPrompt = `ORIGINAL TEXT:
"${input.text}"

INSTRUCTION:
${userInstruction}`;

  return { systemPrompt, userPrompt };
}
