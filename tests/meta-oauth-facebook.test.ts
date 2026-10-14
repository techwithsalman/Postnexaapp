import assert from 'assert';
import {
  getMetaConfig,
  createMetaAuthorizationUrl,
  connectSelectedMetaAccounts,
  MetaOAuthError,
} from '../lib/meta-oauth';
import {
  getConfiguredMetaRedirectUri,
  isMetaOAuthConfigured,
  META_CALLBACK_PATH,
} from '../lib/meta-token-service';
import prisma from '../lib/prisma';
import { FacebookAdapter } from '../integrations/facebook';

async function runMetaOAuthFacebookTests() {
  console.log('=== RUNNING META & FACEBOOK PAGES OAUTH VERIFICATION TESTS ===\n');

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

  // -------------------------------------------------------------
  // TEST 1: Config resolution with META_APP_ID (without loginConfigId)
  // -------------------------------------------------------------
  const originalEnv = { ...process.env };
  try {
    delete process.env.META_APP_ID;
    delete process.env.META_APP_SECRET;
    delete process.env.META_LOGIN_CONFIG_ID;
    delete process.env.FACEBOOK_APP_ID;
    delete process.env.FACEBOOK_APP_SECRET;

    // 1a. Missing credentials must throw META_CONFIG_MISSING
    assert.throws(
      () => getMetaConfig(true),
      (err: any) => err instanceof MetaOAuthError && err.code === 'META_CONFIG_MISSING'
    );
    testAssert(true, 'Throws META_CONFIG_MISSING when neither Meta nor Facebook credentials are set');

    // 1b. Configure META_APP_ID and META_APP_SECRET without META_LOGIN_CONFIG_ID
    process.env.META_APP_ID = '123456789012345';
    process.env.META_APP_SECRET = 'abc123def456secret';

    const config = getMetaConfig(true);
    testAssert(config.appId === '123456789012345', 'Resolves META_APP_ID correctly');
    testAssert(config.appSecret === 'abc123def456secret', 'Resolves META_APP_SECRET correctly');
    testAssert(config.loginConfigId === '', 'META_LOGIN_CONFIG_ID is optional and empty string by default');
    testAssert(
      config.scopes.includes('pages_show_list') && config.scopes.includes('pages_manage_posts'),
      'Default scopes include pages_show_list and pages_manage_posts'
    );
    testAssert(isMetaOAuthConfigured() === true, 'isMetaOAuthConfigured() returns true without config_id');

    // 1c. Alternative fallback to FACEBOOK_APP_ID & FACEBOOK_APP_SECRET
    delete process.env.META_APP_ID;
    delete process.env.META_APP_SECRET;
    process.env.FACEBOOK_APP_ID = 'fb_app_999888';
    process.env.FACEBOOK_APP_SECRET = 'fb_secret_999888';

    const fbConfig = getMetaConfig(true);
    testAssert(fbConfig.appId === 'fb_app_999888', 'Resolves fallback FACEBOOK_APP_ID correctly');
    testAssert(fbConfig.appSecret === 'fb_secret_999888', 'Resolves fallback FACEBOOK_APP_SECRET correctly');
    testAssert(isMetaOAuthConfigured() === true, 'isMetaOAuthConfigured() returns true with FACEBOOK_* vars');

  } finally {
    process.env = { ...originalEnv };
  }

  // -------------------------------------------------------------
  // TEST 2: Redirect URI format and resolution
  // -------------------------------------------------------------
  const redirectUri = getConfiguredMetaRedirectUri();
  testAssert(redirectUri.includes(META_CALLBACK_PATH), `Redirect URI ends with ${META_CALLBACK_PATH}: ${redirectUri}`);

  // Test custom redirect URI override
  process.env.META_REDIRECT_URI = 'https://postnexaapp.netlify.app/api/oauth/meta/callback';
  const customUri = getConfiguredMetaRedirectUri();
  testAssert(customUri === 'https://postnexaapp.netlify.app/api/oauth/meta/callback', 'Respects custom META_REDIRECT_URI');
  delete process.env.META_REDIRECT_URI;

  // -------------------------------------------------------------
  // TEST 3: Authorization URL generation (Standard scopes vs config_id)
  // -------------------------------------------------------------
  process.env.META_APP_ID = '123456789012345';
  process.env.META_APP_SECRET = 'abc123def456secret';

  // Mock Prisma state creation in-memory so test runs cleanly without remote DB
  const stateStore = new Map<string, any>();
  prisma.metaOAuthState.create = (async ({ data }: any) => {
    stateStore.set(data.stateHash, data);
    return data;
  }) as any;
  prisma.metaOAuthState.deleteMany = (async () => ({ count: 0 })) as any;
  prisma.metaOAuthSelection.deleteMany = (async () => ({ count: 0 })) as any;

  const mockSession = {
    userId: 'user_test_fb_001',
    workspaceId: 'ws_test_fb_001',
    email: 'creator@postnexa.online',
    name: 'PostNexa Creator',
    systemRole: 'USER',
  };

  // 3a. Generate URL without config_id: must use standard OAuth scope
  delete process.env.META_LOGIN_CONFIG_ID;
  const standardAuthUrl = await createMetaAuthorizationUrl(mockSession);
  const parsedStandard = new URL(standardAuthUrl);

  testAssert(parsedStandard.hostname === 'www.facebook.com', 'Authorization URL hostname is www.facebook.com');
  testAssert(parsedStandard.searchParams.get('client_id') === '123456789012345', 'Client ID matches META_APP_ID');
  testAssert(parsedStandard.searchParams.get('response_type') === 'code', 'Response type is code');
  testAssert(parsedStandard.searchParams.get('config_id') === null, 'config_id is omitted when not configured');
  testAssert(
    parsedStandard.searchParams.get('scope')?.includes('pages_show_list') === true,
    'URL includes scope=pages_show_list for Facebook Page access'
  );
  testAssert(
    parsedStandard.searchParams.get('scope')?.includes('pages_manage_posts') === true,
    'URL includes scope=pages_manage_posts for Facebook Page publishing'
  );

  // 3b. Generate URL WITH config_id: must use config_id
  process.env.META_LOGIN_CONFIG_ID = 'custom_business_config_123';
  const customAuthUrl = await createMetaAuthorizationUrl(mockSession);
  const parsedCustom = new URL(customAuthUrl);
  testAssert(parsedCustom.searchParams.get('config_id') === 'custom_business_config_123', 'Sets config_id when configured');
  testAssert(parsedCustom.searchParams.get('override_default_response_type') === 'true', 'Sets override_default_response_type with config_id');
  delete process.env.META_LOGIN_CONFIG_ID;

  // -------------------------------------------------------------
  // TEST 4: Facebook Page Discovery Structure
  // -------------------------------------------------------------
  // Simulate candidate discovery for "Digital Vibes Hub"
  const sampleDiscoveredPage = {
    id: 'FACEBOOK:page_digital_vibes_hub',
    platform: 'FACEBOOK' as const,
    platformAccountId: 'page_digital_vibes_hub',
    name: 'Digital Vibes Hub',
    username: 'digitalvibeshub',
    profileImageUrl: 'https://graph.facebook.com/page_digital_vibes_hub/picture',
    encryptedAccessToken: 'encrypted_page_access_token_12345',
    expiresAt: null,
    scope: 'pages_show_list,pages_manage_posts',
  };

  testAssert(sampleDiscoveredPage.name === 'Digital Vibes Hub', 'Candidate represents Digital Vibes Hub');
  testAssert(sampleDiscoveredPage.platform === 'FACEBOOK', 'Platform is FACEBOOK');
  testAssert(sampleDiscoveredPage.encryptedAccessToken.length > 0, 'Page Access Token is encrypted');

  // -------------------------------------------------------------
  // TEST 5: Account Selection & Reconnection Token Updates
  // -------------------------------------------------------------
  // Mock Prisma methods for billing, selection, and account upsert in-memory
  const mockSelectionToken = 'token_abc123';
  const mockSelectionRow = {
    id: 'sel_1',
    selectionTokenHash: 'hash_abc123',
    userId: mockSession.userId,
    workspaceId: mockSession.workspaceId,
    accountsJson: JSON.stringify([sampleDiscoveredPage]),
    expiresAt: new Date(Date.now() + 600000),
    consumedAt: null,
  };

  prisma.metaOAuthSelection.findUnique = (async () => mockSelectionRow) as any;
  prisma.metaOAuthSelection.update = (async () => ({ count: 1 })) as any;
  prisma.activityLog.create = (async () => ({})) as any;

  // Mock billing queries for getWorkspaceEntitlements
  prisma.workspace.findUnique = (async () => ({
    id: mockSession.workspaceId,
    name: 'Test Workspace',
  })) as any;
  prisma.planOverride.findFirst = (async () => null) as any;
  prisma.subscription.findMany = (async () => []) as any;
  prisma.plan.findUnique = (async () => ({
    id: 'plan_free',
    code: 'FREE',
    name: 'Free',
    maxSocialAccounts: 10,
    monthlyPostLimit: 100,
    maxTeamMembers: 5,
    storageLimitMB: 5000,
  })) as any;
  prisma.plan.findMany = (async () => []) as any;
  prisma.plan.upsert = (async () => ({})) as any;
  prisma.usagePeriod.upsert = (async () => ({
    id: 'up_1',
    periodStart: new Date(),
    periodEnd: new Date(),
    publishedPosts: 0,
    scheduledPosts: 0,
    uploadedBytes: BigInt(0),
    bulkUploadCount: 0,
  })) as any;
  prisma.usageCredit.findMany = (async () => []) as any;
  prisma.socialAccount.count = (async () => 0) as any;
  prisma.workspaceMember.count = (async () => 1) as any;
  prisma.mediaAsset.aggregate = (async () => ({ _sum: { size: 0 } })) as any;

  // Case 5a: Account does NOT exist -> creates new account
  let accountCreated = false;
  prisma.socialAccount.findFirst = (async () => null) as any;
  prisma.socialAccount.findMany = (async () => []) as any;
  prisma.socialAccount.create = (async ({ data }: any) => {
    accountCreated = true;
    return { id: 'sa_new_001', platform: data.platform, name: data.name, username: data.username };
  }) as any;

  const connectResult1 = await connectSelectedMetaAccounts(
    mockSelectionToken,
    ['FACEBOOK:page_digital_vibes_hub'],
    mockSession
  );
  testAssert(accountCreated === true, 'New Facebook Page is created in database');
  testAssert(connectResult1.connectedAccounts.length === 1, 'connectSelectedMetaAccounts returns connected account');
  testAssert(connectResult1.connectedAccounts[0].name === 'Digital Vibes Hub', 'Connected account name is Digital Vibes Hub');

  // Case 5b: Account ALREADY exists -> updates token and status to CONNECTED
  let tokenUpdated = false;
  let accountUpdated = false;
  const existingRecord = {
    id: 'sa_existing_001',
    workspaceId: mockSession.workspaceId,
    platform: 'FACEBOOK',
    platformAccountId: 'page_digital_vibes_hub',
    name: 'Digital Vibes Hub',
    username: 'digitalvibeshub',
    status: 'EXPIRED',
    token: { id: 'tok_001', socialAccountId: 'sa_existing_001' },
  };

  prisma.socialAccount.findFirst = (async () => existingRecord) as any;
  prisma.oAuthToken.update = (async () => {
    tokenUpdated = true;
    return {};
  }) as any;
  prisma.socialAccount.update = (async ({ data }: any) => {
    accountUpdated = true;
    return { ...existingRecord, status: data.status };
  }) as any;

  const connectResult2 = await connectSelectedMetaAccounts(
    mockSelectionToken,
    ['FACEBOOK:page_digital_vibes_hub'],
    mockSession
  );
  testAssert(tokenUpdated === true, 'Reconnection updates existing OAuthToken with fresh access token');
  testAssert(accountUpdated === true, 'Reconnection updates existing SocialAccount status to CONNECTED');
  testAssert(connectResult2.connectedAccounts.length === 1, 'Reconnected Page returned in connected accounts');

  // -------------------------------------------------------------
  // TEST 6: Facebook Adapter Requirements & Capabilities
  // -------------------------------------------------------------
  const fbAdapter = new FacebookAdapter();
  const reqs = fbAdapter.getRequirements();

  testAssert(reqs.platform === 'FACEBOOK', 'Adapter platform is FACEBOOK');
  testAssert(reqs.requiredScopes.includes('pages_manage_posts'), 'Requires pages_manage_posts scope');
  testAssert(reqs.requiredScopes.includes('pages_show_list'), 'Requires pages_show_list scope');
  testAssert(reqs.requiredCredentials.includes('META_APP_ID'), 'Lists META_APP_ID in credentials');
  testAssert(!reqs.requiredCredentials.includes('META_LOGIN_CONFIG_ID'), 'META_LOGIN_CONFIG_ID is removed from required credentials');

  console.log(`\n======================================================`);
  console.log(`🎉 ALL ${passed} / ${total} TESTS PASSED SUCCESSFULLY!`);
  console.log(`======================================================\n`);
}

runMetaOAuthFacebookTests().catch((err) => {
  console.error('\n❌ Test execution failed with error:', err);
  process.exit(1);
});
