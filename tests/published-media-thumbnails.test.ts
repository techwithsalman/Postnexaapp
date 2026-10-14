import assert from 'node:assert';
import { isVideoMedia, isImageThumbnailUrl } from '../components/ui/MediaThumbnail';
import { verifyR2ObjectWorkspaceOwnership } from '../lib/storage/r2';

console.log('=== RUNNING POSTNEXA PUBLISHED MEDIA THUMBNAILS & PREVIEWS TESTS ===\n');

let passedTests = 0;
let totalTests = 0;

function testCase(name: string, fn: () => void) {
  totalTests++;
  try {
    fn();
    passedTests++;
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    throw err;
  }
}

function runAllTests() {
  console.log('1. Testing Video vs Image Media Detection (isVideoMedia):');

  testCase('Identifies video by video/* mimeType', () => {
    assert.strictEqual(isVideoMedia({ mimeType: 'video/mp4', url: 'https://example.com/asset' }), true);
    assert.strictEqual(isVideoMedia({ mimeType: 'video/quicktime', url: 'https://example.com/asset' }), true);
    assert.strictEqual(isVideoMedia({ mimeType: 'video/webm', url: 'https://example.com/asset' }), true);
  });

  testCase('Identifies video by URL extension when mimeType is missing or generic', () => {
    assert.strictEqual(isVideoMedia({ url: 'https://r2.postnexa.com/workspaces/ws1/videos/clip.mp4' }), true);
    assert.strictEqual(isVideoMedia({ url: 'https://r2.postnexa.com/workspaces/ws1/videos/clip.MOV' }), true);
    assert.strictEqual(isVideoMedia({ url: 'https://r2.postnexa.com/workspaces/ws1/videos/clip.webm?token=xyz' }), true);
    assert.strictEqual(isVideoMedia({ url: 'https://r2.postnexa.com/workspaces/ws1/videos/clip.m4v' }), true);
  });

  testCase('Identifies image media when mimeType is image/*', () => {
    assert.strictEqual(isVideoMedia({ mimeType: 'image/jpeg', url: 'https://example.com/photo.jpg' }), false);
    assert.strictEqual(isVideoMedia({ mimeType: 'image/png', url: 'https://example.com/graphic.png' }), false);
    assert.strictEqual(isVideoMedia({ mimeType: 'image/webp', url: 'https://example.com/banner.webp' }), false);
  });

  testCase('Safely returns false when mediaAsset is null or undefined', () => {
    assert.strictEqual(isVideoMedia(null), false);
    assert.strictEqual(isVideoMedia(undefined), false);
  });

  console.log('\n2. Testing Image Thumbnail Validation & Prevention of MP4 in Image Tags:');

  testCase('Rejects MP4 and video URLs as image thumbnails so they are NEVER used in img tags', () => {
    assert.strictEqual(isImageThumbnailUrl('https://r2.postnexa.com/workspaces/ws1/videos/video.mp4'), false);
    assert.strictEqual(isImageThumbnailUrl('https://r2.postnexa.com/workspaces/ws1/videos/video.mov'), false);
    assert.strictEqual(isImageThumbnailUrl('https://r2.postnexa.com/workspaces/ws1/videos/video.webm'), false);
    assert.strictEqual(isImageThumbnailUrl('https://r2.postnexa.com/workspaces/ws1/videos/video.mp4?X-Amz-Signature=123'), false);
  });

  testCase('Accepts real image URLs as valid image thumbnails', () => {
    assert.strictEqual(isImageThumbnailUrl('https://images.unsplash.com/photo-1460925895917?w=400'), true);
    assert.strictEqual(isImageThumbnailUrl('/uploads/poster.jpg'), true);
    assert.strictEqual(isImageThumbnailUrl('https://r2.postnexa.com/workspaces/ws1/videos/thumb.png'), true);
    assert.strictEqual(isImageThumbnailUrl('https://r2.postnexa.com/workspaces/ws1/videos/thumb.webp'), true);
    assert.strictEqual(isImageThumbnailUrl(null), false);
    assert.strictEqual(isImageThumbnailUrl(''), false);
  });

  console.log('\n3. Testing Video First-Frame URL Formatting (#t=0.001):');

  function formatVideoFrameUrl(url: string): string {
    if (!url) return '';
    return url.includes('#t=') ? url : `${url}#t=0.001`;
  }

  testCase('Appends #t=0.001 to video URL for first frame extraction', () => {
    const rawUrl = 'https://r2.postnexa.com/workspaces/ws1/videos/video.mp4';
    assert.strictEqual(formatVideoFrameUrl(rawUrl), 'https://r2.postnexa.com/workspaces/ws1/videos/video.mp4#t=0.001');
  });

  testCase('Appends #t=0.001 correctly to signed URLs containing query params', () => {
    const signedUrl = 'https://r2.cloudflarestorage.com/postnexa-media/workspaces/ws1/videos/v.mp4?X-Amz-Signature=abc';
    assert.strictEqual(formatVideoFrameUrl(signedUrl), `${signedUrl}#t=0.001`);
  });

  testCase('Does not duplicate #t= if already present in video URL', () => {
    const existing = 'https://r2.postnexa.com/workspaces/ws1/videos/video.mp4#t=0.001';
    assert.strictEqual(formatVideoFrameUrl(existing), existing);
  });

  console.log('\n4. Testing Cloudflare R2 Key Normalization & Tenant Boundary:');

  function normalizeR2ObjectKey(rawUrl: string): string {
    let objectKey = rawUrl;
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      try {
        objectKey = new URL(rawUrl).pathname.replace(/^\//, '');
      } catch {
        // ignore
      }
    }
    const wsIndex = objectKey.indexOf('workspaces/');
    if (wsIndex !== -1) {
      objectKey = objectKey.substring(wsIndex);
    }
    return objectKey;
  }

  testCase('Strips bucket prefix from S3/R2 path to derive exact objectKey', () => {
    const pathWithBucket = 'https://abc.r2.cloudflarestorage.com/postnexa-media/workspaces/ws_user123/videos/test.mp4?token=1';
    const normalizedKey = normalizeR2ObjectKey(pathWithBucket);
    assert.strictEqual(normalizedKey, 'workspaces/ws_user123/videos/test.mp4');
  });

  testCase('Enforces workspace tenant boundary on normalized R2 objectKey', () => {
    const key = 'workspaces/workspace_alpha/videos/upload_123.mp4';
    assert.strictEqual(verifyR2ObjectWorkspaceOwnership(key, 'workspace_alpha'), true);
    assert.strictEqual(verifyR2ObjectWorkspaceOwnership(key, 'workspace_beta'), false);
  });

  console.log(`\n=== RESULTS: ${passedTests}/${totalTests} TESTS PASSED ===\n`);
}

runAllTests();
