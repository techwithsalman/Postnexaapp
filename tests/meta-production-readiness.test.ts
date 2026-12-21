import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  subscribeFacebookPageWebhooks,
  subscribeInstagramWebhooks,
  type FetchLike,
} from '../lib/meta-webhook-subscriptions';
import {
  encodeMetaTokenMetadata,
  parseMetaTokenMetadata,
} from '../lib/meta-token-service';
import { getEnv } from '../lib/env';

async function runTests() {
  let passed = 0;
  function check(condition: boolean, label: string) {
    assert.ok(condition, `Failed: ${label}`);
    passed++;
    console.log(`PASS [${passed}]: ${label}`);
  }

  // 1. Facebook webhook subscription: already subscribed (idempotent GET -> skip POST)
  {
    const calls: Array<{ url: string; method: string }> = [];
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const method = init?.method || 'GET';
      calls.push({ url, method });
      return new Response(
        JSON.stringify({ data: [{ id: 'app1', subscribed_fields: ['feed', 'messages'] }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const res = await subscribeFacebookPageWebhooks({
      pageId: '12345',
      pageAccessToken: 'EAA_secret_token',
      fetchImpl: mockFetch,
    });
    check(res.ok && res.alreadySubscribed === true, 'FB subscription skips POST when feed is already subscribed');
    check(calls.length === 1 && calls[0].method === 'GET', 'FB idempotent check makes only 1 GET call');
  }

  // 2. Facebook webhook subscription: not subscribed -> POST + retry on 503
  {
    const calls: Array<{ url: string; method: string; auth?: string }> = [];
    let postCount = 0;
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      calls.push({ url, method, auth });

      if (method === 'GET') {
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }
      postCount++;
      if (postCount === 1) {
        return new Response(JSON.stringify({ error: { message: 'Temporary outage' } }), { status: 503 });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    };

    const res = await subscribeFacebookPageWebhooks({
      pageId: 'page_99',
      pageAccessToken: 'EAA_page_token',
      fetchImpl: mockFetch,
    });
    check(res.ok && res.alreadySubscribed === false && res.attempts === 2, 'FB subscription retries transient 503 and succeeds');
    check(
      calls[1].method === 'POST' && calls[1].url.includes('subscribed_fields=feed') && calls[1].auth === 'Bearer EAA_page_token',
      'FB subscription POSTs subscribed_fields=feed with Bearer token'
    );
  }

  // 3. Facebook webhook subscription: error sanitization (never leaks token)
  {
    const mockFetch: FetchLike = async () =>
      new Response(
        JSON.stringify({ error: { message: 'Invalid OAuth access_token=EAAsecretLeak1234567890' } }),
        { status: 400 }
      );

    const res = await subscribeFacebookPageWebhooks({
      pageId: 'page_bad',
      pageAccessToken: 'EAAsecretLeak1234567890',
      fetchImpl: mockFetch,
    });
    check(!res.ok && !res.error?.includes('EAAsecretLeak'), 'FB subscription sanitizes tokens from error messages');
  }

  // 4. Instagram webhook subscription: already subscribed + fresh POST + retry
  {
    const mockFetchAlready: FetchLike = async () =>
      new Response(JSON.stringify({ data: [{ subscribed_fields: ['comments'] }] }), { status: 200 });
    const resAlready = await subscribeInstagramWebhooks({
      igAccessToken: 'IG_token_123',
      fetchImpl: mockFetchAlready,
    });
    check(resAlready.ok && resAlready.alreadySubscribed === true, 'IG subscription skips POST when comments is already subscribed');

    let igPostAttempts = 0;
    const mockFetchFresh: FetchLike = async (input, init) => {
      const method = init?.method || 'GET';
      if (method === 'GET') {
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }
      igPostAttempts++;
      if (igPostAttempts === 1) {
        return new Response(JSON.stringify({ error: { message: 'Bad Gateway' } }), { status: 502 });
      }
      check(
        String(input) === 'https://graph.instagram.com/v21.0/me/subscribed_apps?subscribed_fields=comments',
        'IG subscription POSTs to graph.instagram.com/v21.0/me/subscribed_apps?subscribed_fields=comments'
      );
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    };
    const resFresh = await subscribeInstagramWebhooks({
      igAccessToken: 'IG_token_123',
      fetchImpl: mockFetchFresh,
    });
    check(resFresh.ok && resFresh.attempts === 2, 'IG subscription retries transient 502 and succeeds');
  }

  // 5. Facebook App-Scoped User ID (metaUserId) metadata encoding/parsing
  {
    const encoded = encodeMetaTokenMetadata({
      tokenType: 'PAGE_ACCESS_TOKEN',
      scopes: 'pages_show_list,pages_messaging',
      linkedFacebookPageId: 'page_1',
      metaUserId: 'fb_app_user_777',
    });
    const parsed = parseMetaTokenMetadata(encoded);
    check(parsed?.metaUserId === 'fb_app_user_777', 'metaUserId is stored and parsed cleanly in OAuthToken.scope JSON metadata');
  }

  // 6. Cloudflare Worker environment binding resolution via getEnv()
  {
    const cfSymbol = Symbol.for('__cloudflare-context__');
    const g = globalThis as any;
    const prevContext = g[cfSymbol];
    const prevVal = process.env.TEST_CF_BINDING_KEY;
    delete process.env.TEST_CF_BINDING_KEY;
    g[cfSymbol] = { env: { TEST_CF_BINDING_KEY: 'cf_secret_value' } };
    try {
      check(getEnv('TEST_CF_BINDING_KEY') === 'cf_secret_value', 'getEnv() resolves Cloudflare Worker context bindings');
    } finally {
      if (prevContext === undefined) delete g[cfSymbol];
      else g[cfSymbol] = prevContext;
      if (prevVal !== undefined) process.env.TEST_CF_BINDING_KEY = prevVal;
    }
  }

  // 7. Data Deletion & META_SCOPES structural checks
  {
    const root = path.join(__dirname, '..');
    const dataDeletionRoute = fs.readFileSync(
      path.join(root, 'app/api/webhooks/meta/data-deletion/route.ts'),
      'utf8'
    );
    check(
      dataDeletionRoute.includes('AUTO_DM_INSTAGRAM_APP_SECRET') &&
        dataDeletionRoute.includes("platform: 'INSTAGRAM'") &&
        dataDeletionRoute.includes("platform: 'FACEBOOK'") &&
        dataDeletionRoute.includes('meta?.metaUserId === metaUserId') &&
        dataDeletionRoute.includes("action: 'META_DATA_DELETION'"),
      'Data Deletion route checks all Meta secrets, matches IG & FB independently, and persists confirmation code'
    );

    const dataDeletionPage = fs.readFileSync(path.join(root, 'app/data-deletion/page.tsx'), 'utf8');
    check(
      dataDeletionPage.includes("action: 'META_DATA_DELETION'"),
      'Data Deletion status page verifies persisted confirmation code in ActivityLog'
    );

    const metaOauth = fs.readFileSync(path.join(root, 'lib/meta-oauth.ts'), 'utf8');
    check(
      metaOauth.includes('pages_messaging') &&
        metaOauth.includes('pages_manage_metadata') &&
        metaOauth.includes("'/me'") &&
        metaOauth.includes('subscribeFacebookPageWebhooks'),
      'meta-oauth.ts includes pages_messaging, pages_manage_metadata, /me user ID fetch, and FB webhook subscription'
    );

    const wranglerProd = fs.readFileSync(path.join(root, 'wrangler.production.jsonc'), 'utf8');
    check(
      wranglerProd.includes('pages_messaging') && wranglerProd.includes('pages_manage_metadata'),
      'wrangler.production.jsonc META_SCOPES includes pages_messaging and pages_manage_metadata'
    );
  }

  console.log(`\nAll ${passed} Meta production readiness tests passed.`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
