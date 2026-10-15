import fs from 'fs';
import path from 'path';
import { 
  S3Client, 
  PutObjectCommand, 
  GetObjectCommand, 
  DeleteObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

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
  return sanitizeEnv(process.env.R2_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID);
}

export function getR2AccessKeyId(): string {
  return sanitizeEnv(process.env.R2_ACCESS_KEY_ID || process.env.CLOUDFLARE_R2_ACCESS_KEY_ID || process.env.R2_ACCESS_KEY);
}

export function getR2SecretAccessKey(): string {
  return sanitizeEnv(process.env.R2_SECRET_ACCESS_KEY || process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || process.env.R2_SECRET_KEY);
}

export function getR2BucketName(): string {
  return sanitizeEnv(process.env.R2_BUCKET_NAME || process.env.CLOUDFLARE_R2_BUCKET || process.env.R2_BUCKET || 'postnexa-media');
}

export function isR2Configured(): boolean {
  return Boolean(
    getR2AccountId() &&
    getR2AccessKeyId() &&
    getR2SecretAccessKey() &&
    getR2BucketName()
  );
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
    throw new Error('Cloudflare R2 is not configured in environment variables.');
  }

  // Attempt auto-sync of CORS once per server instance if R2 is configured
  if (!r2CorsSyncAttempted) {
    r2CorsSyncAttempted = true;
    syncR2BucketCors().catch(() => {});
  }

  const client = getR2Client();
  const bucketName = getR2BucketName();
  const objectKey = buildR2ObjectKey(workspaceId, fileName);
  const normalizedMime = resolveMimeType(fileName, mimeType);

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: objectKey,
    ContentType: normalizedMime,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });

  return { uploadUrl, objectKey, mimeType: normalizedMime };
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

  if (!isR2Configured()) {
    console.log(`[R2 Storage Simulation] Deletion logged for key ${objectKey} (R2 not configured in env)`);
    return { success: true };
  }

  try {
    const client = getR2Client();
    const bucketName = process.env.R2_BUCKET_NAME!;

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

/**
  * Resolve a media URL or R2 object key into a usable URL for publishing or player display
  */
export async function resolveMediaAccessUrl(mediaUrl: string, workspaceId?: string): Promise<string> {
  if (!mediaUrl) return '';

  // Detect and reject legacy invalid AWS S3 URLs
  if (mediaUrl.includes('amazonaws.com') || mediaUrl.includes('social-media-os-assets.s3')) {
    console.warn(`[R2 Storage Resolver] Flagged legacy invalid S3 URL: ${mediaUrl}`);
    return '';
  }

  // Local uploads or absolute HTTP URLs return as is
  if (mediaUrl.startsWith('/uploads/') || mediaUrl.startsWith('http://localhost') || mediaUrl.startsWith('http://127.0.0.1')) {
    return mediaUrl;
  }

  // Handle R2 object keys or R2 domain URLs
  if (
    mediaUrl.includes('r2.cloudflarestorage.com') ||
    mediaUrl.includes('r2.dev') ||
    mediaUrl.startsWith('workspaces/')
  ) {
    let objectKey = mediaUrl;
    if (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://')) {
      try {
        objectKey = new URL(mediaUrl).pathname.replace(/^\//, '');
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

    if (process.env.R2_PUBLIC_DOMAIN) {
      const publicDomain = process.env.R2_PUBLIC_DOMAIN.replace(/\/+$/, '');
      return `${publicDomain}/${objectKey}`;
    }

    if (isR2Configured()) {
      return getPresignedDownloadUrl(objectKey, 3600);
    }
  }

  return mediaUrl;
}

export async function uploadMediaAsset(
  workspaceId: string,
  fileName: string,
  buffer: Buffer,
  mimeType: string
): Promise<StorageUploadResult> {
  const isR2 = isR2Configured();

  if (isR2) {
    try {
      const client = getR2Client();
      const bucketName = getR2BucketName();
      const objectKey = buildR2ObjectKey(workspaceId, fileName);
      const normalizedMime = resolveMimeType(fileName, mimeType);

      await client.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: objectKey,
          Body: buffer,
          ContentType: normalizedMime,
        })
      );

      const presignedDownloadUrl = await getPresignedDownloadUrl(objectKey, 3600);
      console.log(`[R2 Private Storage] File uploaded to R2 Object Key: ${objectKey}`);

      return {
        url: presignedDownloadUrl,
        key: objectKey,
        storageProvider: 'R2',
      };
    } catch (err) {
      console.error('[R2 Storage Error] Falling back to local storage:', err);
    }
  }

  // Local Storage Fallback (only on environments with writable filesystem)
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
