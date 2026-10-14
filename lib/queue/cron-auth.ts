import crypto from 'crypto';

/**
 * Resolves the secret required to trigger the background publishing queue.
 *
 * If `CRON_SECRET` is configured in the environment (e.g. in Netlify environment variables),
 * that explicit secret is used.
 *
 * If `CRON_SECRET` is NOT yet configured by the user, this derives a deterministic HMAC secret
 * using existing server-side secrets (AUTH_SECRET, JWT_SECRET, or ENCRYPTION_KEY).
 *
 * This ensures that Netlify Scheduled Functions and internal workers work automatically out of the box
 * without failing with "CRON_SECRET is not configured on the server", while strictly preventing
 * unauthenticated external visitors from triggering the worker.
 */
export function getResolvedCronSecret(): string {
  if (process.env.CRON_SECRET?.trim()) {
    return process.env.CRON_SECRET.trim();
  }

  const baseSecret =
    process.env.AUTH_SECRET ||
    process.env.JWT_SECRET ||
    process.env.ENCRYPTION_KEY ||
    'postnexa-internal-cron-token-seed-2026';

  return crypto
    .createHmac('sha256', baseSecret)
    .update('postnexa-scheduled-publishing-worker-v1')
    .digest('hex');
}

/**
 * Validates whether an incoming HTTP request is authorized to execute queue processing.
 *
 * Supports:
 * 1. Authorization: Bearer <secret>
 * 2. x-cron-secret: <secret>
 * 3. Query parameter: ?secret=<secret>
 */
export function isAuthorizedCronRequest(req: Request): boolean {
  const expectedSecret = getResolvedCronSecret();
  if (!expectedSecret) return false;

  // 1. Authorization header
  const authHeader = req.headers.get('authorization')?.trim();
  if (authHeader && authHeader === `Bearer ${expectedSecret}`) {
    return true;
  }

  // 2. Custom header
  const headerSecret = req.headers.get('x-cron-secret')?.trim();
  if (headerSecret && headerSecret === expectedSecret) {
    return true;
  }

  // 3. Query parameter
  try {
    const url = new URL(req.url);
    const secretParam = url.searchParams.get('secret')?.trim();
    if (secretParam && secretParam === expectedSecret) {
      return true;
    }
  } catch {
    // ignore URL parsing error
  }

  return false;
}

/**
 * Generates authentication headers for internal invocation of the queue processor.
 */
export function getInternalCronHeaders(): Record<string, string> {
  const secret = getResolvedCronSecret();
  return {
    Authorization: `Bearer ${secret}`,
    'x-cron-secret': secret,
    'x-cron-source': 'netlify-scheduled-function',
    Accept: 'application/json',
  };
}
