import crypto from 'crypto';
import { getAuthSecret } from './auth';

export const GOOGLE_AUTH_STATE_COOKIE = 'postnexa_google_auth_state';
export const GOOGLE_AUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Generates a cryptographically secure, signed OAuth state for Google Sign-In.
 * State format: <nonce>.<issuedAt>.<hmacSignature>
 */
export function generateGoogleAuthState(): { state: string; maxAge: number } {
  const nonce = crypto.randomBytes(32).toString('hex');
  const issuedAt = Date.now().toString();
  const secret = getAuthSecret();
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${nonce}:${issuedAt}`)
    .digest('hex');

  const state = `${nonce}.${issuedAt}.${signature}`;
  return {
    state,
    maxAge: Math.floor(GOOGLE_AUTH_STATE_TTL_MS / 1000), // 600 seconds
  };
}

/**
 * Verifies that the returned OAuth state matches the session cookie,
 * has not expired, and contains a valid cryptographic signature.
 */
export function verifyGoogleAuthState(
  stateParam: string | null | undefined,
  stateCookie: string | null | undefined
): { valid: boolean; error?: string } {
  if (!stateParam || !stateCookie) {
    return { valid: false, error: 'missing_state' };
  }

  // State parameter must strictly match the browser session cookie
  if (stateParam !== stateCookie) {
    return { valid: false, error: 'state_mismatch' };
  }

  const parts = stateParam.split('.');
  if (parts.length !== 3) {
    return { valid: false, error: 'malformed_state' };
  }

  const [nonce, issuedAtStr, signature] = parts;
  const issuedAt = parseInt(issuedAtStr, 10);
  if (isNaN(issuedAt)) {
    return { valid: false, error: 'invalid_timestamp' };
  }

  // Check expiration (allow up to 60s future clock skew)
  const now = Date.now();
  if (issuedAt > now + 60 * 1000 || now - issuedAt > GOOGLE_AUTH_STATE_TTL_MS) {
    return { valid: false, error: 'state_expired' };
  }

  // Verify HMAC signature
  try {
    const secret = getAuthSecret();
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(`${nonce}:${issuedAtStr}`)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'hex');
    const expectedBuf = Buffer.from(expectedSig, 'hex');

    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return { valid: false, error: 'invalid_signature' };
    }
  } catch {
    return { valid: false, error: 'verification_failed' };
  }

  return { valid: true };
}
