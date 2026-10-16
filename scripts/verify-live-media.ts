import assert from 'assert';

async function verifyLiveMedia() {
  console.log('====================================================');
  console.log('🚀 TESTING LIVE POSTNEXA PRODUCTION MEDIA UPLOAD');
  console.log('   Target: https://app.postnexa.world');
  console.log('   Worker: postnexa-production');
  console.log('   Bucket: postnexa-media');
  console.log('====================================================\n');

  const BASE_URL = 'https://app.postnexa.world';
  let cookie = '';

  // 1. Authenticate with test user
  console.log('1. Authenticating as test user (testverify999@postnexa.world)...');
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'testverify999@postnexa.world',
      password: 'TestPass1234!',
    }),
  });

  console.log(`   Login Status: ${loginRes.status}`);
  const setCookie = loginRes.headers.get('set-cookie');
  if (setCookie) {
    cookie = setCookie.split(';')[0];
  }
  const loginData = await loginRes.json();
  assert.strictEqual(loginRes.status, 200, `Login must succeed: ${JSON.stringify(loginData)}`);
  assert.ok(cookie, 'Must receive session cookie');
  console.log(`   ✅ Logged in successfully as: ${loginData.user?.email}`);
  console.log(`   ✅ Workspace ID: ${loginData.workspace?.id}`);

  // 2. Upload a Real Image via POST /api/upload
  console.log('\n2. Testing Real Image Upload via POST /api/upload...');
  // Valid 1x1 red PNG binary
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const originalPngBuffer = Buffer.from(pngBase64, 'base64');
  const imageBlob = new Blob([originalPngBuffer], { type: 'image/png' });

  const imageFormData = new FormData();
  imageFormData.append('file', imageBlob, 'test-live-pixel.png');

  const uploadImgRes = await fetch(`${BASE_URL}/api/upload`, {
    method: 'POST',
    headers: { Cookie: cookie },
    body: imageFormData,
  });

  const uploadImgData = await uploadImgRes.json();
  console.log(`   Upload Image Status: ${uploadImgRes.status}`);
  console.log('   Upload Image Response:', JSON.stringify(uploadImgData, null, 2));

  assert.strictEqual(uploadImgRes.status, 200, `Image upload must return 200: ${JSON.stringify(uploadImgData)}`);
  assert.strictEqual(uploadImgData.success, true, 'Image upload response must have success=true');
  assert.ok(uploadImgData.media?.url, 'Image upload response must have media.url');
  assert.ok(uploadImgData.media?.filename, 'Image upload response must have media.filename');

  const imageUrl = uploadImgData.media.url;
  const imageKey = uploadImgData.media.filename;
  console.log(`   ✅ Image uploaded to R2 Object Key: ${imageKey}`);
  console.log(`   ✅ Playback/Preview URL: ${imageUrl}`);

  // 3. Test Image Retrieval & Preview
  console.log('\n3. Testing Live Image Retrieval and Preview...');
  const fetchImgRes = await fetch(imageUrl);
  console.log(`   Image Fetch Status: ${fetchImgRes.status}`);
  console.log(`   Content-Type: ${fetchImgRes.headers.get('content-type')}`);
  console.log(`   Content-Length: ${fetchImgRes.headers.get('content-length')}`);
  console.log(`   ETag: ${fetchImgRes.headers.get('etag')}`);
  console.log(`   Cache-Control: ${fetchImgRes.headers.get('cache-control')}`);

  assert.strictEqual(fetchImgRes.status, 200, 'Image retrieval must return HTTP 200');
  assert.strictEqual(fetchImgRes.headers.get('content-type'), 'image/png', 'Content-Type must be image/png');

  const retrievedImgBytes = Buffer.from(await fetchImgRes.arrayBuffer());
  assert.strictEqual(
    retrievedImgBytes.length,
    originalPngBuffer.length,
    'Retrieved image size must match uploaded image size'
  );
  assert.ok(
    retrievedImgBytes.equals(originalPngBuffer),
    'Retrieved image bytes must match uploaded bytes byte-for-byte'
  );
  console.log('   ✅ Real Image retrieved successfully from Cloudflare R2! Exact byte-for-byte match.');

  // 4. Test Video Upload via POST /api/upload
  console.log('\n4. Testing Real Video Upload via POST /api/upload...');
  // Create a 2KB dummy MP4 binary with valid video signature
  const mp4Header = Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, // ftyp
    0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
  ]);
  const mp4Body = Buffer.alloc(2048, 0xaa);
  const originalMp4Buffer = Buffer.concat([mp4Header, mp4Body]);
  const videoBlob = new Blob([originalMp4Buffer], { type: 'video/mp4' });

  const videoFormData = new FormData();
  videoFormData.append('file', videoBlob, 'test-live-sample.mp4');

  const uploadVideoRes = await fetch(`${BASE_URL}/api/upload`, {
    method: 'POST',
    headers: { Cookie: cookie },
    body: videoFormData,
  });

  const uploadVideoData = await uploadVideoRes.json();
  console.log(`   Upload Video Status: ${uploadVideoRes.status}`);
  console.log('   Upload Video Response:', JSON.stringify(uploadVideoData, null, 2));

  assert.strictEqual(uploadVideoRes.status, 200, `Video upload must return 200: ${JSON.stringify(uploadVideoData)}`);
  assert.strictEqual(uploadVideoData.success, true, 'Video upload response must have success=true');

  const videoUrl = uploadVideoData.media.url;
  const videoKey = uploadVideoData.media.filename;
  console.log(`   ✅ Video uploaded to R2 Object Key: ${videoKey}`);
  console.log(`   ✅ Playback/Preview URL: ${videoUrl}`);

  // 5. Test Video Retrieval & Preview
  console.log('\n5. Testing Live Video Retrieval...');
  const fetchVideoRes = await fetch(videoUrl);
  console.log(`   Video Fetch Status: ${fetchVideoRes.status}`);
  console.log(`   Content-Type: ${fetchVideoRes.headers.get('content-type')}`);
  console.log(`   Accept-Ranges: ${fetchVideoRes.headers.get('accept-ranges')}`);

  assert.strictEqual(fetchVideoRes.status, 200, 'Video retrieval must return HTTP 200');
  assert.strictEqual(fetchVideoRes.headers.get('content-type'), 'video/mp4');
  assert.strictEqual(fetchVideoRes.headers.get('accept-ranges'), 'bytes');

  const retrievedVideoBytes = Buffer.from(await fetchVideoRes.arrayBuffer());
  assert.strictEqual(retrievedVideoBytes.length, originalMp4Buffer.length);
  assert.ok(retrievedVideoBytes.equals(originalMp4Buffer), 'Video bytes must match uploaded bytes');
  console.log('   ✅ Video retrieved successfully from Cloudflare R2!');

  // 6. Test Video Range Streaming (Preview / Scrubbing)
  console.log('\n6. Testing Video HTTP Range Streaming (206 Partial Content for video player preview)...');
  const rangeRes = await fetch(videoUrl, {
    headers: { Range: 'bytes=0-99' },
  });
  console.log(`   Range Request Status: ${rangeRes.status}`);
  console.log(`   Content-Range: ${rangeRes.headers.get('content-range')}`);
  console.log(`   Content-Length: ${rangeRes.headers.get('content-length')}`);

  assert.strictEqual(rangeRes.status, 206, 'Video range request must return HTTP 206 Partial Content');
  assert.ok(rangeRes.headers.get('content-range')?.startsWith('bytes 0-99/'), 'Content-Range must reflect byte range');
  const rangeBytes = Buffer.from(await rangeRes.arrayBuffer());
  assert.strictEqual(rangeBytes.length, 100, 'Received range chunk must be exactly 100 bytes');
  assert.ok(rangeBytes.equals(originalMp4Buffer.subarray(0, 100)), 'Range chunk must match original data slice');
  console.log('   ✅ Video Range Streaming verified (206 Partial Content working for browser player scrubbing)!');

  // 7. Test Direct Browser-to-R2 Streaming Upload Flow (used by bulk-upload and create-post)
  console.log('\n7. Testing Direct Upload Flow (/api/upload/presigned -> PUT -> /api/upload/finalize)...');
  const presignRes = await fetch(`${BASE_URL}/api/upload/presigned`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
    },
    body: JSON.stringify({
      filename: 'direct-upload-test.png',
      mimeType: 'image/png',
      size: originalPngBuffer.length,
    }),
  });
  const presignData = await presignRes.json();
  console.log(`   Presign Status: ${presignRes.status}`);
  console.log('   Presign Data:', JSON.stringify(presignData, null, 2));

  assert.strictEqual(presignRes.status, 200);
  assert.ok(presignData.uploadUrl, 'Must return uploadUrl');
  assert.ok(presignData.objectKey, 'Must return objectKey');

  // Execute direct PUT to uploadUrl
  console.log(`   PUT to direct upload URL: ${presignData.uploadUrl}...`);
  const directPutRes = await fetch(presignData.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'image/png',
      Cookie: cookie,
    },
    body: originalPngBuffer,
  });
  console.log(`   Direct PUT Status: ${directPutRes.status}`);
  assert.strictEqual(directPutRes.status, 200, 'Direct PUT must succeed');

  // Finalize direct upload
  console.log('   Finalizing direct upload via /api/upload/finalize...');
  const finalizeRes = await fetch(`${BASE_URL}/api/upload/finalize`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
    },
    body: JSON.stringify({
      objectKey: presignData.objectKey,
      filename: 'direct-upload-test.png',
      mimeType: 'image/png',
      size: originalPngBuffer.length,
    }),
  });
  const finalizeData = await finalizeRes.json();
  console.log(`   Finalize Status: ${finalizeRes.status}`);
  console.log('   Finalize Data:', JSON.stringify(finalizeData, null, 2));

  assert.strictEqual(finalizeRes.status, 200);
  assert.strictEqual(finalizeData.success, true);
  assert.ok(finalizeData.media?.url);

  // Retrieve finalized media
  const verifyDirectRes = await fetch(finalizeData.media.url);
  assert.strictEqual(verifyDirectRes.status, 200);
  const verifyDirectBytes = Buffer.from(await verifyDirectRes.arrayBuffer());
  assert.ok(verifyDirectBytes.equals(originalPngBuffer));
  console.log('   ✅ Direct Upload + Finalize + Retrieval flow verified successfully!');

  console.log('\n====================================================');
  console.log('🎉 ALL LIVE PRODUCTION MEDIA STORAGE TESTS PASSED!');
  console.log('====================================================\n');
}

verifyLiveMedia().catch((err) => {
  console.error('\n❌ LIVE VERIFICATION FAILED:', err);
  process.exit(1);
});
