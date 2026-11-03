import fs from 'fs';
import path from 'path';
import { 
  S3Client, 
  PutObjectCommand, 
  GetObjectCommand,
  HeadObjectCommand, 
  DeleteObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getEnv } from '@/lib/env';

export interface StorageUploadResult {
  url: string;
  key: string;
  storageProvider: 'R2' | 'LOCAL';
}

function sanitizeEnv(val: string | undefined): string {
  if (!val) return '';
  return val.trim().replace(/^["']|["']$/g, '').replace(/\r/g, '');
}

export function getR2AccountId(): string {
  return sanitizeEnv(getEnv('R2_ACCOUNT_ID') || getEnv('CLOUDFLARE_ACCOUNT_ID'));
}

export function getR2AccessKeyId(): string {
  return sanitizeEnv(getEnv('R2_ACCESS_KEY_ID') || getEnv('CLOUDFLARE_R2_ACCESS_KEY_ID') || getEnv('R2_ACCESS_KEY'));
}

export function getR2SecretAccessKey(): string {
  return sanitizeEnv(getEnv('R2_SECRET_ACCESS_KEY') || getEnv('CLOUDFLARE_R2_SECRET_ACCESS_KEY') || getEnv('R2_SECRET_KEY'));
}

export function getR2BucketName(): string {
  return sanitizeEnv(getEnv('R2_BUCKET_NAME') || getEnv('CLOUDFLARE_R2_BUCKET') || getEnv('R2_BUCKET') || 'postnexa-media');
}

export function getR2Bucket(): any {
  try {
    // @ts-ignore
    const { getCloudflareContext } = require('@opennextjs/cloudflare');
    const ctx = getCloudflareContext();
    if (ctx?.env?.R2_BUCKET) {
      return ctx.env.R2_BUCKET;
    }
  } catch {
    // Context lookup fallback
  }

  try {
    const g = globalThis as any;
    const cfSymbol = Symbol.for('__cloudflare-context__');
    const cfContext = g[cfSymbol] || g.__cf_context__;
    if (cfContext?.env?.R2_BUCKET) {
      return cfContext.env.R2_BUCKET;
    }
    if (g.env?.R2_BUCKET) {
      return g.env.R2_BUCKET;
    }
  } catch {
    // Global lookup fallback
  }

  return null;
}

export function isCloudflareRuntime(): boolean {
  try {
    if (typeof (globalThis as any).WebSocketPair !== 'undefined') return true;
    if (typeof (navigator as any) !== 'undefined' && (navigator as any).userAgent === 'Cloudflare-Workers') return true;
    const g = globalThis as any;
    if (g[Symbol.for('__cloudflare-context__')] || g.__cf_context__ || g.env) return true;
    if (process.env.NEXT_RUNTIME === 'edge') return true;
    if (process.env.CF_PAGES || process.env.CLOUDFLARE_WORKERS) return true;
    if ((process.env.STORAGE_PROVIDER || '').toLowerCase() === 'r2') return true;
  } catch {
    // ignore
  }
  return false;
}

export function hasS3Credentials(): boolean {
  return Boolean(
    getR2AccountId() &&
    getR2AccessKeyId() &&
    getR2SecretAccessKey() &&
    getR2BucketName()
  );
}

export function isR2Configured(): boolean {
  return Boolean(hasS3Credentials() || getR2Bucket());
}

export function getR2Client(): S3Client {
  const accountId = getR2AccountId();
  const accessKeyId = getR2AccessKeyId();
  const secretAccessKey = getR2SecretAccessKey();

  return new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });
}

export function resolveMimeType(fileName: string, mimeType?: string): string {
  if (mimeType && mimeType !== 'application/octet-stream' && mimeType !== '') {
    const clean = mimeType.split(';')[0].trim().toLowerCase();
    if (clean) return clean;
  }
  const ext = fileName.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'mp4':
    case 'm4v':
      return 'video/mp4';
    case 'mov':
      return 'video/quicktime';
    case 'webm':
      return 'video/webm';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    default:
      return mimeType || 'application/octet-stream';
  }
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function buildR2ObjectKey(workspaceId: string, fileName: string): string {
  const cleanName = sanitizeFileName(fileName);
  return `workspaces/${workspaceId}/videos/${Date.now()}_${cleanName}`;
}

let r2CorsSyncAttempted = false;

/**
 * Programmatically synchronize Cloudflare R2 bucket CORS configuration
 */
export async function syncR2BucketCors(origin?: string): Promise<{ success: boolean; origins?: string[]; error?: string }> {
  if (!isR2Configured()) {
    return { success: false, error: 'Cloudflare R2 is not configured in environment variables.' };
  }

  const client = getR2Client();
  const bucketName = getR2BucketName();

  const allowedOrigins = Array.from(new Set([
    '*',
    'https://app.postnexa.world',
    'https://postnexaapp.netlify.app',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    origin || '',
  ])).filter(Boolean);

  try {
    const { PutBucketCorsCommand } = await import('@aws-sdk/client-s3');
    const command = new PutBucketCorsCommand({
      Bucket: bucketName,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedHeaders: ['*'],
            AllowedMethods: ['GET', 'PUT', 'HEAD', 'POST', 'DELETE'],
            AllowedOrigins: allowedOrigins,
            ExposeHeaders: ['ETag', 'Content-Range', 'Content-Length'],
            MaxAgeSeconds: 3600,
          },
        ],
      },
    });

    await client.send(command);
    console.log('[R2 Storage] Successfully updated R2 bucket CORS configuration for origins:', allowedOrigins);
    return { success: true, origins: allowedOrigins };
  } catch (err: any) {
    console.warn('[R2 Storage Warning] Failed to update R2 CORS via API (token may require Admin permissions):', err?.message);
    return { success: false, error: err?.message };
  }
}

/**
  * Generate a short-lived presigned HTTP PUT upload URL for direct browser uploads to private R2 bucket
  */
export async function getPresignedUploadUrl(
  workspaceId: string,
  fileName: string,
  mimeType: string,
  expiresInSeconds = 900
): Promise<{ uploadUrl: string; objectKey: string; mimeType: string }> {
  if (!isR2Configured()) {
    throw new Error('Cloudflare R2 is not configured in environment variables or bucket bindings.');
  }

  const objectKey = buildR2ObjectKey(workspaceId, fileName);
  const normalizedMime = resolveMimeType(fileName, mimeType);

  if (hasS3Credentials()) {
    // Attempt auto-sync of CORS once per server instance if R2 is configured
    if (!r2CorsSyncAttempted) {
      r2CorsSyncAttempted = true;
      syncR2BucketCors().catch(() => {});
    }

    const client = getR2Client();
    const bucketName = getR2BucketName();

    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: objectKey,
      ContentType: normalizedMime,
    });

    const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
    return { uploadUrl, objectKey, mimeType: normalizedMime };
  }

  if (getR2Bucket()) {
    const appUrl = getEnv('NEXT_PUBLIC_APP_URL') || getEnv('APP_URL') || '';
    const uploadUrl = `${appUrl.replace(/\/+$/, '')}/api/upload/direct?key=${encodeURIComponent(objectKey)}`;
    return { uploadUrl, objectKey, mimeType: normalizedMime };
  }

  throw new Error('Cloudflare R2 is not configured in environment variables.');
}

/**
 * Initiate an S3/R2 Multipart Upload for large videos (up to 500MB+)
 */
export async function initiateR2MultipartUpload(
  workspaceId: string,
  fileName: string,
  mimeType: string
): Promise<{ uploadId: string; objectKey: string }> {
  if (!isR2Configured()) {
    throw new Error('Cloudflare R2 is not configured in environment variables.');
  }

  const client = getR2Client();
  const bucketName = process.env.R2_BUCKET_NAME!;
  const objectKey = buildR2ObjectKey(workspaceId, fileName);

  const command = new CreateMultipartUploadCommand({
    Bucket: bucketName,
    Key: objectKey,
    ContentType: mimeType,
  });

  const res = await client.send(command);
  if (!res.UploadId) {
    throw new Error('Failed to initiate R2 multipart upload session.');
  }

  return { uploadId: res.UploadId, objectKey };
}

/**
 * Generate a presigned URL to upload a single part in a multipart upload
 */
export async function getPresignedPartUploadUrl(
  workspaceId: string,
  objectKey: string,
  uploadId: string,
  partNumber: number,
  expiresInSeconds = 900
): Promise<string> {
  if (!isR2Configured()) {
    throw new Error('Cloudflare R2 is not configured in environment variables.');
  }

  if (!verifyR2ObjectWorkspaceOwnership(objectKey, workspaceId)) {
    throw new Error('Unauthorized cross-client access to R2 object key.');
  }

  const client = getR2Client();
  const bucketName = process.env.R2_BUCKET_NAME!;

  const command = new UploadPartCommand({
    Bucket: bucketName,
    Key: objectKey,
    UploadId: uploadId,
    PartNumber: partNumber,
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

/**
 * Complete an S3/R2 Multipart Upload after all parts have been uploaded
 */
export async function completeR2MultipartUpload(
  workspaceId: string,
  objectKey: string,
  uploadId: string,
  parts: Array<{ PartNumber: number; ETag: string }>
): Promise<{ success: boolean; objectKey: string }> {
  if (!isR2Configured()) {
    throw new Error('Cloudflare R2 is not configured in environment variables.');
  }

  if (!verifyR2ObjectWorkspaceOwnership(objectKey, workspaceId)) {
    throw new Error('Unauthorized cross-client access to R2 object key.');
  }

  const client = getR2Client();
  const bucketName = process.env.R2_BUCKET_NAME!;

  const command = new CompleteMultipartUploadCommand({
    Bucket: bucketName,
    Key: objectKey,
    UploadId: uploadId,
    MultipartUpload: {
      Parts: parts.sort((a, b) => a.PartNumber - b.PartNumber),
    },
  });

  await client.send(command);
  return { success: true, objectKey };
}

/**
 * Abort an S3/R2 Multipart Upload if cancelled or failed
 */
export async function abortR2MultipartUpload(
  workspaceId: string,
  objectKey: string,
  uploadId: string
): Promise<{ success: boolean }> {
  if (!isR2Configured()) return { success: true };

  if (!verifyR2ObjectWorkspaceOwnership(objectKey, workspaceId)) {
    return { success: false };
  }

  try {
    const client = getR2Client();
    const bucketName = process.env.R2_BUCKET_NAME!;

    const command = new AbortMultipartUploadCommand({
      Bucket: bucketName,
      Key: objectKey,
      UploadId: uploadId,
    });

    await client.send(command);
    return { success: true };
  } catch {
    return { success: false };
  }
}

/**
  * Generate a short-lived presigned HTTP GET download URL for private R2 object viewing & platform publishing
  */


export async function r2ObjectExists(objectKey: string): Promise<boolean> {
  const bucket = getR2Bucket();
  if (bucket) {
    try {
      const head = await bucket.head(objectKey);
      return Boolean(head);
    } catch {
      return false;
    }
  }
  if (hasS3Credentials()) {
    try {
      const client = getR2Client();
      await client.send(new HeadObjectCommand({ Bucket: getR2BucketName(), Key: objectKey }));
      return true;
    } catch {
      return false;
    }
  }
  return true;
}
export async function getPresignedDownloadUrl(
  objectKey: string,
  expiresInSeconds = 3600
): Promise<string> {
  if (!isR2Configured()) {
    throw new Error('Cloudflare R2 is not configured in environment variables.');
  }

  const client = getR2Client();
  const bucketName = process.env.R2_BUCKET_NAME!;

  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: objectKey,
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

/**
  * Enforce workspace tenant boundary on R2 object key
  */
export function verifyR2ObjectWorkspaceOwnership(objectKey: string, workspaceId: string): boolean {
  const expectedPrefix = `workspaces/${workspaceId}/`;
  return objectKey.startsWith(expectedPrefix);
}

/**
 * Safely delete an R2 video object after verifying workspace ownership and configuration
 */
export async function deleteR2Object(
  objectKey: string,
  workspaceId: string
): Promise<{ success: boolean; error?: string }> {
  if (!objectKey) {
    return { success: false, error: 'Empty object key' };
  }

  // Strict workspace tenant boundary check
  if (!verifyR2ObjectWorkspaceOwnership(objectKey, workspaceId)) {
    const err = `Security Error: Unauthorized workspace deletion attempt for key ${objectKey} by workspace ${workspaceId}`;
    console.error(`[R2 Security Guard] ${err}`);
    return { success: false, error: err };
  }

  const bucket = getR2Bucket();
  if (bucket) {
    try {
      await bucket.delete(objectKey);
      console.log(`[R2 Native Storage] Successfully deleted object key: ${objectKey}`);
      return { success: true };
    } catch (err: any) {
      console.error(`[R2 Native Storage Error] Failed to delete ${objectKey}:`, err);
      return { success: false, error: err?.message };
    }
  }

  if (hasS3Credentials()) {
    try {
      const client = getR2Client();
      const bucketName = getR2BucketName();

      await client.send(
        new DeleteObjectCommand({
          Bucket: bucketName,
          Key: objectKey,
        })
      );

      console.log(`[R2 Private Storage] Successfully deleted object key: ${objectKey}`);
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'R2 DeleteObjectCommand failed';
      console.error(`[R2 Storage Delete Error] Failed to delete ${objectKey}:`, err);
      return { success: false, error: msg };
    }
  }

  if (isCloudflareRuntime()) {
    return { success: false, error: 'Cloudflare R2 storage is not configured' };
  }

  console.log(`[R2 Storage Simulation] Deletion logged for key ${objectKey} (R2 not configured in env)`);
  return { success: true };
}

/**
  * Resolve a media URL or R2 object key into a usable URL for publishing or player display
  */
export async function resolveMediaAccessUrl(mediaUrl: string, workspaceId?: string): Promise<string> {
  if (!mediaUrl) return '';

  // Detect and reject archived/purged media URLs
  if (mediaUrl.startsWith('archived')) {
    console.warn("[R2 Storage Resolver] Rejected archived media URL:", mediaUrl);
    return '';
  }

  // Detect and reject legacy invalid AWS S3 URLs
  if (mediaUrl.includes('amazonaws.com') || mediaUrl.includes('social-media-os-assets.s3')) {
    console.warn(`[R2 Storage Resolver] Flagged legacy invalid S3 URL: ${mediaUrl}`);
    return '';
  }

  // Local uploads or absolute HTTP URLs return as is (unless pointing to R2 or media route)
  if (
    !mediaUrl.includes('r2.cloudflarestorage.com') &&
    !mediaUrl.includes('r2.dev') &&
    !mediaUrl.startsWith('workspaces/') &&
    (mediaUrl.startsWith('/uploads/') || mediaUrl.startsWith('http://localhost') || mediaUrl.startsWith('http://127.0.0.1'))
  ) {
    return mediaUrl;
  }

  // Handle R2 object keys or R2 domain URLs
  if (
    mediaUrl.includes('r2.cloudflarestorage.com') ||
    mediaUrl.includes('r2.dev') ||
    mediaUrl.startsWith('workspaces/') ||
    mediaUrl.startsWith('/api/media/')
  ) {
    let objectKey = mediaUrl;
    if (mediaUrl.startsWith('/api/media/')) {
      objectKey = mediaUrl.replace(/^\/api\/media\//, '');
    } else if (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://')) {
      try {
        const parsedUrl = new URL(mediaUrl);
        if (parsedUrl.pathname.startsWith('/api/media/')) {
          objectKey = parsedUrl.pathname.replace(/^\/api\/media\//, '');
        } else {
          objectKey = parsedUrl.pathname.replace(/^\//, '');
        }
      } catch {
        // ignore
      }
    }

    const wsIndex = objectKey.indexOf('workspaces/');
    if (wsIndex !== -1) {
      objectKey = objectKey.substring(wsIndex);
    }

    if (workspaceId && !verifyR2ObjectWorkspaceOwnership(objectKey, workspaceId)) {
      throw new Error(`Unauthorized cross-client access to R2 media asset for workspace: ${workspaceId}`);
    }

    const publicDomain = getEnv('R2_PUBLIC_DOMAIN');
    if (publicDomain) {
      const cleanDomain = publicDomain.replace(/\/+$/, '');
      return `${cleanDomain}/${objectKey}`;
    }

    if (hasS3Credentials()) {
      return getPresignedDownloadUrl(objectKey, 3600);
    }

    const appUrl = getEnv('NEXT_PUBLIC_APP_URL') || getEnv('APP_URL') || '';
    if (appUrl) {
      return `${appUrl.replace(/\/+$/, '')}/api/media/${objectKey}`;
    }

    return `/api/media/${objectKey}`;
  }

  return mediaUrl;
}

export async function uploadMediaAsset(
  workspaceId: string,
  fileName: string,
  buffer: Buffer,
  mimeType: string
): Promise<StorageUploadResult> {
  const objectKey = buildR2ObjectKey(workspaceId, fileName);
  const normalizedMime = resolveMimeType(fileName, mimeType);

  // 1. Native Cloudflare R2 bucket binding (zero-config, high-performance workerd binding)
  const bucket = getR2Bucket();
  if (bucket) {
    try {
      await bucket.put(objectKey, buffer, {
        httpMetadata: {
          contentType: normalizedMime,
        },
        customMetadata: {
          workspaceId,
          originalName: sanitizeFileName(fileName),
        },
      });

      const mediaUrl = await resolveMediaAccessUrl(objectKey, workspaceId);
      console.log(`[R2 Native Storage] File uploaded to R2 Object Key: ${objectKey}`);

      return {
        url: mediaUrl,
        key: objectKey,
        storageProvider: 'R2',
      };
    } catch (err: any) {
      console.error('[R2 Native Storage Error]:', err);
      if (isCloudflareRuntime()) {
        throw new Error(`Failed to upload to Cloudflare R2: ${err?.message || err}`);
      }
    }
  }

  // 2. AWS SDK S3 client fallback for R2 (when S3 credentials are configured)
  if (hasS3Credentials()) {
    try {
      const client = getR2Client();
      const bucketName = getR2BucketName();

      await client.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: objectKey,
          Body: buffer,
          ContentType: normalizedMime,
        })
      );

      const presignedDownloadUrl = await getPresignedDownloadUrl(objectKey, 3600);
      console.log(`[R2 S3 Storage] File uploaded to R2 Object Key: ${objectKey}`);

      return {
        url: presignedDownloadUrl,
        key: objectKey,
        storageProvider: 'R2',
      };
    } catch (err: any) {
      console.error('[R2 S3 Storage Error]:', err);
      if (isCloudflareRuntime()) {
        throw new Error(`Failed to upload to Cloudflare R2 via S3 client: ${err?.message || err}`);
      }
    }
  }

  // Never fall back to local filesystem storage in Cloudflare Workers / workerd runtime
  if (isCloudflareRuntime()) {
    throw new Error(
      'Cloudflare R2 storage is required in worker environments. R2 bucket binding "R2_BUCKET" is not configured, and local filesystem storage is disabled.'
    );
  }

  // Local Storage Fallback (only on local development environments with writable filesystem)
  if (typeof fs?.existsSync !== 'function' || typeof fs?.writeFileSync !== 'function' || typeof process?.cwd !== 'function') {
    throw new Error('Cloudflare R2 is required in worker environments. Local filesystem storage is not available.');
  }

  const uploadsDir = path.join(process.cwd(), 'public', 'uploads');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const uniqueFileName = `${Date.now()}_${sanitizeFileName(fileName)}`;
  const filePath = path.join(uploadsDir, uniqueFileName);
  fs.writeFileSync(filePath, buffer);

  const localUrl = `/uploads/${uniqueFileName}`;

  return {
    url: localUrl,
    key: uniqueFileName,
    storageProvider: 'LOCAL',
  };
}
