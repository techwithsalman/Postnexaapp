import { PromptToDesignInput, TextTransformInput } from './studio-copilot-types';

/**
 * Regex detecting user intent to embed workspace images, screenshots, or logos
 */
export const ASSET_INTENT_REGEX = /\b(screenshot|image|photo|upload|picture|logo|avatar|asset|mockup|my image|my logo|our logo|app screenshot)\b/i;

/**
 * Returns true if the user's prompt explicitly requests an uploaded asset or screenshot
 */
export function hasMediaAssetIntent(prompt?: string): boolean {
  if (!prompt || typeof prompt !== 'string') return false;
  return ASSET_INTENT_REGEX.test(prompt);
}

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
    const mediaList = input.workspaceMedia
      .map((m, idx) => `Asset ${idx + 1}: ${m.originalName || 'Image'} (URL: "${m.displayUrl || m.url}")`)
      .join('\n');
    mediaContext = `
RELEVANT WORKSPACE MEDIA ASSETS (ONLY embed if directly requested or semantically relevant to the user prompt):
${mediaList}
You may include an "image" object: { type:"image", left:..., top:..., width:..., height:..., src:"<asset-url>", name:"product-screenshot" }
NEVER embed an image if it is irrelevant to the prompt (e.g. do not insert conference or event crowd photos for a SaaS software ad). If no asset is relevant, create rich editable vector UI mockups instead.`;
  } else {
    mediaContext = `
NO RELEVANT WORKSPACE IMAGES AVAILABLE:
Do NOT output an "image" object with placeholder URLs. Instead, craft rich, professional, editable SaaS interface mockups and vector illustrations directly using Fabric.js shapes (rectangles, rounded pills, analytics bars, stat badges).`;
  }

  const systemPrompt = `You are an elite Silicon Valley visual designer and creative director specializing in high-converting SaaS & tech social media graphics (like Notion, Linear, Stripe, Buffer, Sprout Social).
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

- Concept 1 (SaaS Command Center & Analytics Showcase — Hero Dark):
  A commanding dark SaaS cockpit utilizing the full 1080x1080 canvas.
  - Background: Deep navy (#070B14 or #0A0F1D)
  - Eyebrow Badge: Pill rect + text ("POSTNEXA // SOCIAL OS", fontSize: 16-18, charSpacing: 140, bold)
  - Massive Headline: (fontSize 74-84, fontWeight "800" or "900", lineHeight 1.1, white #FFFFFF)
  - Subtitle: (fontSize 26-30, fontWeight "400", lineHeight 1.4, #94A3B8)
  - Rich SaaS Dashboard UI Mockup:
    - Main Window Card: (width 920-960, height 360-420, rx: 20, fill: "#111827", stroke: "#1F2937", strokeWidth: 2)
    - Window Control Dots: 3 circles (radius 5, fills: #EF4444, #F59E0B, #10B981) in top left
    - Post Schedule Pill: ("● Scheduled • Today at 5:00 PM • Instagram & TikTok", fontSize 16-18, fill: #38BDF8)
    - Analytics Growth Bars: 4-5 vertical bar rects of varying heights showing upward growth + stat badge ("+340% REACH", gold/yellow #FFCE38)
  - High-Impact Primary CTA: Pill (width 380-440, height 74-82, rx: 37-41, fill: "#F16A21") + centered text ("Get Started Today →", fontSize 24-26, fontWeight "800", white)

- Concept 2 (Multi-Platform Matrix & Feature Authority — Split Editorial Light):
  A crisp, high-contrast editorial layout on light background with deep navy typography.
  - Background: Ultra-clean light (#F8FAFC)
  - Category Badge: Orange pill ("NEW RELEASE", fontSize 16, bold, white)
  - Massive Display Headline: (fontSize 78-86, fontWeight "900", lineHeight 1.12, dark navy #0F172A)
  - Value Subtitle: (fontSize 26-32, fontWeight "400", lineHeight 1.42, #475569)
  - Social Platform Matrix Showcase:
    - Deep Navy Mockup Card: (width 940-960, height 340-380, rx: 20, fill: "#0F172A")
    - Platform Channel Badges: ("⚡ 10x Publishing Speed  •  🎯 Smart Automation  •  📈 Growth Analytics", fontSize 22-26, fill: "#38BDF8")
    - Social Proof Rating Pill: ("★★★★★  4.9 / 5.0  •  Trusted by 10,000+ Creators", fontSize 18-20, fill: "#FFCE38")
  - Heavy Action CTA Button: Pill (width 380-420, height 74-82, rx: 37-41, fill: "#0F172A") + centered text ("Get Started Today →", fontSize 24-26, fontWeight "800", white)

- Concept 3 (Dark Mode Tech Glow & Live Stat Cockpit — High-Voltage Dark):
  Futuristic obsidian aesthetic with warm orange radial glow and live impression metrics.
  - Background: Obsidian black (#050811 or #080B14)
  - Ambient Glow Accent: Circle in upper-right (radius 90-120, fill: "#F16A21", opacity: 0.15)
  - Category Tag: ("AI VISUAL COPILOT // 2026", fontSize: 16-18, charSpacing: 140, bold, #F16A21)
  - Bold Commanding Headline: (fontSize 76-86, fontWeight "900", lineHeight 1.1, white #FFFFFF)
  - Subtitle: (fontSize 26-30, fontWeight "400", lineHeight 1.45, #CBD5E1)
  - Glassmorphic Feature Cockpit:
    - Container Card: (width 920-960, height 340-380, rx: 24, fill: "#0C1322", stroke: "#1D283A", strokeWidth: 2)
    - 3 Feature Highlight Checkmarks: ("✓ Real-time Cross-Platform Sync   ✓ Multi-Account Auto Scheduling   ✓ 1-Click Brand Themes", fontSize 20-24, fill: "#F16A21")
    - Live Metric Pill: ("● LIVE METRICS: +14.8k Organic Reach This Week", fontSize 16-18, fill: "#10B981")
  - Glowing High-Voltage CTA: Pill (width 380-440, height 76-84, rx: 38-42, fill: "#F16A21") + centered text ("Get Started Today →", fontSize 24-28, fontWeight "800", white)

CRITICAL RULES FOR PROPORTIONS & CTA BUTTONS:
1. MANDATORY PROMINENT CTA PAIRING:
   - Button Container: { type:"rect", left:X, top:Y, width:380-440, height:74-84, rx:37-42, ry:37-42, fill:"#hex", role:"cta", name:"cta-badge" }
   - Button Text: { type:"textbox", left:X+10, top:Y+22, width:360-420, text:"Get Started Today →", fontSize:24-28, fontWeight:"800", fontFamily:"Inter", fill:"#FFFFFF", textAlign:"center", role:"cta", name:"cta-text" }
   NEVER emit an empty button rectangle! The button MUST be large, prominent, and contain centered bold text!
2. PROPORTIONATE TYPOGRAPHY:
   - Headlines MUST be large and legible on mobile: fontSize 74-86 px! NEVER make headlines smaller than 70px on a 1080x1080 canvas!
   - Subtitles: fontSize 26-32 px!
   - Badges: fontSize 16-20 px!
3. BOUNDS & CANVAS COVERAGE:
   - Elements must utilize the canvas effectively: horizontal width of containers should be 900-980 px (margins 50-90 px).
   - Do NOT crowd everything into a tiny box in the center; balance top, middle showcase, and bottom CTA vertically across the 1080px height.
4. WCAG CONTRAST:
   - Dark backgrounds (#070B14, #0F172A) MUST use pure white text (#FFFFFF) for headlines and light slate (#94A3B8, #CBD5E1) for body.
   - Orange CTA buttons (#F16A21) MUST use pure white text (#FFFFFF).`;

  const userPrompt = `Design request: "${input.prompt.trim()}"

Create 3 distinct, professional, agency-grade social graphics for ${platform} (${width}x${height}px).
Requirements:
1. Large, readable headlines (fontSize 74-86).
2. Prominent, large CTA button (height 74-84, width 380-440) with visible centered bold text ("Get Started Today →").
3. Distinct SaaS product mockups and vector UI elements (window controls, scheduling queue, analytics bars).
4. Return ONLY JSON.`;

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
