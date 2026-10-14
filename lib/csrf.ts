import { NextRequest } from 'next/server';
import crypto from 'crypto';
import { getBaseUrl } from '@/lib/url';
import { AUTH_COOKIE_NAME } from '@/lib/auth';

const CSRF_SECRET = process.env.AUTH_SECRET || process.env.JWT_SECRET || 'social-media-os-dev-super-secure-session-secret-key-32chars';

/**
 * Generate a session-bound CSRF token using HMAC-SHA256
 */
export function generateCsrfToken(sessionToken: string): string {
  if (!sessionToken) return '';
  return crypto.createHmac('sha256', CSRF_SECRET).update(`postnexa-csrf:${sessionToken}`).digest('hex');
}

/**
 * Timing-safe verification of a CSRF token against a session token
 */
export function verifyCsrfToken(token: string, sessionToken: string): boolean {
  if (!token || !sessionToken) return false;
  try {
    const expected = generateCsrfToken(sessionToken);
    const bufA = Buffer.from(token);
    const bufB = Buffer.from(expected);
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Double-submit cookie check
 */
export function verifyDoubleSubmitToken(req: NextRequest, token: string): boolean {
  const cookieToken = req.cookies.get('postnexa_csrf_token')?.value || req.cookies.get('csrf_token')?.value;
  if (!cookieToken) return false;
  try {
    const bufA = Buffer.from(token);
    const bufB = Buffer.from(cookieToken);
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Helper to get the CSRF token for the currently authenticated request
 */
export function getCsrfTokenForRequest(req: NextRequest): string | null {
  const sessionToken = req.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (!sessionToken) return null;
  return generateCsrfToken(sessionToken);
}

/**
 * Safely parse origin from an Origin or Referer header URL
 */
function parseOrigin(urlStr: string | null): string | null {
  if (!urlStr) return null;
  try {
    return new URL(urlStr).origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Verify if the request origin matches allowed PostNexa hosts and reverse proxy headers
 */
export function isAllowedOrigin(originHeader: string | null, refererHeader: string | null, req: NextRequest): boolean {
  const origin = parseOrigin(originHeader);
  const referer = parseOrigin(refererHeader);

  // If neither Origin nor Referer is provided, reject origin-based check
  if (!origin && !referer) {
    return false;
  }

  // Explicit blacklist: never allow external app.techwithsalman.online or malicious origins
  if (origin && origin.includes('app.techwithsalman.online')) return false;
  if (referer && referer.includes('app.techwithsalman.online')) return false;

  const allowed = new Set<string>();

  // 1. From req.url
  try {
    const targetUrl = new URL(req.url);
    allowed.add(targetUrl.origin.toLowerCase());
  } catch {}

  // 2. From canonical base URL
  try {
    const base = getBaseUrl(req);
    allowed.add(new URL(base).origin.toLowerCase());
  } catch {}

  // 3. From Host and Forwarded headers
  const fHost = req.headers.get('x-forwarded-host');
  const host = req.headers.get('host');
  const proto = req.headers.get('x-forwarded-proto') || 'https';

  for (const h of [fHost, host]) {
    if (h && !h.includes('app.techwithsalman.online')) {
      const lower = h.toLowerCase().trim();
      allowed.add(`https://${lower}`);
      allowed.add(`http://${lower}`);
      allowed.add(`${proto.toLowerCase()}://${lower}`);
    }
  }

  // 4. Configured App URL
  const envUrl = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (envUrl && !envUrl.includes('app.techwithsalman.online')) {
    try {
      allowed.add(new URL(envUrl).origin.toLowerCase());
    } catch {}
  }

  // 5. Canonical PostNexa domains and standard local dev
  allowed.add('https://postnexaapp.netlify.app');
  allowed.add('http://localhost:3000');
  allowed.add('http://127.0.0.1:3000');

  const checkHost = (candidate: string): boolean => {
    if (allowed.has(candidate)) return true;

    // Allow Netlify deploy previews for PostNexa
    if (/^https:\/\/[a-z0-9-]+--postnexaapp\.netlify\.app$/.test(candidate)) {
      return true;
    }

    // Allow local development ports
    if (process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(candidate)) {
      return true;
    }

    return false;
  };

  // If origin is present, it must be an allowed origin
  if (origin && !checkHost(origin)) {
    return false;
  }

  // If referer is present, it must be an allowed origin
  if (referer && !checkHost(referer)) {
    return false;
  }

  return true;
}

/**
 * Primary CSRF verification function for API routes.
 *
 * Checks:
 * 1. Safe methods (GET, HEAD, OPTIONS) always pass.
 * 2. If X-CSRF-Token or csrf-token header is present:
 *    - Validates against active session token HMAC or double-submit cookie.
 *    - If token is invalid -> strictly returns false (HTTP 403).
 *    - If token is valid -> ensures any present Origin/Referer is not a malicious domain.
 * 3. If no CSRF token header is provided:
 *    - Strictly requires Origin or Referer header.
 *    - Validates Origin/Referer against allowed PostNexa hosts and canonical proxy origins.
 * 4. Missing Origin/Referer AND missing CSRF token -> strictly returns false (HTTP 403).
 */
export function verifyCsrfOrigin(req: NextRequest): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;

  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  const csrfHeader = req.headers.get('x-csrf-token') || req.headers.get('csrf-token');
  const sessionToken = req.cookies.get(AUTH_COOKIE_NAME)?.value;

  // If a CSRF token header is explicitly provided:
  if (csrfHeader) {
    const isTokenValid = (sessionToken ? verifyCsrfToken(csrfHeader, sessionToken) : false) ||
                         verifyDoubleSubmitToken(req, csrfHeader);
    if (!isTokenValid) {
      // Explicitly invalid / forged token provided -> reject
      return false;
    }
    // Token is valid. If Origin or Referer is also provided, ensure it is not an attacker origin
    if (origin || referer) {
      return isAllowedOrigin(origin, referer, req);
    }
    return true;
  }

  // If no CSRF token header is provided, require Origin or Referer
  if (!origin && !referer) {
    return false;
  }

  return isAllowedOrigin(origin, referer, req);
}

