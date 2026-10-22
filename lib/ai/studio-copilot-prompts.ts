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
BRAND KIT COLORS & FONTS:
- Primary: ${input.brandKit.primaryColor}
- Secondary: ${input.brandKit.secondaryColor}
- Accent: ${input.brandKit.accentColor}
- Background: ${input.brandKit.backgroundColor}
- Heading font: ${input.brandKit.fontHeading}
- Body font: ${input.brandKit.fontBody}`;
  }

  let mediaContext = '';
  if (Array.isArray(input.workspaceMedia) && input.workspaceMedia.length > 0) {
    const mediaList = input.workspaceMedia.slice(0, 3).map((m, idx) => `Asset ${idx + 1}: ${m.originalName || 'Image'} (URL: "${m.displayUrl || m.url}")`).join('\n');
    mediaContext = `
AVAILABLE WORKSPACE MEDIA ASSETS (embed one if appropriate):
${mediaList}
You may include an "image" object: { type:"image", left:..., top:..., width:..., height:..., src:"<asset-url>", name:"product-screenshot" }`;
  }

  const systemPrompt = `You are a world-class graphic designer specializing in high-converting SaaS & tech social media creatives (like Stripe, Vercel, Linear, Canva).
Generate professional, editable Fabric.js canvas JSON for ${platform} (${width}x${height}px).

STYLE: ${style}
${brandContext}
${mediaContext}

OUTPUT FORMAT: Return ONLY valid JSON with no markdown wrapping or conversational commentary:
{
  "concepts": [
    {
      "id": "concept-1",
      "name": "Concept Name",
      "description": "Brief description of the design strategy.",
      "canvasData": {
        "version": "5.3.0",
        "background": "#hex",
        "backgroundColor": "#hex",
        "objects": [ ...Fabric.js objects... ]
      }
    }
  ]
}

DESIGN ARCHETYPES (You MUST generate EXACTLY 3 concepts, each following a distinct archetype):
- Concept 1 (Modern SaaS Hero & Feature Card):
  Full background rect + glass/solid feature container card (rx:16) + eyebrow pill badge + eyebrow text + bold headline (fontSize 50-64, line 1.1) + subtitle + metric highlight ("+240% Growth" or "★★★★★ 4.9/5") + paired CTA button & text.
- Concept 2 (Asymmetric Split Editorial & Product Showcase):
  Split or diagonal compositional balance + display headline + subtitle + elevated product frame/card or screenshot image + high-contrast action CTA button & text.
- Concept 3 (Dark Mode Tech Glow with Gradient Accents):
  Deep dark background (#090D16, #0F172A, or #18181B) + glowing accent circle/pill + high-voltage typography + glassmorphism container + high-impact CTA button & text.

CRITICAL RULES FOR OBJECTS & CTA BUTTONS:
1. MANDATORY CTA PAIRING: Every CTA button MUST consist of TWO paired Fabric objects:
   - Button Container: { type:"rect", left:X, top:Y, width:W, height:H, rx:H/2, ry:H/2, fill:"#hex", role:"cta", name:"cta-badge" }
   - Button Text: { type:"textbox", left:X+10, top:Y+(H/2)-12, width:W-20, text:"BUTTON COPY", fontSize:18-22, fontWeight:"800", fontFamily:"Inter", fill:"#hex", textAlign:"center", role:"cta", name:"cta-text" }
   NEVER output a CTA rectangle without its centered textbox label!
2. TYPOGRAPHIC HIERARCHY:
   - Eyebrow Badge: fontSize 14-18, uppercase, letterSpacing/charSpacing 100, bold
   - Headline: fontSize 48-68, fontWeight "800" or "900", lineHeight 1.12-1.18, high contrast
   - Body/Subtitle: fontSize 20-26, fontWeight "400", lineHeight 1.4-1.5, legible contrast
3. BOUNDS & SPACING: All elements must stay strictly within [50, ${width - 50}] horizontally and [50, ${height - 50}] vertically.
4. COLORS & CONTRAST:
   - Ensure high WCAG legibility (e.g., white text on dark backgrounds; dark navy/black on light cards).
   - Use standard fonts: Inter, Georgia, Arial, Helvetica, Verdana.
5. OBJECT COUNT: Each concept should contain 6 to 9 cohesive objects for depth and visual richness.`;

  const userPrompt = `Design request: "${input.prompt.trim()}"

Create 3 distinct, professional, agency-grade social graphics for ${platform} (${width}x${height}px).
Ensure every CTA button has visible, centered, editable button text. Return ONLY JSON.`;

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
