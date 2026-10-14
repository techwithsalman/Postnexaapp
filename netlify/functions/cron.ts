import type { Config } from "@netlify/functions";
import { getResolvedCronSecret, getInternalCronHeaders } from "../../lib/queue/cron-auth";

export default async function reqHandler(req: Request) {
  const now = new Date();
  console.log(`[NETLIFY CRON] Triggered at UTC: ${now.toISOString()}`);

  const rawBaseUrl =
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.URL ||
    process.env.DEPLOY_PRIME_URL ||
    'https://postnexaapp.netlify.app';

  let baseUrl = rawBaseUrl.trim().replace(/\/$/, '');

  // Guard: If URL points to the marketing site postnexa.netlify.app, correct to postnexaapp.netlify.app
  if (baseUrl === 'https://postnexa.netlify.app' || baseUrl.endsWith('//postnexa.netlify.app')) {
    baseUrl = 'https://postnexaapp.netlify.app';
  }

  const target = `${baseUrl}/api/queue/process`;
  console.log(`[NETLIFY CRON] Resolved target URL: ${target}`);

  if (target.includes('localhost') || target.includes('127.0.0.1')) {
    if (process.env.NODE_ENV === 'production') {
      console.error(`[NETLIFY CRON] FATAL CONFIG ERROR: Target resolved to localhost in production. Aborting.`);
      return new Response(JSON.stringify({ error: "Configuration Error: Localhost target in production" }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  const secret = getResolvedCronSecret();
  const headers = getInternalCronHeaders();

  console.log(`[NETLIFY CRON] Dispatching queue processor request...`);

  try {
    const res = await fetch(`${target}?secret=${encodeURIComponent(secret)}`, {
      method: 'POST',
      headers,
    });

    console.log(`[NETLIFY CRON] HTTP response: ${res.status} ${res.statusText}`);
    const text = await res.text();
    console.log(`[NETLIFY CRON] Response body:`, text);

    return new Response(text, {
      status: res.status,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    console.error(`[NETLIFY CRON] Network error while calling queue processor:`, err);
    return new Response(JSON.stringify({ error: err?.message || 'Network error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// Scheduled function runs every 1 minute
export const config: Config = {
  schedule: "* * * * *"
};
