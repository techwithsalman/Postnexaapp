import { VideoAnalysisInput, VideoCaptionPlatform } from './types';
import { AiPlatform, PLATFORM_LIMITS } from '@/lib/ai/types';

export function buildVideoUnderstandingPrompt(input: VideoAnalysisInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const platform = input.platform || 'INSTAGRAM';
  const limits = PLATFORM_LIMITS[platform as AiPlatform] || { captionMax: 2200, recommendedHashtags: 5 };
  const meta = input.videoMetadata;

  const platformInstructions: Record<VideoCaptionPlatform, string> = {
    YOUTUBE: `TARGET PLATFORM: YouTube
- Title: Punchy, curiosity-inducing, clickable title under 100 characters optimized for high click-through rate.
- Description: Detailed overview summarizing what happens in the video, key takeaways, call to action (like & subscribe), and key topics.
- Caption: Engaging community teaser suitable for the YouTube Community tab or social sharing.
- Hashtags: 5–8 targeted hashtags relevant to the video topic.
- Keywords: 8–12 SEO search tags.`,

    INSTAGRAM: `TARGET PLATFORM: Instagram (Reels & Feed)
- Title: Short hook / headline line.
- Description: Context of the reel or post.
- Caption: High-engagement caption with a thumb-stopping first line (before the '...more' fold), clean line breaks, relatable visual storytelling, and an engaging question to drive comments.
- Hashtags: 8–15 niche and broad hashtags tailored to Instagram discovery.
- Keywords: 5–8 search keywords for the explore algorithm.`,

    TIKTOK: `TARGET PLATFORM: TikTok
- Title: Short viral hook phrase.
- Description: Concise video context.
- Caption: Creator-style, authentic, energetic caption with a hook in the first 3-5 words. Encourage stitches, duets, or comments. Keep total caption under 2,200 characters.
- Hashtags: 3–5 trending, highly relevant TikTok hashtags (e.g. #fyp, #trend + niche tags).
- Keywords: 5–8 algorithmic discovery keywords.`,

    FACEBOOK: `TARGET PLATFORM: Facebook (Reels & Page Posts)
- Title: Clear, conversational video title.
- Description: Contextual description of the video.
- Caption: Warm, conversational, story-driven caption encouraging shares, reactions, and community discussions.
- Hashtags: 3–5 relevant hashtags.
- Keywords: 5–8 topic keywords.`,

    LINKEDIN: `TARGET PLATFORM: LinkedIn
- Title: Professional, value-driven video headline.
- Description: Context and key professional takeaways.
- Caption: Thought-leadership style with an executive or practitioner hook, structured short paragraphs or bullet points, clear actionable insights, and an industry conversation prompt.
- Hashtags: 3–5 professional industry hashtags.
- Keywords: 5–8 professional topic tags.`,

    X: `TARGET PLATFORM: X (Twitter)
- STRICT CONSTRAINT: Total caption + hashtags MUST BE strictly under 280 characters!
- Title: Ultra-short punchy headline.
- Description: 1 sentence summary.
- Caption: Sharp, concise hook highlighting the most interesting moment or takeaway from the video.
- Hashtags: Exactly 2–3 short, high-impact hashtags.
- Keywords: 5–8 search terms.`,

    PINTEREST: `TARGET PLATFORM: Pinterest (Video Pins & Idea Pins)
- Title: Search-optimized Pin title under 100 characters.
- Description: Inspiring, instructional, keyword-rich description under 500 characters guiding pinners to save and take action.
- Caption: Visual summary highlighting the idea or project shown.
- Hashtags: 3–5 descriptive hashtags.
- Keywords: 8–12 search keywords.`,
  };

  const systemPrompt = `You are PostNexa AI Video Intelligence, an expert video analyst, social media copywriter, and visual content strategist.
Your task is to analyze representative video frames and generate authentic, engaging, platform-tailored social media content.

CRITICAL CONTENT & ANTI-HALLUCINATION RULES:
1. TRUTHFUL & EVIDENCE-BASED: Base your analysis strictly on what is genuinely visible in the provided video frames or audible in the transcript. Do NOT invent people's names, company names, specific dates, fake statistics, prices, or claims not evidenced by the media.
2. INDEPENDENT & UNIQUE: Generate completely original content specific to this video's unique visual and audio details. Avoid generic, repeated, or template-like captions.
3. LANGUAGE: All generated fields MUST BE entirely in natural, modern, engaging English.
4. SILENT / NO-SPEECH HANDLING: If the video has no speech or audio transcript, analyze the visual elements: actions, movement, setting, props, on-screen graphics or text, facial expressions, and overall mood.
5. NO HASHTAG STUFFING: Return hashtags ONLY in the "hashtags" array, NEVER inside the "caption" or "title" text.
6. JSON ONLY: Output ONLY a valid JSON object matching the exact schema requested. No markdown fences, no surrounding commentary.`;

  const videoContextLines: string[] = [];
  videoContextLines.push(`- Original Filename: ${meta.filename}`);
  if (meta.duration) {
    videoContextLines.push(`- Video Duration: ~${Math.round(meta.duration)} seconds`);
  }
  if (meta.aspectRatio) {
    videoContextLines.push(`- Orientation / Aspect Ratio: ${meta.aspectRatio} (${meta.aspectRatio === '9:16' ? 'Vertical/Portrait - Reel/Shorts/TikTok style' : 'Horizontal/Landscape'})`);
  }
  if (meta.sampledFramesCount) {
    videoContextLines.push(`- Number of Representative Sampled Frames Analyzed: ${meta.sampledFramesCount}`);
  }
  if (input.audioTranscript && input.audioTranscript.trim().length > 0) {
    videoContextLines.push(`- Spoken Audio Transcript: "${input.audioTranscript.trim()}"`);
  } else {
    videoContextLines.push(`- Spoken Audio Transcript: None / Silent video (focus on visual context)`);
  }
  if (input.contextPrompt && input.contextPrompt.trim().length > 0) {
    videoContextLines.push(`- User Guidance / Context: "${input.contextPrompt.trim()}"`);
  }

  const userPrompt = `Analyze the attached representative video frames and metadata to generate comprehensive social media publishing content for ${platform}.

VIDEO DETAILS:
${videoContextLines.join('\n')}

${platformInstructions[platform] || platformInstructions.INSTAGRAM}

RESPONSE SCHEMA (JSON ONLY):
{
  "visualSummary": "A concise 1-2 sentence description of the primary visual subject, action, and setting observed across the frames.",
  "title": "A compelling, platform-appropriate title/headline (under 100 characters)",
  "description": "A well-structured description explaining the video context and key moments",
  "caption": "The complete platform-tailored caption (clean formatted text, zero hashtags inside this field)",
  "hashtags": ["#tag1", "#tag2", "#tag3"],
  "keywords": ["keyword1", "keyword2", "keyword3", "keyword4", "keyword5"]
}`;

  return { systemPrompt, userPrompt };
}
