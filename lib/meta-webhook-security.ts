import crypto from 'crypto';

export interface WebhookSignatureResult {
  valid: boolean;
  status: 200 | 401 | 500;
  error?: string;
}

/**
 * Verifies Meta X-Hub-Signature-256 against the raw request body using HMAC-SHA256.
 * Fails closed in production when the signature header or app secret is missing.
 */
export function verifyMetaWebhookSignature(options: {
  rawBody: string;
  signatureHeader: string | null | undefined;
  appSecret: string | null | undefined;
  nodeEnv?: string;
  allowUnverifiedDev?: boolean;
}): WebhookSignatureResult {
  const {
    rawBody,
    signatureHeader,
    appSecret,
    nodeEnv = process.env.NODE_ENV,
    allowUnverifiedDev = process.env.ALLOW_UNVERIFIED_DEV_WEBHOOKS === 'true',
  } = options;

  const isProduction = nodeEnv === 'production';

  if (!appSecret) {
    if (!isProduction && allowUnverifiedDev) {
      return { valid: true, status: 200 };
    }
    return { valid: false, status: 500, error: 'Webhook app secret is not configured' };
  }

  if (!signatureHeader) {
    if (!isProduction && allowUnverifiedDev) {
      return { valid: true, status: 200 };
    }
    return { valid: false, status: 401, error: 'Missing X-Hub-Signature-256 header' };
  }

  if (!signatureHeader.startsWith('sha256=')) {
    return { valid: false, status: 401, error: 'Invalid signature format' };
  }

  const expectedSignature = `sha256=${crypto
    .createHmac('sha256', appSecret)
    .update(rawBody, 'utf8')
    .digest('hex')}`;

  const actualBuf = Buffer.from(signatureHeader, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');

  if (actualBuf.length !== expectedBuf.length) {
    return { valid: false, status: 401, error: 'Invalid signature' };
  }

  if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { valid: false, status: 401, error: 'Invalid signature' };
  }

  return { valid: true, status: 200 };
}

export interface FacebookWebhookCandidate {
  id: string;
  workspaceId: string;
  platformAccountId: string;
  token: {
    accessToken: string | null;
  } | null;
}

export interface FacebookWebhookResolution<T extends FacebookWebhookCandidate> {
  account: T | null;
  reason: 'MATCHED' | 'NOT_FOUND' | 'AMBIGUOUS_MULTI_WORKSPACE';
  matchCount: number;
}

/**
 * Deterministically resolves a Facebook Page webhook entry.id to a single CONNECTED
 * Facebook SocialAccount with a valid accessToken. Fails closed on 0 or >1 matches.
 */
export function selectVerifiedFacebookWebhookAccount<T extends FacebookWebhookCandidate>(
  pageId: string,
  candidates: T[]
): FacebookWebhookResolution<T> {
  if (!pageId) {
    return { account: null, reason: 'NOT_FOUND', matchCount: 0 };
  }

  const matches = candidates.filter(
    (acc) => acc.platformAccountId === pageId && Boolean(acc.token?.accessToken)
  );

  if (matches.length === 0) {
    return { account: null, reason: 'NOT_FOUND', matchCount: 0 };
  }

  if (matches.length > 1) {
    return { account: null, reason: 'AMBIGUOUS_MULTI_WORKSPACE', matchCount: matches.length };
  }

  return { account: matches[0], reason: 'MATCHED', matchCount: 1 };
}

export interface MetaSignedRequestPayload {
  user_id: string;
  algorithm?: string;
  issued_at?: number;
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLength), 'base64');
}

/**
 * Parses and verifies a Meta signed_request (used by Meta Data Deletion Callback).
 */
export function parseAndVerifyMetaSignedRequest(
  signedRequest: string,
  appSecret: string
): MetaSignedRequestPayload | null {
  if (!signedRequest || !appSecret) return null;

  const parts = signedRequest.split('.');
  if (parts.length !== 2) return null;

  const [encodedSig, encodedPayload] = parts;
  if (!encodedSig || !encodedPayload) return null;

  try {
    const sigBuf = decodeBase64Url(encodedSig);
    const expectedSigBuf = crypto
      .createHmac('sha256', appSecret)
      .update(encodedPayload, 'utf8')
      .digest();

    if (sigBuf.length !== expectedSigBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedSigBuf)) return null;

    const payloadJson = decodeBase64Url(encodedPayload).toString('utf8');
    const payload = JSON.parse(payloadJson) as MetaSignedRequestPayload;

    if (payload.algorithm && payload.algorithm.toUpperCase() !== 'HMAC-SHA256') {
      return null;
    }

    if (!payload.user_id || typeof payload.user_id !== 'string') {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}
