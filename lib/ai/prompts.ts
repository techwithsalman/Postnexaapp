import { CaptionLengthType, GenerateCaptionsInput, PLATFORM_LIMITS } from './types';

export function getLengthConstraints(
  platform: string,
  lengthType: CaptionLengthType
): { min: number; max: number; description: string } {
  if (platform === 'X') {
    switch (lengthType) {
      case 'SHORT':
        return {
          min: 50,
          max: 120,
          description: 'SHORT (50–120 characters, excluding hashtags): 1–2 punchy hook sentences, ultra-concise for fast feeds.',
        };
      case 'MEDIUM':
        return {
          min: 120,
          max: 190,
          description: 'MEDIUM (120–190 characters, excluding hashtags): Engaging hook + key message + concise call to action.',
        };
      case 'LONG':
        return {
          min: 190,
          max: 240,
          description: 'LONG (190–240 characters, excluding hashtags): Strong opening hook + key details + call to action (must stay under 280 characters total including hashtags).',
        };
    }
  }

  if (platform === 'PINTEREST') {
    switch (lengthType) {
      case 'SHORT':
        return {
          min: 50,
          max: 150,
          description: 'SHORT (50–150 characters, excluding hashtags): Catchy hook, 1–2 sentences, quick inspirational idea.',
        };
      case 'MEDIUM':
        return {
          min: 150,
          max: 300,
          description: 'MEDIUM (150–300 characters, excluding hashtags): Informative description + key message + call to action.',
        };
      case 'LONG':
        return {
          min: 300,
          max: 450,
          description: 'LONG (300–450 characters, excluding hashtags): Rich keyword-dense guide/story, key details and call to action (under 500 characters total).',
        };
    }
  }

  switch (lengthType) {
    case 'SHORT':
      return {
        min: 50,
        max: 150,
        description: 'SHORT (50–150 characters, excluding hashtags): Catchy hook, 1–2 sentences, suitable for quick social media posts.',
      };
    case 'MEDIUM':
      return {
        min: 150,
        max: 400,
        description: 'MEDIUM (150–400 characters, excluding hashtags): Engaging introduction, key message and call to action.',
      };
    case 'LONG':
      return {
        min: 400,
        max: 900,
        description: 'LONG (400–900 characters, excluding hashtags): Strong opening hook, storytelling, key details and call to action.',
      };
  }
}

export function buildCaptionPrompt(input: GenerateCaptionsInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const platform = input.platform || 'INSTAGRAM';
  const limits = PLATFORM_LIMITS[platform] || { captionMax: 2000, recommendedHashtags: 10 };
  const targetHashtags = input.hashtagCount || limits.recommendedHashtags;
  const isRegenerateSingle = Boolean(input.targetLength);

  const toneGuidelines: Record<string, string> = {
    PROFESSIONAL: 'Authoritative, polished, corporate, thought-leadership tone suitable for industry leaders.',
    CASUAL: 'Relaxed, friendly, everyday conversational tone like speaking to a close peer.',
    FRIENDLY: 'Warm, welcoming, empathetic, and community-building.',
    EDUCATIONAL: 'Informative, insightful, structured with actionable advice, key takeaways, or tips.',
    VIRAL: 'High-energy, attention-grabbing hook in the first 3-5 words, emotionally resonant, curiosity-inducing.',
    FUNNY: 'Humorous, witty, clever, playful, and entertaining with lighthearted observational humor.',
    SALES: 'Persuasive, value-focused, benefit-driven with urgency and a strong compelling call-to-action.',
  };

  const platformGuidelines: Record<string, string> = {
    TIKTOK: 'Hook viewer within first 3 words. Fast-paced, authentic creator voice. Encourage comments/shares.',
    INSTAGRAM: 'Engaging first line before truncation fold. Aesthetic line breaks. Visual storytelling. Community engagement question.',
    FACEBOOK: 'Conversational, relatable, story-driven, encouraging replies and shares.',
    YOUTUBE: 'Search-engine optimized, clear topic overview, encouraging subscriptions, likes, and comments.',
    LINKEDIN: 'Strong hook, structured with short paragraphs/bullet points, professional takeaway, industry conversation starter.',
    X: `STRICT CONSTRAINT: Must be ultra-concise. Total caption + hashtags MUST BE under ${limits.captionMax} characters! Sharp, punchy, engaging.`,
    PINTEREST: 'Keyword-rich, inspirational, instructional, guiding the pinner to save or take action.',
  };

  const languageInstructions: Record<string, string> = {
    ENGLISH: 'Write in natural, modern, engaging English.',
    URDU: 'IMPORTANT: Write fully in standard Urdu script (اردو). Use idiomatic, grammatically correct, and culturally resonant Urdu phrasing.',
    SPANISH: 'Write in natural, fluent Spanish (Español).',
    ARABIC: 'Write in standard fluent Arabic (العربية).',
    FRENCH: 'Write in natural, fluent French (Français).',
    GERMAN: 'Write in natural, fluent German (Deutsch).',
  };

  const shortConstraint = getLengthConstraints(platform, 'SHORT');
  const mediumConstraint = getLengthConstraints(platform, 'MEDIUM');
  const longConstraint = getLengthConstraints(platform, 'LONG');

  const systemPrompt = `You are PostNexa AI, an elite social media copywriter and growth strategist specializing in viral organic social media content.
Your task is to generate ${isRegenerateSingle ? 'exactly 1 high-performing caption variation tailored specifically to the requested length' : 'exactly 3 distinct, high-performing caption variations with three distinct lengths: SHORT, MEDIUM, and LONG'} for a post.

CRITICAL RULES:
1. Deliver ONLY a valid, parseable JSON object matching the requested schema. No markdown backticks, no explanations, no prefix or suffix text.
2. Character Limits for ${platform}: Maximum ${limits.captionMax} total characters including hashtags. Never exceed this limit!
3. Length Requirements (strictly exclude hashtags when calculating caption characters):
${
  isRegenerateSingle && input.targetLength
    ? `   - ${getLengthConstraints(platform, input.targetLength).description}`
    : `   - Option 1 (SHORT): ${shortConstraint.description}
   - Option 2 (MEDIUM): ${mediumConstraint.description}
   - Option 3 (LONG): ${longConstraint.description}`
}
4. Quality & Distinctiveness:
   - All variations must be meaningfully different in hook, narrative structure, angle, and depth.
   - Avoid invented product claims, fake discounts, or unsupported promises. Ground copy strictly in the provided topic.
   - Keep hashtags completely separate from the caption. Return hashtags ONLY in the "hashtags" array, NEVER inside the "caption" text.
5. Hashtags: Provide ${targetHashtags} highly relevant hashtags for each variation. Every hashtag MUST start with '#' and contain NO spaces or punctuation.
6. Language: ${languageInstructions[input.language] || languageInstructions.ENGLISH}
7. Emojis: ${input.includeEmojis ? 'Include contextually appropriate, tasteful emojis.' : 'Do NOT include any emojis.'}
8. Call to Action: ${input.includeCallToAction ? 'Include a clear, natural call to action.' : 'Do not include explicit call to action.'}`;

  const userPrompt = `Generate ${isRegenerateSingle ? '1' : '3'} social media caption variation${isRegenerateSingle ? '' : 's'} for:
- Platform: ${platform}
- Tone: ${input.tone} (${toneGuidelines[input.tone] || ''})
- Platform Style Guide: ${platformGuidelines[platform] || ''}
- Core Topic: ${input.topic}
${input.description ? `- Additional Details / Context: ${input.description}` : ''}
- Target Hashtag Count: ${targetHashtags}
${isRegenerateSingle && input.targetLength ? `- Required Length Tier: ${input.targetLength} (${getLengthConstraints(platform, input.targetLength).description})` : '- Required Length Tiers: Option 1 (SHORT), Option 2 (MEDIUM), Option 3 (LONG)'}

JSON Response Structure:
{
  "variations": [
    {
      "lengthType": "${isRegenerateSingle && input.targetLength ? input.targetLength : 'SHORT'}",
      "headline": "Short hook or title (optional)",
      "caption": "The complete formatted caption text without hashtags",
      "hashtags": ["#tag1", "#tag2", "#tag3"],
      "callToAction": "Optional call to action phrase"
    }
  ]
}`;

  return { systemPrompt, userPrompt };
}
