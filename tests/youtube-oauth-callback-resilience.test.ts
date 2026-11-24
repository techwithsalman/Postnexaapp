import assert from 'assert';
import { 
  YouTubeOAuthError, 
  getYouTubeChannelInfo, 
  saveYouTubeAccount 
} from '../lib/youtube-oauth';
import prisma from '../lib/prisma';
import { createOAuthCallbackResponse } from '../lib/oauth-callback';

async function runTests() {
  console.log('================================================================');
  console.log(' POSTNEXA YOUTUBE OAUTH CALLBACK RESILIENCE TEST SUITE         ');
  console.log('================================================================\n');

  const originalFetch = global.fetch;

  try {
    // -------------------------------------------------------------------------
    // TEST 1: getYouTubeChannelInfo with empty items array (no channel created)
    // -------------------------------------------------------------------------
    console.log('[TEST 1] Testing getYouTubeChannelInfo when account has no channel...');
    global.fetch = async () => {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          kind: 'youtube#channelListResponse',
          pageInfo: { totalResults: 0, resultsPerPage: 5 },
          items: [],
        }),
      } as any;
    };

    try {
      await getYouTubeChannelInfo('dummy_access_token');
      assert.fail('Should have thrown YouTubeOAuthError');
    } catch (err: any) {
      assert(err instanceof YouTubeOAuthError, 'Error must be instance of YouTubeOAuthError');
      assert.strictEqual(err.code, 'NO_CHANNEL_FOUND', 'Error code must be NO_CHANNEL_FOUND');
      assert(err.message.includes('No YouTube channel found'), 'Error message must guide the user to create a channel');
      console.log('  ✓ 1: Correctly throws NO_CHANNEL_FOUND with helpful user guidance');
    }

    // -------------------------------------------------------------------------
    // TEST 2: getYouTubeChannelInfo with Google API error response
    // -------------------------------------------------------------------------
    console.log('[TEST 2] Testing getYouTubeChannelInfo when Google returns API error...');
    global.fetch = async () => {
      return {
        ok: false,
        status: 403,
        json: async () => ({
          error: {
            code: 403,
            message: 'The caller does not have permission',
          },
        }),
      } as any;
    };

    try {
      await getYouTubeChannelInfo('dummy_access_token');
      assert.fail('Should have thrown YouTubeOAuthError');
    } catch (err: any) {
      assert(err instanceof YouTubeOAuthError, 'Error must be instance of YouTubeOAuthError');
      assert.strictEqual(err.code, 'CHANNEL_INFO_FAILED', 'Error code must be CHANNEL_INFO_FAILED');
      assert.strictEqual(err.message, 'The caller does not have permission');
      console.log('  ✓ 2: Correctly throws CHANNEL_INFO_FAILED with Google API error message');
    }

    // -------------------------------------------------------------------------
    // TEST 3: getYouTubeChannelInfo successful retrieval
    // -------------------------------------------------------------------------
    console.log('[TEST 3] Testing getYouTubeChannelInfo on success...');
    global.fetch = async () => {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          kind: 'youtube#channelListResponse',
          items: [{
            id: 'UC1234567890abcdef',
            snippet: {
              title: 'PostNexa Official Channel',
              thumbnails: {
                default: { url: 'https://example.com/avatar.jpg' },
              },
            },
          }],
        }),
      } as any;
    };

    const channel = await getYouTubeChannelInfo('valid_access_token');
    assert.strictEqual(channel.id, 'UC1234567890abcdef');
    assert.strictEqual(channel.title, 'PostNexa Official Channel');
    assert.strictEqual(channel.thumbnailUrl, 'https://example.com/avatar.jpg');
    console.log('  ✓ 3: Successfully parses channel id, title, and thumbnail URL');

    // -------------------------------------------------------------------------
    // TEST 4: createOAuthCallbackResponse error description propagation
    // -------------------------------------------------------------------------
    console.log('[TEST 4] Testing createOAuthCallbackResponse parameter forwarding...');
    {
      const response = createOAuthCallbackResponse(
        'YOUTUBE',
        false,
        'no_channel_found',
        'https://app.postnexa.world',
        'No YouTube channel found for this Google account.'
      );
      const text = await response.text();
      assert(text.includes('youtube_error=no_channel_found'), 'Fallback URL must include error code');
      assert(text.includes('youtube_error_desc=No%20YouTube%20channel'), 'Fallback URL must include encoded errorDesc');
      assert(text.includes('No YouTube channel found for this Google account'), 'postMessage payload must include errorDescription');
      console.log('  ✓ 4: Correctly propagates errorDesc in both URL redirect and postMessage');
    }

    console.log('\n================================================================');
    console.log(' ALL YOUTUBE CALLBACK RESILIENCE TESTS PASSED!                 ');
    console.log('================================================================');
  } finally {
    global.fetch = originalFetch;
  }
}

runTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
