import assert from 'assert';
import { revokeYouTubeToken, exchangeYouTubeCodeForToken, YouTubeOAuthError } from '../lib/youtube-oauth';
import { DEMO_SOCIAL_ACCOUNTS } from '../lib/platforms';
import { generateGoogleAuthState, verifyGoogleAuthState, GOOGLE_AUTH_STATE_COOKIE, GOOGLE_AUTH_STATE_TTL_MS } from '../lib/google-auth-state';
import { encryptToken } from '../lib/crypto';
import prisma from '../lib/prisma';
import { DELETE as deleteAccountRoute } from '../app/api/accounts/route';
import { signSessionToken, AUTH_COOKIE_NAME } from '../lib/auth';
import { createOAuthCallbackResponse } from '../lib/oauth-callback';
import { NextRequest } from 'next/server';
import crypto from 'crypto';

// Setup environment for testing
process.env.ENCRYPTION_KEY = '01234567890123456789012345678901';
process.env.JWT_SECRET = 'test_jwt_secret_for_postnexa_compliance_testing_12345';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret-xyz';
process.env.NEXTAUTH_SECRET = process.env.JWT_SECRET;

async function runTests() {
  console.log('================================================================');
  console.log(' POSTNEXA GOOGLE OAUTH COMPLIANCE REMEDIATION TEST SUITE        ');
  console.log('================================================================\n');

  const originalFetch = global.fetch;

  try {
    // -------------------------------------------------------------------------
    // TEST GROUP 1: YouTube Token Revocation (lib/youtube-oauth.ts)
    // -------------------------------------------------------------------------
    console.log('[TEST GROUP 1] Testing YouTube Token Revocation utility...');

    // 1a: Successful revocation (Google returns 200 OK)
    {
      let fetchCalled = false;
      let requestedUrl = '';
      let requestedMethod = '';
      let requestBody = '';

      global.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        fetchCalled = true;
        requestedUrl = input.toString();
        requestedMethod = init?.method || 'GET';
        requestBody = init?.body ? init.body.toString() : '';
        return {
          ok: true,
          status: 200,
          json: async () => ({}),
        } as any;
      };

      const result = await revokeYouTubeToken('ya29.sample_refresh_token_to_revoke_123');
      assert.strictEqual(result, true, 'revokeYouTubeToken should return true on 200 OK');
      assert.strictEqual(fetchCalled, true, 'fetch should have been invoked');
      assert.strictEqual(requestedUrl, 'https://oauth2.googleapis.com/revoke', 'URL must match Google revocation endpoint');
      assert.strictEqual(requestedMethod, 'POST', 'HTTP method must be POST');
      assert.strictEqual(requestBody.includes('token=ya29.sample_refresh_token_to_revoke_123'), true, 'Body must contain form-encoded token');
      console.log('  ✓ 1a: Returns true and dispatches correct POST request on Google 200 OK');
    }

    // 1b: Google returns error status (e.g. 400 invalid_token / expired)
    {
      global.fetch = async () => {
        return {
          ok: false,
          status: 400,
          json: async () => ({ error: 'invalid_token', error_description: 'Token has been expired or revoked.' }),
        } as any;
      };

      const result = await revokeYouTubeToken('ya29.already_revoked_token');
      assert.strictEqual(result, false, 'revokeYouTubeToken should return false without throwing on non-200');
      console.log('  ✓ 1b: Gracefully handles 400 non-200 responses without throwing');
    }

    // 1c: Network error / exception during fetch
    {
      global.fetch = async () => {
        throw new Error('ECONNRESET connection closed');
      };

      const result = await revokeYouTubeToken('ya29.network_error_token');
      assert.strictEqual(result, false, 'revokeYouTubeToken should return false on network error');
      console.log('  ✓ 1c: Gracefully catches network errors and returns false without throwing');
    }

    // 1d: Empty, blank or whitespace token
    {
      let fetchInvoked = false;
      global.fetch = async () => {
        fetchInvoked = true;
        return {} as any;
      };

      const resEmpty = await revokeYouTubeToken('');
      const resNull = await revokeYouTubeToken(null as any);
      const resWhitespace = await revokeYouTubeToken('   ');

      assert.strictEqual(resEmpty, false);
      assert.strictEqual(resNull, false);
      assert.strictEqual(resWhitespace, false);
      assert.strictEqual(fetchInvoked, false, 'Should not dispatch network request for empty token');
      console.log('  ✓ 1d: Rejects empty or null tokens without making network requests');
    }

    // -------------------------------------------------------------------------
    // TEST GROUP 2: OAuth Scope Validation (lib/youtube-oauth.ts)
    // -------------------------------------------------------------------------
    console.log('\n[TEST GROUP 2] Testing OAuth Scope Validation in exchangeYouTubeCodeForToken...');

    // 2a: Both youtube.upload and youtube.readonly granted
    {
      global.fetch = async (input: RequestInfo | URL) => {
        const url = input.toString();
        if (url.includes('oauth2.googleapis.com/token')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              access_token: 'valid_access_token_abc',
              refresh_token: 'valid_refresh_token_xyz',
              expires_in: 3600,
              scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
            }),
          } as any;
        }
        return { ok: false, status: 404, json: async () => ({}) } as any;
      };

      const tokenResult = await exchangeYouTubeCodeForToken('valid_auth_code_123');
      assert.strictEqual(tokenResult.accessToken, 'valid_access_token_abc');
      assert.strictEqual(tokenResult.refreshToken, 'valid_refresh_token_xyz');
      assert.strictEqual(tokenResult.scopes.includes('youtube.upload'), true);
      console.log('  ✓ 2a: Successfully exchanges token when youtube.upload is present');
    }

    // 2b: Missing youtube.upload scope (only readonly granted) -> throws INSUFFICIENT_SCOPES 403
    {
      global.fetch = async (input: RequestInfo | URL) => {
        const url = input.toString();
        if (url.includes('oauth2.googleapis.com/token')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              access_token: 'partial_access_token',
              refresh_token: 'partial_refresh_token',
              expires_in: 3600,
              scope: 'https://www.googleapis.com/auth/youtube.readonly',
            }),
          } as any;
        }
        return { ok: false, status: 404, json: async () => ({}) } as any;
      };

      let threw = false;
      try {
        await exchangeYouTubeCodeForToken('auth_code_missing_upload');
      } catch (err: any) {
        threw = true;
        assert(err instanceof YouTubeOAuthError, 'Must be instance of YouTubeOAuthError');
        assert.strictEqual(err.code, 'INSUFFICIENT_SCOPES');
        assert.strictEqual(err.status, 403);
        assert.strictEqual(err.message.includes('upload permission was not granted'), true);
      }
      assert.strictEqual(threw, true, 'Must throw INSUFFICIENT_SCOPES error');
      console.log('  ✓ 2b: Throws INSUFFICIENT_SCOPES (403) when youtube.upload is missing');
    }

    // 2c: Empty scope response
    {
      global.fetch = async (input: RequestInfo | URL) => {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: 'access_token_no_scope',
            refresh_token: 'refresh_token_no_scope',
            expires_in: 3600,
            scope: '',
          }),
        } as any;
      };

      let threw = false;
      try {
        await exchangeYouTubeCodeForToken('auth_code_empty_scope');
      } catch (err: any) {
        threw = true;
        assert(err instanceof YouTubeOAuthError);
        assert.strictEqual(err.code, 'INSUFFICIENT_SCOPES');
      }
      assert.strictEqual(threw, true, 'Must throw on empty scope');
      console.log('  ✓ 2c: Throws INSUFFICIENT_SCOPES when scope is empty');
    }

    // -------------------------------------------------------------------------
    // TEST GROUP 3: Demo Scope Parity (lib/platforms.ts)
    // -------------------------------------------------------------------------
    console.log('\n[TEST GROUP 3] Testing Demo Scope Parity in lib/platforms.ts...');

    {
      const youtubeDemo = DEMO_SOCIAL_ACCOUNTS.find(acc => acc.platform === 'YOUTUBE');
      assert(youtubeDemo, 'YouTube demo account must exist in DEMO_SOCIAL_ACCOUNTS');
      assert(youtubeDemo.scope, 'YouTube demo account must have scope defined');

      const scopes = youtubeDemo.scope.split(/\s+/);
      const hasUpload = scopes.includes('https://www.googleapis.com/auth/youtube.upload');
      const hasReadonly = scopes.includes('https://www.googleapis.com/auth/youtube.readonly');

      assert.strictEqual(hasUpload, true, 'Demo account must include youtube.upload');
      assert.strictEqual(hasReadonly, true, 'Demo account must include youtube.readonly');
      console.log('  ✓ 3a: Demo YouTube account includes both youtube.upload and youtube.readonly');
    }

    // -------------------------------------------------------------------------
    // TEST GROUP 4: Google Sign-In CSRF Protection (lib/google-auth-state.ts)
    // -------------------------------------------------------------------------
    console.log('\n[TEST GROUP 4] Testing Google Sign-In CSRF State Protection...');

    // 4a: State generation format and TTL
    {
      const { state, maxAge } = generateGoogleAuthState();
      assert.strictEqual(typeof state, 'string');
      assert.strictEqual(maxAge, Math.floor(GOOGLE_AUTH_STATE_TTL_MS / 1000));
      const parts = state.split('.');
      assert.strictEqual(parts.length, 3, 'State must have 3 parts: nonce, timestamp, signature');
      assert.strictEqual(parts[0].length, 64, 'Nonce must be 32 bytes hex (64 chars)');
      const ts = parseInt(parts[1], 10);
      assert.strictEqual(isNaN(ts), false, 'Timestamp must be a valid integer');
      assert(Date.now() - ts < 5000, 'Timestamp must be fresh');
      console.log('  ✓ 4a: Generates valid state structure with 32-byte nonce, timestamp, and signature');
    }

    // 4b: Valid verification
    {
      const { state } = generateGoogleAuthState();
      const verification = verifyGoogleAuthState(state, state);
      assert.strictEqual(verification.valid, true);
      assert.strictEqual(verification.error, undefined);
      console.log('  ✓ 4b: Verifies successfully when state and cookie match');
    }

    // 4c: Missing parameters
    {
      assert.strictEqual(verifyGoogleAuthState(null, 'cookie').valid, false);
      assert.strictEqual(verifyGoogleAuthState('param', null).valid, false);
      assert.strictEqual(verifyGoogleAuthState('', '').valid, false);
      console.log('  ✓ 4c: Correctly rejects missing state parameter or cookie');
    }

    // 4d: Mismatched state (CSRF attack attempt)
    {
      const state1 = generateGoogleAuthState().state;
      const state2 = generateGoogleAuthState().state;
      const result = verifyGoogleAuthState(state1, state2);
      assert.strictEqual(result.valid, false);
      assert.strictEqual(result.error, 'state_mismatch');
      console.log('  ✓ 4d: Rejects mismatched state parameter vs cookie (CSRF defense)');
    }

    // 4e: Tampered HMAC signature
    {
      const { state } = generateGoogleAuthState();
      const parts = state.split('.');
      const tamperedSignature = crypto.randomBytes(32).toString('hex');
      const tamperedState = `${parts[0]}.${parts[1]}.${tamperedSignature}`;

      const result = verifyGoogleAuthState(tamperedState, tamperedState);
      assert.strictEqual(result.valid, false);
      assert.strictEqual(result.error, 'invalid_signature');
      console.log('  ✓ 4e: Detects and rejects tampered HMAC signatures');
    }

    // 4f: Expired state (>10 minutes)
    {
      const nonce = crypto.randomBytes(32).toString('hex');
      const expiredTimestamp = (Date.now() - 11 * 60 * 1000).toString(); // 11 mins ago
      const secret = process.env.JWT_SECRET!;
      const sig = crypto.createHmac('sha256', secret).update(`${nonce}:${expiredTimestamp}`).digest('hex');
      const expiredState = `${nonce}.${expiredTimestamp}.${sig}`;

      const result = verifyGoogleAuthState(expiredState, expiredState);
      assert.strictEqual(result.valid, false);
      assert.strictEqual(result.error, 'state_expired');
      console.log('  ✓ 4f: Correctly rejects expired state (>10 min TTL)');
    }

    // -------------------------------------------------------------------------
    // TEST GROUP 5: DELETE /api/accounts Revocation Integration
    // -------------------------------------------------------------------------
    console.log('\n[TEST GROUP 5] Testing DELETE /api/accounts token revocation integration...');

    // Save Prisma original methods
    const originalSocialAccountFindFirst = prisma.socialAccount.findFirst;
    const originalSocialAccountDelete = prisma.socialAccount.delete;

    try {
      // 5a: Successful revocation before DB deletion
      {
        let revocationRevokedWithToken = '';
        global.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
          if (input.toString().includes('oauth2.googleapis.com/revoke')) {
            const body = init?.body?.toString() || '';
            const match = body.match(/token=([^&]+)/);
            if (match) revocationRevokedWithToken = decodeURIComponent(match[1]);
            return { ok: true, status: 200, json: async () => ({}) } as any;
          }
          return { ok: false, status: 404, json: async () => ({}) } as any;
        };

        const rawRefreshToken = 'ya29.sample_refresh_token_to_delete';
        const encryptedRefreshToken = encryptToken(rawRefreshToken);

        let deleteCalledWithId = '';

        (prisma.socialAccount as any).findFirst = async () => ({
          id: 'acc_yt_to_delete_1',
          platform: 'YOUTUBE',
          workspaceId: 'ws_test_123',
          token: {
            refreshToken: encryptedRefreshToken,
            accessToken: null,
          },
        });

        (prisma.socialAccount as any).delete = async ({ where }: any) => {
          deleteCalledWithId = where.id;
          return { id: where.id };
        };

        // Mock NextRequest and session
        const req = new NextRequest('http://localhost:3000/api/accounts?id=acc_yt_to_delete_1', {
          method: 'DELETE',
        });

        // Set session cookie
        const sessionToken = signSessionToken({
          userId: 'user_123',
          email: 'test@example.com',
          workspaceId: 'ws_test_123',
        });
        req.cookies.set(AUTH_COOKIE_NAME, sessionToken);

        const response = await deleteAccountRoute(req);
        assert.strictEqual(response.status, 200);
        const data = await response.json();
        assert.strictEqual(data.success, true);
        assert.strictEqual(revocationRevokedWithToken, rawRefreshToken, 'Revocation must be called with decrypted refresh token');
        assert.strictEqual(deleteCalledWithId, 'acc_yt_to_delete_1', 'Database record must be deleted after revocation');
        console.log('  ✓ 5a: Revokes token with Google and deletes socialAccount on disconnect');
      }

      // 5b: Revocation network failure does NOT block account deletion
      {
        global.fetch = async () => {
          throw new Error('Google OAuth revocation network outage');
        };

        let deleteCalledWithId = '';
        (prisma.socialAccount as any).findFirst = async () => ({
          id: 'acc_yt_to_delete_2',
          platform: 'YOUTUBE',
          workspaceId: 'ws_test_123',
          token: {
            refreshToken: encryptToken('ya29.network_outage_token'),
            accessToken: null,
          },
        });

        (prisma.socialAccount as any).delete = async ({ where }: any) => {
          deleteCalledWithId = where.id;
          return { id: where.id };
        };

        const req = new NextRequest('http://localhost:3000/api/accounts?id=acc_yt_to_delete_2', {
          method: 'DELETE',
        });
        req.cookies.set(AUTH_COOKIE_NAME, signSessionToken({
          userId: 'user_123',
          email: 'test@example.com',
          workspaceId: 'ws_test_123',
        }));

        const response = await deleteAccountRoute(req);
        assert.strictEqual(response.status, 200);
        const data = await response.json();
        assert.strictEqual(data.success, true);
        assert.strictEqual(deleteCalledWithId, 'acc_yt_to_delete_2', 'Account must still be deleted despite revocation network failure');
        console.log('  ✓ 5b: Safely proceeds with database deletion if Google revocation endpoint fails');
      }

      // 5c: Non-YouTube platform (e.g. TIKTOK or INSTAGRAM) does NOT invoke Google revocation
      {
        let revocationInvoked = false;
        global.fetch = async (input: RequestInfo | URL) => {
          if (input.toString().includes('oauth2.googleapis.com/revoke')) {
            revocationInvoked = true;
          }
          return { ok: true, json: async () => ({}) } as any;
        };

        (prisma.socialAccount as any).findFirst = async () => ({
          id: 'acc_ig_to_delete',
          platform: 'INSTAGRAM',
          workspaceId: 'ws_test_123',
          token: {
            accessToken: encryptToken('ig_access_token_123'),
          },
        });

        (prisma.socialAccount as any).delete = async () => ({ id: 'acc_ig_to_delete' });

        const req = new NextRequest('http://localhost:3000/api/accounts?id=acc_ig_to_delete', {
          method: 'DELETE',
        });
        req.cookies.set(AUTH_COOKIE_NAME, signSessionToken({
          userId: 'user_123',
          email: 'test@example.com',
          workspaceId: 'ws_test_123',
        }));

        const response = await deleteAccountRoute(req);
        assert.strictEqual(response.status, 200);
        assert.strictEqual(revocationInvoked, false, 'Non-YouTube platforms must not invoke Google token revocation');
        console.log('  ✓ 5c: Non-YouTube account disconnect does not trigger Google revocation');
      }
    } finally {
      prisma.socialAccount.findFirst = originalSocialAccountFindFirst;
      prisma.socialAccount.delete = originalSocialAccountDelete;
    }

    // -------------------------------------------------------------------------
    // TEST GROUP 6: YouTube OAuth Callback & Scope Normalization Verification
    // -------------------------------------------------------------------------
    console.log('\n[TEST GROUP 6] Testing YouTube OAuth Callback & Scope Normalization...');

    // 6a: Error callback response formats youtube_error
    {
      const response = createOAuthCallbackResponse('YOUTUBE', false, 'insufficient_scopes', 'https://app.postnexa.world');
      const location = response.headers.get('Location') || '';
      assert.strictEqual(location.includes('youtube_error=insufficient_scopes'), true, 'Must set youtube_error parameter');
      const body = await response.text();
      assert.strictEqual(body.includes('insufficient_scopes'), true, 'Must include error in postMessage payload');
      console.log('  ✓ 6a: Callback properly formats youtube_error=insufficient_scopes in fallback and postMessage');
    }

    // 6b: Success callback response formats youtube_connected
    {
      const response = createOAuthCallbackResponse('YOUTUBE', true, undefined, 'https://app.postnexa.world');
      const location = response.headers.get('Location') || '';
      assert.strictEqual(location.includes('connected=youtube'), true);
      assert.strictEqual(location.includes('youtube_connected=1'), true);
      console.log('  ✓ 6b: Success callback formats connected=youtube&youtube_connected=1');
    }

    // 6c: Scope validation with mixed case and multiple whitespace
    {
      global.fetch = async (input: RequestInfo | URL) => {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: 'valid_access_token_mixed_case',
            refresh_token: 'valid_refresh_token_mixed_case',
            expires_in: 3600,
            scope: 'openid   https://www.googleapis.com/auth/YouTube.Upload   https://www.googleapis.com/auth/youtube.readonly',
          }),
        } as any;
      };

      const result = await exchangeYouTubeCodeForToken('code_with_mixed_case_scopes');
      assert.strictEqual(result.accessToken, 'valid_access_token_mixed_case');
      console.log('  ✓ 6c: Successfully validates scope with mixed casing and multiple spaces');
    }

    // 6d: Scope validation rejects when upload scope is prefix but not actual upload scope
    {
      global.fetch = async () => {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: 'bogus_token',
            scope: 'https://www.googleapis.com/auth/youtube.upload.bogus_subscope',
          }),
        } as any;
      };

      let threw = false;
      try {
        await exchangeYouTubeCodeForToken('code_with_bogus_subscope');
      } catch (err: any) {
        threw = true;
        assert.strictEqual(err.code, 'INSUFFICIENT_SCOPES');
      }
      assert.strictEqual(threw, true);
      console.log('  ✓ 6d: Correctly rejects non-matching scope prefixes');
    }

    console.log('\n================================================================');
    console.log(' ALL 18 COMPLIANCE REMEDIATION TEST ASSERTIONS PASSED!           ');
    console.log('================================================================\n');

  } finally {
    global.fetch = originalFetch;
  }
}

runTests().catch(err => {
  console.error('\n❌ Test suite failed:', err);
  process.exit(1);
});
