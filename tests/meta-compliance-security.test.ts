import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  verifyMetaWebhookSignature,
  parseAndVerifyMetaSignedRequest,
  selectVerifiedFacebookWebhookAccount,
} from '../lib/meta-webhook-security';
import { isAuthorizedMetaLiveAccount } from '../lib/meta-publishing-guard';

function makeSignedRequest(payload: Record<string, unknown>, secret: string): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const encodedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest('base64url');
  return `${encodedSig}.${encodedPayload}`;
}

function runTests() {
  let passed = 0;
  function check(condition: boolean, label: string) {
    assert.ok(condition, `Failed: ${label}`);
    passed++;
    console.log(`PASS [${passed}]: ${label}`);
  }

  const secret = 'test_meta_app_secret_123456';
  const rawBody = JSON.stringify({ object: 'page', entry: [{ id: '123' }] });
  const validSig = `sha256=${crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;

  // 1. Webhook signature verification
  check(
    verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: validSig,
      appSecret: secret,
      nodeEnv: 'production',
      allowUnverifiedDev: false,
    }).valid === true,
    'Accepts valid HMAC-SHA256 webhook signature in production'
  );

  check(
    verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: undefined,
      appSecret: secret,
      nodeEnv: 'production',
      allowUnverifiedDev: true,
    }).status === 401,
    'Rejects missing X-Hub-Signature-256 in production even if allowUnverifiedDev is true'
  );

  check(
    verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: validSig,
      appSecret: undefined,
      nodeEnv: 'production',
      allowUnverifiedDev: true,
    }).status === 500,
    'Fails closed (500) in production when appSecret is missing'
  );

  check(
    verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: 'sha256=deadbeef',
      appSecret: secret,
      nodeEnv: 'production',
      allowUnverifiedDev: false,
    }).status === 401,
    'Rejects length-mismatched invalid signature with 401 instead of throwing'
  );

  check(
    verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: `sha256=${'0'.repeat(64)}`,
      appSecret: secret,
      nodeEnv: 'development',
      allowUnverifiedDev: true,
    }).status === 401,
    'Rejects invalid signature even in development when header is present'
  );

  check(
    verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: undefined,
      appSecret: secret,
      nodeEnv: 'development',
      allowUnverifiedDev: true,
    }).valid === true,
    'Allows unsigned webhook only in non-production when explicitly opted in'
  );

  // 2. Meta signed_request verification (Data Deletion Callback)
  const validSignedReq = makeSignedRequest(
    { user_id: '987654321', algorithm: 'HMAC-SHA256', issued_at: 1700000000 },
    secret
  );
  const parsed = parseAndVerifyMetaSignedRequest(validSignedReq, secret);
  check(parsed?.user_id === '987654321', 'Parses and verifies valid Meta signed_request');

  check(
    parseAndVerifyMetaSignedRequest(validSignedReq, 'wrong_secret') === null,
    'Rejects Meta signed_request with wrong app secret'
  );

  const [sigPart] = validSignedReq.split('.');
  const tamperedPayload = Buffer.from(JSON.stringify({ user_id: 'attacker' }), 'utf8').toString('base64url');
  check(
    parseAndVerifyMetaSignedRequest(`${sigPart}.${tamperedPayload}`, secret) === null,
    'Rejects tampered Meta signed_request payload'
  );

  check(
    parseAndVerifyMetaSignedRequest('malformed', secret) === null,
    'Rejects malformed signed_request'
  );

  // 3. Structural & Route Security Verification
  const root = path.join(__dirname, '..');
  check(fs.existsSync(path.join(root, 'app/privacy/page.tsx')), 'Privacy Policy page exists');
  check(fs.existsSync(path.join(root, 'app/terms/page.tsx')), 'Terms of Service page exists');
  check(fs.existsSync(path.join(root, 'app/data-deletion/page.tsx')), 'Data Deletion status page exists');
  check(
    fs.existsSync(path.join(root, 'app/api/webhooks/meta/data-deletion/route.ts')),
    'Meta Data Deletion Callback route exists'
  );

  const fbWebhook = fs.readFileSync(path.join(root, 'app/api/webhooks/facebook/route.ts'), 'utf8');
  const igWebhook = fs.readFileSync(path.join(root, 'app/api/webhooks/instagram/route.ts'), 'utf8');
  check(fbWebhook.includes('verifyMetaWebhookSignature'), 'Facebook webhook uses verifyMetaWebhookSignature');
  check(igWebhook.includes('verifyMetaWebhookSignature'), 'Instagram webhook uses verifyMetaWebhookSignature');

  const igAutoDmCb = fs.readFileSync(
    path.join(root, 'app/api/oauth/instagram-auto-dm/callback/route.ts'),
    'utf8'
  );
  check(
    igAutoDmCb.includes('oauthState.consumedAt') &&
      igAutoDmCb.includes('oauthState.expiresAt') &&
      igAutoDmCb.includes('consumeResult.count !== 1'),
    'Instagram Auto DM OAuth callback enforces consumedAt, expiresAt, and atomic state consumption'
  );

  const refreshStatus = fs.readFileSync(
    path.join(root, 'app/api/posts/[id]/refresh-status/route.ts'),
    'utf8'
  );
  check(
    refreshStatus.includes('workspaceId: session.workspaceId') &&
      /contentPost:\s*\{\s*workspaceId:\s*session\.workspaceId/.test(refreshStatus),
    'refresh-status scopes platformPost fallback to session.workspaceId'
  );

  // 4. Facebook Webhook Account Resolution & Tenant Isolation
  const fbSingle = selectVerifiedFacebookWebhookAccount('page_1', [
    { id: 'fb1', workspaceId: 'ws1', platformAccountId: 'page_1', token: { accessToken: 'enc1' } },
  ]);
  check(
    fbSingle.reason === 'MATCHED' && fbSingle.account?.id === 'fb1',
    'Facebook webhook resolves single matching CONNECTED Page'
  );

  const fbDup = selectVerifiedFacebookWebhookAccount('page_1', [
    { id: 'fb1', workspaceId: 'ws1', platformAccountId: 'page_1', token: { accessToken: 'enc1' } },
    { id: 'fb2', workspaceId: 'ws2', platformAccountId: 'page_1', token: { accessToken: 'enc2' } },
  ]);
  check(
    fbDup.reason === 'AMBIGUOUS_MULTI_WORKSPACE' && fbDup.account === null && fbDup.matchCount === 2,
    'Facebook webhook fails closed when same Page is connected across multiple workspaces'
  );

  const fbNoToken = selectVerifiedFacebookWebhookAccount('page_1', [
    { id: 'fb1', workspaceId: 'ws1', platformAccountId: 'page_1', token: { accessToken: null } },
  ]);
  check(
    fbNoToken.reason === 'NOT_FOUND' && fbNoToken.account === null,
    'Facebook webhook rejects Page without accessToken'
  );

  check(
    fbWebhook.includes('selectVerifiedFacebookWebhookAccount') &&
      fbWebhook.includes('workspaceId: account.workspaceId') &&
      fbWebhook.includes("err?.code === 'P2002'"),
    'Facebook webhook route uses fail-closed resolution, workspace scoping, and atomic P2002 idempotency'
  );

  // 5. ID-Pinned Meta Publishing Guard Tests
  const disabledEnv = {
    ALLOW_META_LIVE_PUBLISH: 'false',
    FACEBOOK_LIVE_ACCOUNT_ID: '1372935139232832',
    INSTAGRAM_LIVE_ACCOUNT_ID: '28899753056351501',
  };
  check(
    !isAuthorizedMetaLiveAccount(
      { platform: 'FACEBOOK', platformAccountId: '1372935139232832', name: 'Digital Vibes Hub' },
      disabledEnv
    ) &&
      !isAuthorizedMetaLiveAccount(
        { platform: 'INSTAGRAM', platformAccountId: '28899753056351501', username: 'postnexa.online' },
        disabledEnv
      ),
    'Meta publishing guard blocks even test accounts when ALLOW_META_LIVE_PUBLISH is false'
  );

  const controlledEnv = {
    ALLOW_META_LIVE_PUBLISH: 'true',
    FACEBOOK_LIVE_ACCOUNT_ID: '1372935139232832',
    FACEBOOK_LIVE_PAGE_NAME: 'Digital Vibes Hub',
    INSTAGRAM_LIVE_ACCOUNT_ID: '28899753056351501',
    INSTAGRAM_LIVE_USERNAME: 'postnexa.online',
  };
  check(
    isAuthorizedMetaLiveAccount(
      { platform: 'FACEBOOK', platformAccountId: '1372935139232832', name: 'Digital Vibes Hub' },
      controlledEnv
    ) &&
      isAuthorizedMetaLiveAccount(
        { platform: 'INSTAGRAM', platformAccountId: '28899753056351501', username: 'postnexa.online' },
        controlledEnv
      ),
    'Meta publishing guard allows pinned test FB Page and IG account when ALLOW_META_LIVE_PUBLISH is true'
  );

  check(
    !isAuthorizedMetaLiveAccount(
      { platform: 'FACEBOOK', platformAccountId: '9999999999999999', name: 'Digital Vibes Hub' },
      controlledEnv
    ) &&
      !isAuthorizedMetaLiveAccount(
        { platform: 'INSTAGRAM', platformAccountId: '8888888888888888', username: 'postnexa.online' },
        controlledEnv
      ),
    'Meta publishing guard blocks non-test customer accounts even with matching Page name or username'
  );

  const wranglerProd = fs.readFileSync(path.join(root, 'wrangler.production.jsonc'), 'utf8');
  check(
    wranglerProd.includes('"FACEBOOK_LIVE_ACCOUNT_ID": "1372935139232832"') &&
      wranglerProd.includes('"INSTAGRAM_LIVE_ACCOUNT_ID": "28899753056351501"') &&
      wranglerProd.includes('"DISABLE_REAL_PUBLISHING": "true"') &&
      wranglerProd.includes('"ALLOW_META_LIVE_PUBLISH": "false"'),
    'wrangler.production.jsonc pins test account IDs while preserving DISABLE_REAL_PUBLISHING=true and ALLOW_META_LIVE_PUBLISH=false'
  );

  const fbRouteForPrivateReply = fs.readFileSync(
    path.join(root, 'app/api/webhooks/facebook/route.ts'),
    'utf8'
  );
  check(
    fbRouteForPrivateReply.includes('/${pageId}/messages') &&
      fbRouteForPrivateReply.includes('comment_id: commentId') &&
      !fbRouteForPrivateReply.includes('/private_replies'),
    'Facebook webhook sends private replies via /{pageId}/messages with recipient.comment_id instead of deprecated /private_replies'
  );

  console.log(`\nAll ${passed} Meta compliance & security tests passed.`);
}

runTests();
