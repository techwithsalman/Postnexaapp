import { getMetaGraphApiVersion, sanitizeMetaErrorMessage } from './meta-token-service';

export type FetchLike = typeof fetch;

export interface WebhookSubscriptionResult {
  ok: boolean;
  alreadySubscribed?: boolean;
  subscribedFields?: string[];
  attempts: number;
  error?: string;
}

const TRANSIENT_STATUSES = new Set([429, 500, 502, 503, 504]);

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  fetchImpl: FetchLike,
  maxAttempts = 3
): Promise<{ res: Response; data: any; attempts: number }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchImpl(url, init);
      const data = await res.json().catch(() => ({}));
      if (res.ok || !TRANSIENT_STATUSES.has(res.status) || attempt === maxAttempts) {
        return { res, data, attempts: attempt };
      }
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts) {
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, 150 * attempt));
  }
  throw lastError instanceof Error ? lastError : new Error('Webhook subscription request failed');
}

/**
 * Idempotently subscribes an authorized Facebook Page to webhook fields (default: ['feed']).
 * Performs GET verification first, then POST /{pageId}/subscribed_apps if needed.
 */
export async function subscribeFacebookPageWebhooks(options: {
  pageId: string;
  pageAccessToken: string;
  fields?: string[];
  fetchImpl?: FetchLike;
}): Promise<WebhookSubscriptionResult> {
  const {
    pageId,
    pageAccessToken,
    fields = ['feed'],
    fetchImpl = fetch,
  } = options;

  if (!pageId || !pageAccessToken) {
    return { ok: false, attempts: 0, error: 'Missing Facebook Page ID or access token' };
  }

  const version = getMetaGraphApiVersion();
  const baseUrl = `https://graph.facebook.com/${version}/${encodeURIComponent(pageId)}/subscribed_apps`;

  try {
    // 1. GET verification
    const getResult = await fetchWithRetry(
      baseUrl,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${pageAccessToken}`,
          Accept: 'application/json',
        },
      },
      fetchImpl
    );

    if (getResult.res.ok && Array.isArray(getResult.data?.data)) {
      const existingFields = new Set<string>();
      for (const appEntry of getResult.data.data) {
        if (Array.isArray(appEntry?.subscribed_fields)) {
          for (const f of appEntry.subscribed_fields) existingFields.add(String(f));
        }
      }
      if (fields.every((f) => existingFields.has(f))) {
        return {
          ok: true,
          alreadySubscribed: true,
          subscribedFields: Array.from(existingFields),
          attempts: getResult.attempts,
        };
      }
    }

    // 2. POST subscription
    const postUrl = new URL(baseUrl);
    postUrl.searchParams.set('subscribed_fields', fields.join(','));

    const postResult = await fetchWithRetry(
      postUrl.toString(),
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${pageAccessToken}`,
          Accept: 'application/json',
        },
      },
      fetchImpl
    );

    if (!postResult.res.ok || postResult.data?.success === false) {
      const safeErr = sanitizeMetaErrorMessage(
        postResult.data?.error?.message || `HTTP ${postResult.res.status}`
      );
      console.warn('[FB Webhook Subscription] Failed:', { pageId, error: safeErr });
      return { ok: false, attempts: postResult.attempts, error: safeErr };
    }

    return {
      ok: true,
      alreadySubscribed: false,
      subscribedFields: fields,
      attempts: postResult.attempts,
    };
  } catch (err: any) {
    const safeErr = sanitizeMetaErrorMessage(err?.message || 'Network error');
    console.warn('[FB Webhook Subscription] Exception:', { pageId, error: safeErr });
    return { ok: false, attempts: 1, error: safeErr };
  }
}

/**
 * Idempotently subscribes an authorized Instagram Business account (Instagram Login) to webhook fields.
 * Performs GET verification first, then POST https://graph.instagram.com/v21.0/me/subscribed_apps.
 */
export async function subscribeInstagramWebhooks(options: {
  igAccessToken: string;
  fields?: string[];
  fetchImpl?: FetchLike;
}): Promise<WebhookSubscriptionResult> {
  const {
    igAccessToken,
    fields = ['comments'],
    fetchImpl = fetch,
  } = options;

  if (!igAccessToken) {
    return { ok: false, attempts: 0, error: 'Missing Instagram access token' };
  }

  const baseUrl = 'https://graph.instagram.com/v21.0/me/subscribed_apps';

  try {
    // 1. GET verification
    const getResult = await fetchWithRetry(
      baseUrl,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${igAccessToken}`,
          Accept: 'application/json',
        },
      },
      fetchImpl
    );

    if (getResult.res.ok && Array.isArray(getResult.data?.data)) {
      const existingFields = new Set<string>();
      for (const entry of getResult.data.data) {
        if (Array.isArray(entry?.subscribed_fields)) {
          for (const f of entry.subscribed_fields) existingFields.add(String(f));
        }
      }
      if (fields.every((f) => existingFields.has(f))) {
        return {
          ok: true,
          alreadySubscribed: true,
          subscribedFields: Array.from(existingFields),
          attempts: getResult.attempts,
        };
      }
    }

    // 2. POST subscription
    const postUrl = new URL(baseUrl);
    postUrl.searchParams.set('subscribed_fields', fields.join(','));

    const postResult = await fetchWithRetry(
      postUrl.toString(),
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${igAccessToken}`,
          Accept: 'application/json',
        },
      },
      fetchImpl
    );

    if (!postResult.res.ok || postResult.data?.success === false) {
      const safeErr = sanitizeMetaErrorMessage(
        postResult.data?.error?.message || `HTTP ${postResult.res.status}`
      );
      console.warn('[IG Webhook Subscription] Failed:', { error: safeErr });
      return { ok: false, attempts: postResult.attempts, error: safeErr };
    }

    return {
      ok: true,
      alreadySubscribed: false,
      subscribedFields: fields,
      attempts: postResult.attempts,
    };
  } catch (err: any) {
    const safeErr = sanitizeMetaErrorMessage(err?.message || 'Network error');
    console.warn('[IG Webhook Subscription] Exception:', { error: safeErr });
    return { ok: false, attempts: 1, error: safeErr };
  }
}
