import assert from 'assert';
import {
  isR2Configured,
  uploadMediaAsset,
  resolveMediaAccessUrl,
  deleteR2Object,
  getPresignedUploadUrl,
  isCloudflareRuntime,
  buildR2ObjectKey,
  verifyR2ObjectWorkspaceOwnership,
} from '../lib/storage/r2';

async function runNativeR2Tests() {
  console.log('=== RUNNING NATIVE R2 BINDING UNIT TESTS ===\n');

  // Setup mock Cloudflare R2 bucket in global context
  const mockStorage = new Map<string, any>();
  const mockBucket = {
    put: async (key: string, body: any, options: any) => {
      mockStorage.set(key, { body, options });
      return {
        key,
        size: body?.length || 0,
        etag: 'mock-etag',
        httpEtag: '"mock-etag"',
        httpMetadata: options?.httpMetadata,
      };
    },
    get: async (key: string) => {
      const item = mockStorage.get(key);
      if (!item) return null;
      return {
        key,
        size: item.body?.length || 0,
        httpEtag: '"mock-etag"',
        httpMetadata: item.options?.httpMetadata,
        body: item.body,
        writeHttpMetadata: (headers: Headers) => {
          if (item.options?.httpMetadata?.contentType) {
            headers.set('content-type', item.options.httpMetadata.contentType);
          }
        },
      };
    },
    delete: async (key: string) => {
      mockStorage.delete(key);
    },
    head: async (key: string) => {
      const item = mockStorage.get(key);
      if (!item) return null;
      return {
        key,
        size: item.body?.length || 0,
        httpEtag: '"mock-etag"',
        httpMetadata: item.options?.httpMetadata,
      };
    },
  };

  // Attach to global context
  const g = globalThis as any;
  const cfSymbol = Symbol.for('__cloudflare-context__');
  g[cfSymbol] = {
    env: {
      R2_BUCKET: mockBucket,
      APP_URL: 'https://app.postnexa.world',
      NEXT_PUBLIC_APP_URL: 'https://app.postnexa.world',
      STORAGE_PROVIDER: 'r2',
    },
  };

  // 1. Verify isR2Configured returns true with native binding
  assert.strictEqual(isR2Configured(), true, 'isR2Configured() must return true when native binding is present');
  console.log('✅ 1. isR2Configured() returned true via native R2 bucket binding.');

  // 2. Verify isCloudflareRuntime returns true
  assert.strictEqual(isCloudflareRuntime(), true, 'isCloudflareRuntime() must return true in Cloudflare context');
  console.log('✅ 2. isCloudflareRuntime() detected Cloudflare Worker runtime.');

  // 3. Test uploadMediaAsset using native R2 bucket
  const testWorkspace = 'ws_mock_123';
  const testFileName = 'banner.png';
  const testBuffer = Buffer.from('FAKE-PNG-DATA');
  const uploadResult = await uploadMediaAsset(testWorkspace, testFileName, testBuffer, 'image/png');

  assert.strictEqual(uploadResult.storageProvider, 'R2');
  assert.ok(uploadResult.key.startsWith(`workspaces/${testWorkspace}/videos/`), 'Key must have workspace prefix');
  assert.ok(mockStorage.has(uploadResult.key), 'Object must be stored in mock bucket');
  assert.ok(uploadResult.url.startsWith('https://app.postnexa.world/api/media/'), 'URL must point to app media route');
  console.log('✅ 3. uploadMediaAsset stored file in native R2 bucket and resolved media URL:', uploadResult.url);

  // 4. Test resolveMediaAccessUrl
  const resolved = await resolveMediaAccessUrl(uploadResult.key, testWorkspace);
  assert.strictEqual(resolved, uploadResult.url, 'resolveMediaAccessUrl must return expected app media URL');
  console.log('✅ 4. resolveMediaAccessUrl resolved key to app media route.');

  // 5. Test getPresignedUploadUrl returns direct upload URL
  const presign = await getPresignedUploadUrl(testWorkspace, 'video.mp4', 'video/mp4');
  assert.ok(presign.uploadUrl.includes('/api/upload/direct?key='), 'Must return direct upload URL');
  assert.ok(presign.objectKey.startsWith(`workspaces/${testWorkspace}/videos/`), 'Object key must be workspace scoped');
  console.log('✅ 5. getPresignedUploadUrl returned direct upload endpoint:', presign.uploadUrl);

  // 6. Test deleteR2Object deletes from native R2 bucket
  const deleteResult = await deleteR2Object(uploadResult.key, testWorkspace);
  assert.strictEqual(deleteResult.success, true);
  assert.strictEqual(mockStorage.has(uploadResult.key), false, 'Object must be removed from mock bucket');
  console.log('✅ 6. deleteR2Object removed object from native bucket.');

  // Clean up global mock
  delete g[cfSymbol];

  console.log('\n=== ALL NATIVE R2 BINDING UNIT TESTS PASSED ===');
}

runNativeR2Tests().catch((err) => {
  console.error('Test Failed:', err);
  process.exit(1);
});
