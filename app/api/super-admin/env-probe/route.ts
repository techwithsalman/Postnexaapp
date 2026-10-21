import { NextResponse } from 'next/server';
import { getEnv } from '@/lib/env';
import { executeAiCaptionGeneration } from '@/lib/ai/service';
import { getGeminiQuotaStatus } from '@/lib/ai/credits';

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (authHeader !== 'Bearer AUTO_DM_SECURE_MIGRATE_123') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));

    if (body.listModels) {
      const apiKey = getEnv('GEMINI_API_KEY');
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        headers: { 'x-goog-api-key': apiKey },
      });
      const data = await res.json();
      const modelNames = (data.models || []).map((m: any) => m.name.replace('models/', ''));
      return NextResponse.json({ success: true, count: modelNames.length, models: modelNames });
    }

    if (body.testDirectModel) {
      const apiKey = getEnv('GEMINI_API_KEY');
      const testModel = body.model || 'gemini-2.5-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(testModel)}:generateContent`;
      const payload = {
        contents: [{ role: 'user', parts: [{ text: 'Respond with JSON: {"test": "ok"}' }] }],
        generationConfig: { responseMimeType: 'application/json' },
      };
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      return NextResponse.json({ status: res.status, ok: res.ok, model: testModel, data });
    }

    if (body.testGemini) {
      const topic = body.topic || 'PostNexa launches AI Caption Studio for social media managers';
      const platform = body.platform || 'INSTAGRAM';
      const tone = body.tone || 'VIRAL';
      const language = body.language || 'ENGLISH';

      const aiResult = await executeAiCaptionGeneration({
        topic,
        platform,
        tone,
        language,
        includeEmojis: true,
        includeCallToAction: true,
        hashtagCount: 5,
        idempotencyKey: `probe_test_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      });

      const quotaStatus = await getGeminiQuotaStatus();

      return NextResponse.json({
        success: true,
        provider: aiResult.provider,
        model: aiResult.model,
        variations: aiResult.variations,
        variationsCount: aiResult.variations.length,
        quotaStatus,
      });
    }

    return NextResponse.json({
      AUTO_DM_APP_ID: !!process.env.AUTO_DM_INSTAGRAM_APP_ID,
      AUTO_DM_APP_SECRET: !!process.env.AUTO_DM_INSTAGRAM_APP_SECRET,
      AUTO_DM_WEBHOOK_VERIFY_TOKEN: !!process.env.AUTO_DM_WEBHOOK_VERIFY_TOKEN,
      AUTO_DM_REDIRECT_URI: !!process.env.AUTO_DM_INSTAGRAM_REDIRECT_URI,
      GEMINI_API_KEY_EXISTS: !!getEnv('GEMINI_API_KEY'),
      SUPER_ADMIN_EMAIL: getEnv('SUPER_ADMIN_EMAIL', 'postnexa.online@gmail.com'),
      AI_ADMIN_ONLY: getEnv('AI_ADMIN_ONLY', 'true'),
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        error: error?.message || 'Failed',
        code: error?.code || 'UNKNOWN_ERROR',
        status: error?.status || 500,
      },
      { status: error?.status && error.status >= 400 && error.status < 600 ? error.status : 500 }
    );
  }
}
