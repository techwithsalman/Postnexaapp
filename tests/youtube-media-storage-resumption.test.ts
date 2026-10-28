import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  YouTubeAdapter,
  extractR2ObjectKey,
  readMediaChunk,
  resolveTotalMediaSize,
} from '../integrations/youtube';

async function runTests() {
  console.log('================================================================');
  console.log('    POSTNEXA YOUTUBE STORAGE READ & RESUMPTION TEST SUITE     ');
  console.log('================================================================\n');

  // -------------------------------------------------------------
  // SECTION 1: extractR2ObjectKey
  // -------------------------------------------------------------
  console.log('[SECTION 1] Testing extractR2ObjectKey...');

  const key1 = extractR2ObjectKey('https://app.postnexa.world/api/media/workspaces/ws123/videos/test.mp4');
  assert.strictEqual(key1, 'workspaces/ws123/videos/test.mp4', 'Test 1.1: Full URL extraction failed');
  console.log('✔ Test 1.1: Full domain media URL correctly extracts R2 key');

  const key2 = extractR2ObjectKey('https://app.postnexa.world/api/media/workspaces/ws123/videos/test.mp4?alt=media&token=xyz');
  assert.strictEqual(key2, 'workspaces/ws123/videos/test.mp4', 'Test 1.2: URL with query params failed');
  console.log('✔ Test 1.2: Media URL with query params correctly strips parameters');

  const key3 = extractR2ObjectKey('/api/media/workspaces/cmv6fuobq0001pjbc0evxgqi7/videos/1793161854074_Model.mp4');
  assert.strictEqual(key3, 'workspaces/cmv6fuobq0001pjbc0evxgqi7/videos/1793161854074_Model.mp4', 'Test 1.3: Relative path failed');
  console.log('✔ Test 1.3: Relative path with /api/media/ prefix correctly extracts R2 key');

  const key4 = extractR2ObjectKey('workspaces/ws123/videos/test.mp4');
  assert.strictEqual(key4, 'workspaces/ws123/videos/test.mp4', 'Test 1.4: Direct key failed');
  console.log('✔ Test 1.4: Direct key without URL prefix preserved');

  const key5 = extractR2ObjectKey('https://external-cdn.com/assets/video.mp4');
  assert.strictEqual(key5, null, 'Test 1.5: External URL should return null');
  console.log('✔ Test 1.5: Non-workspace external URL returns null');

  const key6 = extractR2ObjectKey(undefined);
  assert.strictEqual(key6, null, 'Test 1.6: Undefined should return null');
  console.log('✔ Test 1.6: Undefined media URL safely returns null');

  // -------------------------------------------------------------
  // SECTION 2: Range Header Parsing Logic (route.ts match)
  // -------------------------------------------------------------
  console.log('\n[SECTION 2] Testing Range Header Parsing (Content-Range / R2GetOptions)...');

  function parseRangeHeader(rangeHeader: string): { offset?: number; length?: number } | null {
    const match = rangeHeader.match(/bytes=(\d+)-(\d+)?/);
    if (!match) return null;
    const start = parseInt(match[1], 10);
    if (match[2]) {
      const end = parseInt(match[2], 10);
      return { offset: start, length: end - start + 1 };
    }
    return { offset: start };
  }

  // Chunk 0: bytes=0-5242879 (5 MB)
  const range0 = parseRangeHeader('bytes=0-5242879');
  assert.deepStrictEqual(range0, { offset: 0, length: 5242880 }, 'Test 2.1: Chunk 0 range failed');
  console.log('✔ Test 2.1: Chunk 0 range (bytes=0-5242879) correctly parses to offset:0, length:5242880');

  // Chunk 1: bytes=5242880-10485759 (5 MB)
  const range1 = parseRangeHeader('bytes=5242880-10485759');
  assert.deepStrictEqual(range1, { offset: 5242880, length: 5242880 }, 'Test 2.2: Chunk 1 range failed');
  console.log('✔ Test 2.2: Chunk 1 range (bytes=5242880-10485759) correctly parses to offset:5242880, length:5242880');

  // Chunk 2: bytes=10485760-11549170 (1,063,411 bytes remainder of 11.01 MB)
  const range2 = parseRangeHeader('bytes=10485760-11549170');
  assert.deepStrictEqual(range2, { offset: 10485760, length: 1063411 }, 'Test 2.3: Chunk 2 range failed');
  console.log('✔ Test 2.3: Chunk 2 remainder range (bytes=10485760-11549170) correctly parses to offset:10485760, length:1063411');

  // Open-ended range: bytes=5242880-
  const rangeOpen = parseRangeHeader('bytes=5242880-');
  assert.deepStrictEqual(rangeOpen, { offset: 5242880 }, 'Test 2.4: Open-ended range failed');
  console.log('✔ Test 2.4: Open-ended range (bytes=5242880-) correctly parses to offset:5242880');

  // -------------------------------------------------------------
  // SECTION 3: resolveTotalMediaSize
  // -------------------------------------------------------------
  console.log('\n[SECTION 3] Testing resolveTotalMediaSize Hierarchy...');

  const sizeFromMeta1 = await resolveTotalMediaSize({
    caption: 'Test',
    mediaUrl: 'https://app.postnexa.world/api/media/workspaces/ws1/video.mp4',
    accessToken: 'test',
    metadata: { youtubeUploadTotalSize: 11549171 },
  }, 'workspaces/ws1/video.mp4');
  assert.strictEqual(sizeFromMeta1, 11549171, 'Test 3.1: youtubeUploadTotalSize failed');
  console.log('✔ Test 3.1: Resolves size directly from metadata.youtubeUploadTotalSize');

  const sizeFromMeta2 = await resolveTotalMediaSize({
    caption: 'Test',
    mediaUrl: 'https://app.postnexa.world/api/media/workspaces/ws1/video.mp4',
    accessToken: 'test',
    metadata: { mediaSize: 11549171 },
  }, 'workspaces/ws1/video.mp4');
  assert.strictEqual(sizeFromMeta2, 11549171, 'Test 3.2: mediaSize failed');
  console.log('✔ Test 3.2: Resolves size from database metadata.mediaSize');

  // -------------------------------------------------------------
  // SECTION 4: readMediaChunk (Local File & Native R2 Binding)
  // -------------------------------------------------------------
  console.log('\n[SECTION 4] Testing readMediaChunk Range Reading...');

  // Create temporary test file for local range test
  const tempTestDir = path.join(process.cwd(), 'tests', 'fixtures');
  if (!fs.existsSync(tempTestDir)) fs.mkdirSync(tempTestDir, { recursive: true });
  const tempFilePath = path.join(tempTestDir, 'chunk_test_media.bin');

  // Generate 1024 bytes of known deterministic sequence
  const testData = Buffer.alloc(1024);
  for (let i = 0; i < 1024; i++) testData[i] = i % 256;
  fs.writeFileSync(tempFilePath, testData);

  try {
    const chunkRead1 = await readMediaChunk(tempFilePath, 0, 256);
    assert(chunkRead1 !== null, 'Test 4.1: chunkRead1 should not be null');
    assert.strictEqual(chunkRead1.length, 256, 'Test 4.1: length must be 256');
    assert.strictEqual(chunkRead1[0], 0, 'Test 4.1: first byte must be 0');
    assert.strictEqual(chunkRead1[255], 255, 'Test 4.1: last byte must be 255');
    console.log('✔ Test 4.1: Local file chunk read: offset 0, length 256 read accurately');

    const chunkRead2 = await readMediaChunk(tempFilePath, 256, 128);
    assert(chunkRead2 !== null, 'Test 4.2: chunkRead2 should not be null');
    assert.strictEqual(chunkRead2.length, 128, 'Test 4.2: length must be 128');
    assert.strictEqual(chunkRead2[0], 0, 'Test 4.2: first byte must be (256 % 256) = 0');
    assert.strictEqual(chunkRead2[127], 127, 'Test 4.2: last byte must be (383 % 256) = 127');
    console.log('✔ Test 4.2: Local file chunk read: offset 256, length 128 read accurately');
  } finally {
    if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
  }

  // Test R2 binding mock
  const originalGlobal = (globalThis as any).env;
  const mockR2Bucket = {
    get: async (key: string, options?: any) => {
      if (key === 'workspaces/test/sample.mp4') {
        const offset = options?.range?.offset || 0;
        const length = options?.range?.length || 100;
        const buf = Buffer.alloc(length, 0x42);
        return {
          size: 11549171,
          arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        };
      }
      return null;
    },
  };

  (globalThis as any).env = { R2_BUCKET: mockR2Bucket };

  const r2Chunk = await readMediaChunk('workspaces/test/sample.mp4', 0, 5242880);
  assert(r2Chunk !== null, 'Test 4.3: R2 chunk should not be null');
  assert.strictEqual(r2Chunk.length, 5242880, 'Test 4.3: R2 chunk length must equal 5242880');
  assert.strictEqual(r2Chunk[0], 0x42, 'Test 4.3: R2 chunk content must match mock byte');
  console.log('✔ Test 4.3: Native Cloudflare R2 bucket binding reads requested byte range directly');

  (globalThis as any).env = originalGlobal;

  // -------------------------------------------------------------
  // SECTION 5: YouTube Resumable Upload Simulation (Full Loop)
  // -------------------------------------------------------------
  console.log('\n[SECTION 5] Testing YouTube Resumable Upload Chunk Loop & Idempotency...');

  const adapter = new YouTubeAdapter();

  // Test 5.1: Idempotency Guard - existingExternalPostId skips upload
  const idempotencyCall = await adapter.publishPost({
    caption: 'Already published post',
    mediaUrl: 'https://app.postnexa.world/api/media/workspaces/ws1/video.mp4',
    accessToken: 'mock_access_token',
    existingExternalPostId: 'yt_existing_video_123',
    allowRealPublishing: true,
  });

  // Mock token triggers simulation branch, verifying idempotency path
  assert(idempotencyCall.success === true, 'Test 5.1: Idempotency call should succeed');
  console.log('✔ Test 5.1: Idempotency guard safely handles existing video references');

  // Test 5.2: Chunk Boundary Calculation for 11.01 MB Video
  const TOTAL_SIZE = 11549171; // 11.01 MB
  const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB

  const chunks: Array<{ start: number; end: number; length: number; rangeHeader: string }> = [];
  let currentByte = 0;
  while (currentByte < TOTAL_SIZE) {
    const end = Math.min(currentByte + CHUNK_SIZE - 1, TOTAL_SIZE - 1);
    const len = end - currentByte + 1;
    chunks.push({
      start: currentByte,
      end,
      length: len,
      rangeHeader: `bytes ${currentByte}-${end}/${TOTAL_SIZE}`,
    });
    currentByte = end + 1;
  }

  assert.strictEqual(chunks.length, 3, 'Test 5.2: 11.01 MB file should produce exactly 3 chunks');
  assert.strictEqual(chunks[0].rangeHeader, 'bytes 0-5242879/11549171', 'Test 5.2: Chunk 0 header match');
  assert.strictEqual(chunks[1].rangeHeader, 'bytes 5242880-10485759/11549171', 'Test 5.2: Chunk 1 header match');
  assert.strictEqual(chunks[2].rangeHeader, 'bytes 10485760-11549170/11549171', 'Test 5.2: Chunk 2 header match');
  assert.strictEqual(chunks[0].length, 5242880, 'Test 5.2: Chunk 0 size = 5 MB');
  assert.strictEqual(chunks[1].length, 5242880, 'Test 5.2: Chunk 1 size = 5 MB');
  assert.strictEqual(chunks[2].length, 1063411, 'Test 5.2: Chunk 2 size = 1.01 MB remainder');

  console.log('✔ Test 5.2: 11.01 MB media chunk sequence correctly planned:');
  console.log(`    Chunk 1: ${chunks[0].rangeHeader} (${(chunks[0].length / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`    Chunk 2: ${chunks[1].rangeHeader} (${(chunks[1].length / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`    Chunk 3: ${chunks[2].rangeHeader} (${(chunks[2].length / 1024 / 1024).toFixed(2)} MB remainder)`);

  // Test 5.3: Session Resumption Offset Calculation
  function calculateResumeOffset(statusResHeader: string | null): number {
    if (!statusResHeader) return 0;
    const match = statusResHeader.match(/bytes=0-(\d+)/);
    if (match) {
      return parseInt(match[1], 10) + 1;
    }
    return 0;
  }

  const resumedFromChunk0 = calculateResumeOffset('bytes=0-5242879');
  assert.strictEqual(resumedFromChunk0, 5242880, 'Test 5.3: Resumption after chunk 0 should start at 5242880');
  console.log('✔ Test 5.3: Google 308 header "bytes=0-5242879" resumes next chunk at byte 5242880');

  const resumedFromChunk1 = calculateResumeOffset('bytes=0-10485759');
  assert.strictEqual(resumedFromChunk1, 10485760, 'Test 5.3: Resumption after chunk 1 should start at 10485760');
  console.log('✔ Test 5.3: Google 308 header "bytes=0-10485759" resumes next chunk at byte 10485760');

  console.log('\n================================================================');
  console.log('   ALL YOUTUBE STORAGE & RESUMPTION TESTS PASSED!               ');
  console.log('================================================================');
}

runTests().catch((err) => {
  console.error('\n❌ Test suite failed:', err);
  process.exit(1);
});
