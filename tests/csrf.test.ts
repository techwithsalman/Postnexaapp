import { describe, it } from 'node:test';
import assert from 'node:assert';
import { NextRequest } from 'next/server';
import { 
  verifyCsrfOrigin, 
  generateCsrfToken, 
  verifyCsrfToken,
  isAllowedOrigin 
} from '../lib/csrf';
import { AUTH_COOKIE_NAME } from '../lib/auth';

describe('CSRF Security & Origin Verification Suite', () => {
  const dummySessionToken = 'test-session-token-for-super-admin-12345';
  const validCsrfToken = generateCsrfToken(dummySessionToken);

  it('1. Allows safe HTTP methods (GET, HEAD, OPTIONS) without origin', () => {
    const getReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'GET',
    });
    assert.strictEqual(verifyCsrfOrigin(getReq), true);

    const headReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'HEAD',
    });
    assert.strictEqual(verifyCsrfOrigin(headReq), true);

    const optionsReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'OPTIONS',
    });
    assert.strictEqual(verifyCsrfOrigin(optionsReq), true);
  });

  it('2. Allows Netlify production origin when reverse proxy sets internal req.url', () => {
    const prodReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'POST',
      headers: {
        origin: 'https://postnexaapp.netlify.app',
        referer: 'https://postnexaapp.netlify.app/super-admin/users/test-id',
        'x-forwarded-host': 'postnexaapp.netlify.app',
        'x-forwarded-proto': 'https',
      },
    });
    assert.strictEqual(verifyCsrfOrigin(prodReq), true, 'Netlify production origin must pass');
  });

  it('3. Allows local development same-origin requests', () => {
    const localReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3000',
        referer: 'http://localhost:3000/super-admin/users/test-id',
      },
    });
    assert.strictEqual(verifyCsrfOrigin(localReq), true, 'Localhost 3000 must pass');
  });

  it('4. Allows requests with valid authenticated session X-CSRF-Token', () => {
    const authReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'POST',
      headers: {
        'x-csrf-token': validCsrfToken,
        cookie: `${AUTH_COOKIE_NAME}=${dummySessionToken}`,
      },
    });
    assert.strictEqual(verifyCsrfOrigin(authReq), true, 'Valid authenticated X-CSRF-Token must pass');
  });

  it('5. Allows requests with valid double-submit CSRF cookie & header', () => {
    const doubleSubmitToken = 'custom-double-submit-random-csrf-token-abc';
    const req = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'POST',
      headers: {
        'x-csrf-token': doubleSubmitToken,
        cookie: `postnexa_csrf_token=${doubleSubmitToken}`,
      },
    });
    assert.strictEqual(verifyCsrfOrigin(req), true, 'Valid double-submit cookie must pass');
  });

  it('6. Strictly rejects forged or invalid X-CSRF-Token', () => {
    const forgedReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'POST',
      headers: {
        'x-csrf-token': 'attacker-forged-fake-csrf-token-999',
        cookie: `${AUTH_COOKIE_NAME}=${dummySessionToken}`,
      },
    });
    assert.strictEqual(verifyCsrfOrigin(forgedReq), false, 'Forged X-CSRF-Token must be rejected');
  });

  it('7. Strictly rejects POST/PATCH with missing CSRF token and missing Origin/Referer', () => {
    const blankPostReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'POST',
    });
    assert.strictEqual(verifyCsrfOrigin(blankPostReq), false, 'POST with no origin/token must be rejected');

    const blankPatchReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'PATCH',
    });
    assert.strictEqual(verifyCsrfOrigin(blankPatchReq), false, 'PATCH with no origin/token must be rejected');
  });

  it('8. Strictly rejects cross-origin attacks from external malicious domains', () => {
    const evilReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'POST',
      headers: {
        origin: 'https://evil-attacker-site.com',
        referer: 'https://evil-attacker-site.com/exploit',
      },
    });
    assert.strictEqual(verifyCsrfOrigin(evilReq), false, 'Malicious origin must be rejected');
  });

  it('9. Strictly rejects cross-origin attacks from app.techwithsalman.online', () => {
    const twsReq = new NextRequest('http://localhost:3000/api/super-admin/users/test-id', {
      method: 'POST',
      headers: {
        origin: 'https://app.techwithsalman.online',
        referer: 'https://app.techwithsalman.online/dashboard',
      },
    });
    assert.strictEqual(verifyCsrfOrigin(twsReq), false, 'techwithsalman origin must be rejected');
  });

  it('10. Timing-safe verification correctly handles equal and non-equal tokens', () => {
    assert.strictEqual(verifyCsrfToken(validCsrfToken, dummySessionToken), true);
    assert.strictEqual(verifyCsrfToken('tampered', dummySessionToken), false);
    assert.strictEqual(verifyCsrfToken('', dummySessionToken), false);
    assert.strictEqual(verifyCsrfToken(validCsrfToken, ''), false);
  });
});
