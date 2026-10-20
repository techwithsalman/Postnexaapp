import { NextRequest } from 'next/server';
import { getEnv } from './env';

export function getBaseUrl(req?: NextRequest | Request | null): string {
  if (req && 'headers' in req) {
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
    if (host && !host.includes('app.techwithsalman.online')) {
      const proto = req.headers.get('x-forwarded-proto') || (host.includes('localhost') ? 'http' : 'https');
      return `${proto}://${host}`;
    }
  }

  const envUrl =
    getEnv('APP_URL') ||
    getEnv('NEXT_PUBLIC_APP_URL') ||
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL;

  if (envUrl && !envUrl.includes('app.techwithsalman.online')) {
    return envUrl.trim().replace(/\/$/, '');
  }

  if (process.env.NODE_ENV === 'production') {
    return 'https://app.postnexa.world';
  }
  return 'http://localhost:3000';
}
