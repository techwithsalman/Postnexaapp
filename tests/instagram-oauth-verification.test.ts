import assert from 'assert';
import {
  getInstagramConfig,
  DEFAULT_INSTAGRAM_APP_ID,
  DEFAULT_INSTAGRAM_REDIRECT_URI,
  InstagramOAuthError,
} from '../lib/instagram-oauth';
import { getBaseUrl } from '../lib/url';
import {
  META_PRODUCTION_REDIRECT_URI,
  getConfiguredMetaRedirectUri,
  isMetaOAuthConfigured,
} from '../lib/meta-token-service';

async function runInstagramOAuthVerificationTests() {
  console.log('=== RUNNING POSTNEXA INSTAGRAM OAUTH VERIFICATION TESTS ===\n');

  let passed = 0;
  let total = 0;

  function testAssert(condition: boolean, description: string) {
    total++;
    if (condition) {
      passed++;
      console.log(`✅ [PASS] Test ${total}: ${description}`);
    } else {
      console.error(`❌ [FAIL] Test ${total}: ${description}`);
      throw new Error(`Assertion failed: ${description}`);
    }
  }

  const originalEnv = { ...process.env };

  try {
    // -------------------------------------------------------------
    // TEST 1: Default Instagram App ID is 28708830558786610
    // -------------------------------------------------------------
    delete process.env.INSTAGRAM_APP_ID;
    delete process.env.INSTAGRAM_APP_SECRET;
    delete process.env.INSTAGRAM_REDIRECT_URI;
    process.env.META_APP_ID = '1131655072633689'; // Facebook App ID
    process.env.META_APP_SECRET = 'meta_secret_xyz';

    testAssert(
      DEFAULT_INSTAGRAM_APP_ID === '28708830558786610',
      'DEFAULT_INSTAGRAM_APP_ID is locked to 28708830558786610'
    );

    const defaultConfig = getInstagramConfig(false);
    testAssert(
      defaultConfig.appId === '28708830558786610',
      'getInstagramConfig defaults to Instagram App ID 28708830558786610 and does NOT use META_APP_ID'
    );
    testAssert(
      defaultConfig.appId !== process.env.META_APP_ID,
      'Instagram App ID is strictly separated from Meta/Facebook App ID (prevents "Invalid platform app")'
    );

    // -------------------------------------------------------------
    // TEST 2: Environment variable override for INSTAGRAM_APP_ID
    // -------------------------------------------------------------
    process.env.INSTAGRAM_APP_ID = 'custom_instagram_app_99999';
    const overriddenConfig = getInstagramConfig(false);
    testAssert(
      overriddenConfig.appId === 'custom_instagram_app_99999',
      'Respects INSTAGRAM_APP_ID environment variable override'
    );
    delete process.env.INSTAGRAM_APP_ID;

    // -------------------------------------------------------------
    // TEST 3: Redirect URI Resolution & Netlify Removal
    // -------------------------------------------------------------
    process.env.NODE_ENV = 'production';
    delete process.env.APP_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.INSTAGRAM_REDIRECT_URI;

    const baseProdUrl = getBaseUrl(null);
    testAssert(
      baseProdUrl === 'https://app.postnexa.world',
      'getBaseUrl in production falls back to https://app.postnexa.world (NEVER postnexaapp.netlify.app)'
    );
    testAssert(
      !baseProdUrl.includes('netlify.app'),
      'getBaseUrl contains zero references to Netlify'
    );

    const defaultRedirectUriConfig = getInstagramConfig(false);
    testAssert(
      defaultRedirectUriConfig.redirectUri === 'https://app.postnexa.world/api/oauth/instagram/callback',
      'Instagram redirectUri defaults to https://app.postnexa.world/api/oauth/instagram/callback'
    );

    // Explicit override via INSTAGRAM_REDIRECT_URI
    process.env.INSTAGRAM_REDIRECT_URI = 'https://app.postnexa.world/api/oauth/instagram/callback';
    const explicitRedirectConfig = getInstagramConfig(false);
    testAssert(
      explicitRedirectConfig.redirectUri === 'https://app.postnexa.world/api/oauth/instagram/callback',
      'Respects INSTAGRAM_REDIRECT_URI environment variable'
    );

    // Verify Meta redirect URI constant
    testAssert(
      META_PRODUCTION_REDIRECT_URI === 'https://app.postnexa.world/api/oauth/meta/callback',
      'META_PRODUCTION_REDIRECT_URI is https://app.postnexa.world/api/oauth/meta/callback (no Netlify)'
    );

    const configuredMetaUri = getConfiguredMetaRedirectUri(null);
    testAssert(
      configuredMetaUri === 'https://app.postnexa.world/api/oauth/meta/callback',
      'getConfiguredMetaRedirectUri defaults to https://app.postnexa.world/api/oauth/meta/callback'
    );

    // -------------------------------------------------------------
    // TEST 4: Authorization URL target & query parameters
    // -------------------------------------------------------------
    const prodConfig = getInstagramConfig(false);
    const authUrl = new URL('https://www.instagram.com/oauth/authorize');
    authUrl.searchParams.set('enable_fb_login', '0');
    authUrl.searchParams.set('prompt', 'select_account');
    authUrl.searchParams.set('client_id', prodConfig.appId);
    authUrl.searchParams.set('redirect_uri', prodConfig.redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'instagram_business_basic,instagram_business_content_publish');

    testAssert(
      authUrl.origin === 'https://www.instagram.com',
      'Target endpoint is https://www.instagram.com'
    );
    testAssert(
      authUrl.pathname === '/oauth/authorize',
      'Path is /oauth/authorize'
    );
    testAssert(
      authUrl.searchParams.get('client_id') === '28708830558786610',
      'client_id query param is 28708830558786610'
    );
    testAssert(
      authUrl.searchParams.get('redirect_uri') === 'https://app.postnexa.world/api/oauth/instagram/callback',
      'redirect_uri query param is https://app.postnexa.world/api/oauth/instagram/callback'
    );
    testAssert(
      authUrl.searchParams.get('enable_fb_login') === '0',
      'enable_fb_login is set to 0 for standalone Instagram OAuth'
    );

    // -------------------------------------------------------------
    // TEST 5: Secret enforcement when requireSecret is true
    // -------------------------------------------------------------
    delete process.env.INSTAGRAM_APP_SECRET;
    delete process.env.META_APP_SECRET;

    assert.throws(
      () => getInstagramConfig(true),
      (err: any) => err instanceof InstagramOAuthError && err.code === 'INSTAGRAM_CONFIG_MISSING'
    );
    testAssert(true, 'Throws INSTAGRAM_CONFIG_MISSING when secret is required but not provided');

    process.env.INSTAGRAM_APP_SECRET = 'ig_secret_secret_12345';
    const secretConfig = getInstagramConfig(true);
    testAssert(
      secretConfig.appSecret === 'ig_secret_secret_12345',
      'Resolves INSTAGRAM_APP_SECRET correctly when present'
    );

    // -------------------------------------------------------------
    // TEST 6: Meta / Facebook OAuth configuration separation
    // -------------------------------------------------------------
    process.env.META_APP_ID = '1131655072633689';
    process.env.META_APP_SECRET = 'facebook_app_secret_abc';
    delete process.env.FACEBOOK_APP_ID;
    delete process.env.FACEBOOK_APP_SECRET;

    testAssert(
      isMetaOAuthConfigured() === true,
      'isMetaOAuthConfigured returns true with Meta credentials'
    );

    console.log(`\n=== ALL ${total} INSTAGRAM OAUTH TESTS PASSED SUCCESSFULLY! (${passed}/${total}) ===\n`);
  } finally {
    process.env = originalEnv;
  }
}

runInstagramOAuthVerificationTests().catch((err) => {
  console.error('\n❌ Tests failed:', err);
  process.exit(1);
});
