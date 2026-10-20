import { GenerateCaptionsInput, PLATFORM_LIMITS } from './types';

export function buildCaptionPrompt(input: GenerateCaptionsInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const platform = input.platform || 'INSTAGRAM';
  const limits = PLATFORM_LIMITS[platform] || { captionMax: 2000, recommendedHashtags: 10 };
  const targetHashtags = input.hashtagCount || limits.recommendedHashtags;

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

  const systemPrompt = `You are PostNexa AI, an elite social media copywriter and growth strategist specializing in viral organic social media content.
Your task is to generate exactly 3 distinct, high-performing caption variations with tailored hashtags for a post.

CRITICAL RULES:
1. Deliver ONLY a valid, parseable JSON object matching the requested schema. No markdown backticks, no explanations, no prefix or suffix text.
2. Character Limit for ${platform}: Maximum ${limits.captionMax} characters. Never exceed this limit!
3. Provide exactly 3 diverse variations:
   - Variation 1: Direct & punchy (concise hook).
   - Variation 2: Storytelling or descriptive approach.
   - Variation 3: Value/Engagement-driven (question or bold statement).
4. Hashtags: Provide ${targetHashtags} highly relevant hashtags for each variation. Every hashtag MUST start with '#' and contain NO spaces or punctuation.
5. Language: ${languageInstructions[input.language] || languageInstructions.ENGLISH}
6. Emojis: ${input.includeEmojis ? 'Include contextually appropriate, tasteful emojis.' : 'Do NOT include any emojis.'}
7. Call to Action: ${input.includeCallToAction ? 'Include a clear, natural call to action.' : 'Do not include explicit call to action.'}`;

  const userPrompt = `Generate 3 social media caption variations for:
- Platform: ${platform}
- Tone: ${input.tone} (${toneGuidelines[input.tone] || ''})
- Platform Style Guide: ${platformGuidelines[platform] || ''}
- Core Topic: ${input.topic}
${input.description ? `- Additional Details / Context: ${input.description}` : ''}
- Target Hashtag Count: ${targetHashtags}

JSON Response Structure:
{
  "variations": [
    {
      "headline": "Short hook or title (optional)",
      "caption": "The complete formatted caption text",
      "hashtags": ["#tag1", "#tag2", "#tag3"],
      "callToAction": "Optional call to action phrase"
    }
  ]
}`;

  return { systemPrompt, userPrompt };
}
