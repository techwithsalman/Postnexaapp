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
BRAND KIT (apply these):
- Primary: ${input.brandKit.primaryColor}
- Secondary: ${input.brandKit.secondaryColor}
- Accent: ${input.brandKit.accentColor}
- Background: ${input.brandKit.backgroundColor}
- Heading font: ${input.brandKit.fontHeading}
- Body font: ${input.brandKit.fontBody}`;
  }

  // NOTE: Keep system prompt concise — verbose embedded JSON schema examples
  // dramatically increase prompt token length and push Gemini free-tier latency
  // over Cloudflare's 30-second request timeout, causing HTTP 524 errors.
  const systemPrompt = `You are an expert social media graphic designer generating editable Fabric.js canvas JSON.

CANVAS: ${width}x${height}px | Platform: ${platform} | Style: ${style}${brandContext}

OUTPUT: Respond with ONLY valid JSON (no markdown, no explanation):
{
  "concepts": [
    {
      "id": "concept-1",
      "name": "string",
      "description": "string (one sentence)",
      "canvasData": {
        "version": "5.3.0",
        "background": "#hex",
        "objects": [ ...Fabric.js objects... ]
      }
    }
  ]
}

RULES FOR EACH CONCEPT (generate exactly 3, each visually distinct):
- Include 5 to 7 Fabric.js objects only. Do NOT exceed 7 objects per concept.
- Required objects (use these exact types/fields):
  1. rect — full-canvas background: left:0, top:0, width:${width}, height:${height}, selectable:false, name:"background-canvas"
  2. rect — eyebrow badge: rx:20, ry:20, role:"badge", name:"eyebrow-badge"
  3. textbox — eyebrow label: fontSize:18, fontWeight:"700", role:"eyebrow", name:"eyebrow-text"
  4. textbox — headline: fontSize:52–68, fontWeight:"800", lineHeight:1.15, role:"heading", name:"headline"
  5. textbox — body/subheading: fontSize:22–28, fontWeight:"400", lineHeight:1.4, role:"body", name:"body-text"
  Optional (add 1–2 max):
  6. rect or circle — decorative accent shape
  7. rect — CTA badge with rx:24, ry:24, role:"cta"
- All coordinates inside [60, ${width - 60}] horizontally and [60, ${height - 60}] vertically.
- Each concept MUST use a clearly different color palette and layout arrangement. Generate EXACTLY 3 concepts total.
- Only use standard web-safe font families: Inter, Georgia, Arial, Helvetica, Verdana.
- All "fill" values must be valid CSS hex colors.
- Do NOT include image objects, filters, shadows, gradients, or clipPath.`;

  const userPrompt = `Design request: "${input.prompt.trim()}"

Generate 3 distinct professional design concepts for ${platform} (${width}x${height}px). Return ONLY JSON.`;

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
