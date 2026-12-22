import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  getInstagramAutoDmCredentials,
  parseSafeOAuthJsonResponse,
  verifyInstagramAutoDmIdentity,
  selectVerifiedWebhookAccount,
  type WebhookCandidateAccount,
  type FetchLike,
} from '../lib/instagram-auto-dm-identity';
import {
  encodeMetaTokenMetadata,
  mergeMetaTokenMetadata,
  parseMetaTokenMetadata,
} from '../lib/meta-token-service';
import { encryptToken, decryptToken } from '../lib/crypto';
import { buildInstagramMediaFetchRequest } from '../lib/instagram-auto-dm-identity';

async function runTests() {
  let passed = 0;
  function check(condition: boolean, label: string) {
    assert.ok(condition, `Failed: ${label}`);
    passed++;
    console.log(`PASS [${passed}]: ${label}`);
  }

  const wsAScope = encodeMetaTokenMetadata({
    tokenType: 'PAGE_ACCESS_TOKEN',
    scopes: 'pages_show_list,instagram_basic',
    linkedFacebookPageId: 'fb_page_1',
    metaUserId: 'fb_user_1',
    autoDmIgUserId: 'ig_autodm_111',
  });

  const candidates: WebhookCandidateAccount[] = [
    {
      id: 'acc_ws_a',
      workspaceId: 'ws_a',
      platformAccountId: 'ig_biz_111',
      token: {
        autoDmAccessToken: 'enc_token_a',
        scope: wsAScope,
      },
    },
    {
      id: 'acc_ws_b',
      workspaceId: 'ws_b',
      platformAccountId: 'ig_biz_222',
      token: {
        autoDmAccessToken: 'enc_token_b',
        scope: null,
      },
    },
  ];

  // 1. Unknown incoming Instagram ID -> fail closed (NOT_FOUND)
  {
    const res = selectVerifiedWebhookAccount('ig_unknown_999', candidates);
    check(res.account === null && res.reason === 'NOT_FOUND', 'Unknown incoming IG ID resolves to null');
  }

  // 2. Exact platformAccountId match
  {
    const res = selectVerifiedWebhookAccount('ig_biz_222', candidates);
    check(
      res.account?.id === 'acc_ws_b' && res.account.workspaceId === 'ws_b' && res.reason === 'MATCHED',
      'Exact platformAccountId match resolves the correct workspace account'
    );
  }

  // 3. Exact stored autoDmIgUserId match
  {
    const res = selectVerifiedWebhookAccount('ig_autodm_111', candidates);
    check(
      res.account?.id === 'acc_ws_a' && res.account.workspaceId === 'ws_a' && res.reason === 'MATCHED',
      'Exact stored autoDmIgUserId match resolves the correct workspace account'
    );
  }

  // 4. Duplicate matching accounts across different workspaces -> fail closed
  {
    const duplicateCandidates: WebhookCandidateAccount[] = [
      ...candidates,
      {
        id: 'acc_ws_c_dup',
        workspaceId: 'ws_c',
        platformAccountId: 'ig_biz_222',
        token: {
          autoDmAccessToken: 'enc_token_c',
          scope: null,
        },
      },
    ];
    const res = selectVerifiedWebhookAccount('ig_biz_222', duplicateCandidates);
    check(
      res.account === null && res.reason === 'AMBIGUOUS_MULTI_WORKSPACE' && res.matchCount === 2,
      'Duplicate matching accounts across workspaces fail closed without fanning out'
    );
  }

  // 5. Account without autoDmAccessToken is never resolved
  {
    const noTokenCandidates: WebhookCandidateAccount[] = [
      {
        id: 'acc_no_token',
        workspaceId: 'ws_x',
        platformAccountId: 'ig_biz_555',
        token: { autoDmAccessToken: null, scope: null },
      },
    ];
    const res = selectVerifiedWebhookAccount('ig_biz_555', noTokenCandidates);
    check(res.account === null && res.reason === 'NOT_FOUND', 'Account without autoDmAccessToken is rejected');
  }

  // 6. OAuth identity verification: rejects mismatched Instagram account
  {
    const mockFetchMismatch: FetchLike = async () =>
      new Response(JSON.stringify({ id: '999999', username: 'attacker_ig' }), { status: 200 });

    const result = await verifyInstagramAutoDmIdentity({
      accessToken: 'ig_token_test',
      expectedPlatformAccountId: '111111',
      expectedUsername: 'victim_ig',
      fetchImpl: mockFetchMismatch,
    });
    check(
      !result.verified && result.errorCode === 'IDENTITY_MISMATCH',
      'OAuth identity verification rejects mismatched Instagram ID and username'
    );
  }

  // 7. OAuth identity verification: rejects failed /me lookup
  {
    const mockFetchFail: FetchLike = async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid token' } }), { status: 401 });

    const result = await verifyInstagramAutoDmIdentity({
      accessToken: 'ig_token_bad',
      expectedPlatformAccountId: '111111',
      expectedUsername: 'victim_ig',
      fetchImpl: mockFetchFail,
    });
    check(
      !result.verified && result.errorCode === 'IDENTITY_FETCH_FAILED',
      'OAuth identity verification fails closed when /me lookup fails'
    );
  }

  // 8. OAuth identity verification: accepts verified identity & preserves existing metadata
  {
    const mockFetchMatch: FetchLike = async (_input, init) => {
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      check(auth === 'Bearer ig_token_good', 'Identity fetch sends token via Authorization Bearer header');
      return new Response(JSON.stringify({ id: 'ig_autodm_111', username: 'Victim_IG' }), { status: 200 });
    };

    const result = await verifyInstagramAutoDmIdentity({
      accessToken: 'ig_token_good',
      expectedPlatformAccountId: 'ig_biz_111',
      expectedUsername: 'victim_ig',
      fetchImpl: mockFetchMatch,
    });
    check(
      result.verified && result.igUserId === 'ig_autodm_111',
      'OAuth identity verification accepts verified username match when ID differs (IGSID vs IGID)'
    );

    const merged = mergeMetaTokenMetadata(wsAScope, { autoDmIgUserId: 'ig_autodm_new' });
    const parsed = parseMetaTokenMetadata(merged);
    check(
      parsed?.metaUserId === 'fb_user_1' &&
        parsed?.linkedFacebookPageId === 'fb_page_1' &&
        parsed?.autoDmIgUserId === 'ig_autodm_new',
      'mergeMetaTokenMetadata updates autoDmIgUserId while preserving existing metadata'
    );

    const mergedPlain = mergeMetaTokenMetadata('instagram_business_basic,instagram_business_content_publish', {
      autoDmIgUserId: 'ig_login_888',
    });
    const parsedPlain = parseMetaTokenMetadata(mergedPlain);
    check(
      parsedPlain?.scopes === 'instagram_business_basic,instagram_business_content_publish' &&
        parsedPlain?.autoDmIgUserId === 'ig_login_888',
      'mergeMetaTokenMetadata preserves plain string scopes when wrapping into JSON metadata'
    );
  }

  // 9. Structural verification of webhook & OAuth callback handlers
  {
    const root = path.join(__dirname, '..');
    const igWebhook = fs.readFileSync(path.join(root, 'app/api/webhooks/instagram/route.ts'), 'utf8');
    check(
      !igWebhook.includes('graph.instagram.com/v21.0/me?fields=id,username') &&
        !igWebhook.includes('ACCOUNT_MATCH_BY_TOKEN_USERNAME') &&
        igWebhook.includes('selectVerifiedWebhookAccount') &&
        igWebhook.includes('workspaceId: account.workspaceId') &&
        igWebhook.includes("getEnv('INSTAGRAM_APP_SECRET')"),
      'Instagram webhook removed /me cross-workspace loop & username match, enforces workspace scoping, and checks INSTAGRAM_APP_SECRET'
    );

    const igCallback = fs.readFileSync(
      path.join(root, 'app/api/oauth/instagram-auto-dm/callback/route.ts'),
      'utf8'
    );
    check(
      igCallback.includes('verifyInstagramAutoDmIdentity') &&
        igCallback.includes('mergeMetaTokenMetadata') &&
        igCallback.includes('getInstagramAutoDmCredentials') &&
        igCallback.includes('identity_mismatch'),
      'Instagram Auto DM OAuth callback enforces identity verification before saving token'
    );

    const igConnect = fs.readFileSync(
      path.join(root, 'app/api/oauth/instagram-auto-dm/connect/route.ts'),
      'utf8'
    );
    check(
      igConnect.includes('getInstagramAutoDmCredentials'),
      'Instagram Auto DM OAuth connect uses getInstagramAutoDmCredentials()'
    );
  }

  // 10. Auto DM credential resolution: dedicated AUTO_DM_INSTAGRAM_* vs INSTAGRAM_APP_* fallback
  {
    const prevEnv = {
      AUTO_DM_INSTAGRAM_APP_ID: process.env.AUTO_DM_INSTAGRAM_APP_ID,
      AUTO_DM_INSTAGRAM_APP_SECRET: process.env.AUTO_DM_INSTAGRAM_APP_SECRET,
      INSTAGRAM_APP_ID: process.env.INSTAGRAM_APP_ID,
      INSTAGRAM_APP_SECRET: process.env.INSTAGRAM_APP_SECRET,
    };
    try {
      process.env.AUTO_DM_INSTAGRAM_APP_ID = 'dedicated_id';
      process.env.AUTO_DM_INSTAGRAM_APP_SECRET = 'dedicated_secret';
      process.env.INSTAGRAM_APP_ID = 'fallback_id';
      process.env.INSTAGRAM_APP_SECRET = 'fallback_secret';

      const dedicated = getInstagramAutoDmCredentials();
      check(
        dedicated.appId === 'dedicated_id' && dedicated.appSecret === 'dedicated_secret',
        'getInstagramAutoDmCredentials() prefers AUTO_DM_INSTAGRAM_* when set'
      );

      delete process.env.AUTO_DM_INSTAGRAM_APP_ID;
      delete process.env.AUTO_DM_INSTAGRAM_APP_SECRET;
      const fallback = getInstagramAutoDmCredentials();
      check(
        fallback.appId === 'fallback_id' && fallback.appSecret === 'fallback_secret',
        'getInstagramAutoDmCredentials() falls back to INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET'
      );
    } finally {
      Object.entries(prevEnv).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  }

  // 11. Token encryption/decryption & Instagram Auto DM media request builder
  {
    const sampleToken = 'IGAA_test_sample_token_123456';
    const encrypted = encryptToken(sampleToken);
    check(encrypted !== sampleToken && encrypted.includes(':'), 'encryptToken produces iv:ciphertext');
    check(decryptToken(encrypted) === sampleToken, 'decryptToken roundtrips encrypted IG token');

    const reqAutoDm = buildInstagramMediaFetchRequest({
      encryptedAutoDmToken: encrypted,
      encryptedAccessToken: null,
      platformAccountId: '28899753056351501',
    });
    check(
      !('error' in reqAutoDm) &&
        reqAutoDm.url.startsWith('https://graph.instagram.com/v21.0/me/media') &&
        reqAutoDm.headers.Authorization === `Bearer ${sampleToken}` &&
        !reqAutoDm.url.includes('access_token='),
      'IG Auto DM media uses graph.instagram.com/v21.0/me/media with Authorization Bearer header'
    );

    const encFbToken = encryptToken('EAA_fb_page_token_123');
    const reqFbFallback = buildInstagramMediaFetchRequest({
      encryptedAutoDmToken: null,
      encryptedAccessToken: encFbToken,
      platformAccountId: '17841400000000000',
    });
    check(
      !('error' in reqFbFallback) &&
        reqFbFallback.url.startsWith('https://graph.facebook.com/') &&
        reqFbFallback.headers.Authorization === 'Bearer EAA_fb_page_token_123',
      'FB-linked IG accessToken fallback routes to graph.facebook.com with Authorization Bearer'
    );

    const reqIgFallback = buildInstagramMediaFetchRequest({
      encryptedAutoDmToken: null,
      encryptedAccessToken: encrypted,
      platformAccountId: '28899753056351501',
    });
    check(
      !('error' in reqIgFallback) &&
        reqIgFallback.url.startsWith('https://graph.instagram.com/v21.0/me/media'),
      'IG Login accessToken fallback routes to graph.instagram.com instead of graph.facebook.com'
    );
  }

  // 12. Dual IG ID mapping (App-Scoped ID 28899753056351501 <-> IG Business ID 17841414531982280)
  {
    const scopedCandidates = [
      {
        id: 'acc_postnexa',
        workspaceId: 'ws_1',
        platformAccountId: '28899753056351501',
        token: {
          autoDmAccessToken: 'enc_tok',
          scope: JSON.stringify({
            provider: 'META',
            tokenType: 'INSTAGRAM_USER_TOKEN',
            autoDmIgUserId: '28899753056351501',
            autoDmIgBusinessId: '17841414531982280',
          }),
        },
      },
      {
        id: 'acc_other_ws',
        workspaceId: 'ws_2',
        platformAccountId: '99999999999999999',
        token: {
          autoDmAccessToken: 'enc_tok_2',
          scope: JSON.stringify({
            provider: 'META',
            tokenType: 'INSTAGRAM_USER_TOKEN',
            autoDmIgUserId: '99999999999999999',
            autoDmIgBusinessId: '17841999999999999',
          }),
        },
      },
    ];

    const byBusinessId = selectVerifiedWebhookAccount('17841414531982280', scopedCandidates);
    check(
      byBusinessId.reason === 'MATCHED' && byBusinessId.account?.id === 'acc_postnexa',
      'Exact autoDmIgBusinessId (17841414531982280) resolves the correct workspace account'
    );

    const duplicateBusinessId = selectVerifiedWebhookAccount('17841414531982280', [
      ...scopedCandidates,
      {
        id: 'acc_dup_ws3',
        workspaceId: 'ws_3',
        platformAccountId: '88888888888888888',
        token: {
          autoDmAccessToken: 'enc_tok_3',
          scope: JSON.stringify({
            provider: 'META',
            tokenType: 'INSTAGRAM_USER_TOKEN',
            autoDmIgBusinessId: '17841414531982280',
          }),
        },
      },
    ]);
    check(
      duplicateBusinessId.reason === 'AMBIGUOUS_MULTI_WORKSPACE' && duplicateBusinessId.account === null,
      'Duplicate autoDmIgBusinessId across workspaces fails closed'
    );

    let capturedMeUrl = '';
    const dualIdVerify = await verifyInstagramAutoDmIdentity({
      accessToken: 'ig_token_123',
      expectedPlatformAccountId: '28899753056351501',
      expectedUsername: 'postnexa.online',
      fetchImpl: (async (input: RequestInfo | URL) => {
        capturedMeUrl = String(input);
        return new Response(
          JSON.stringify({
            id: '28899753056351501',
            user_id: '17841414531982280',
            username: 'postnexa.online',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    });
    check(
      capturedMeUrl.includes('fields=id,user_id,username') &&
        dualIdVerify.verified === true &&
        dualIdVerify.igUserId === '28899753056351501' &&
        dualIdVerify.igBusinessId === '17841414531982280',
      'verifyInstagramAutoDmIdentity fetches fields=id,user_id,username and returns both IG IDs'
    );

    const normalizedUsernameVerify = await verifyInstagramAutoDmIdentity({
      accessToken: 'ig_token_123',
      expectedPlatformAccountId: '28899753056351501',
      expectedUsername: '@postnexa.online',
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            id: '28899753056351501',
            user_id: '17841414531982280',
            username: 'postnexa.online',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch,
    });
    check(
      normalizedUsernameVerify.verified === true,
      'verifyInstagramAutoDmIdentity normalizes optional leading @ in expectedUsername'
    );
  }

  // 13. Safe OAuth JSON parsing (handles HTML <!DOCTYPE ...> without SyntaxError)
  {
    const htmlRes = new Response('<!DOCTYPE html><html><body>Error</body></html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    });
    const parsedHtml = await parseSafeOAuthJsonResponse(htmlRes);
    check(
      !parsedHtml.isJson && !parsedHtml.ok && parsedHtml.data === null && parsedHtml.status === 502,
      'parseSafeOAuthJsonResponse handles HTML <!DOCTYPE ...> without throwing SyntaxError'
    );

    const jsonRes = new Response(JSON.stringify({ access_token: 'IGAA_test' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const parsedJson = await parseSafeOAuthJsonResponse<{ access_token: string }>(jsonRes);
    check(
      parsedJson.isJson && parsedJson.ok && parsedJson.data?.access_token === 'IGAA_test',
      'parseSafeOAuthJsonResponse parses valid OAuth JSON cleanly'
    );

    const callbackSrc = fs.readFileSync(
      path.join(__dirname, '../app/api/oauth/instagram-auto-dm/callback/route.ts'),
      'utf8'
    );
    check(
      callbackSrc.includes('parseSafeOAuthJsonResponse') &&
        callbackSrc.includes('autoDmIgBusinessId'),
      'IG Auto DM callback uses parseSafeOAuthJsonResponse and persists autoDmIgBusinessId'
    );
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
