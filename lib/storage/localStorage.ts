import fs from 'fs';
import path from 'path';
import { IStorageProvider, StoredFile } from './index';

function isWorkerRuntime(): boolean {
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

export class LocalStorageProvider implements IStorageProvider {
  private uploadDir: string;
  private publicPrefix: string;

  constructor() {
    if (process.env.UPLOAD_DIR) {
      this.uploadDir = path.isAbsolute(process.env.UPLOAD_DIR)
        ? process.env.UPLOAD_DIR
        : path.join(process.cwd(), process.env.UPLOAD_DIR);
    } else {
      this.uploadDir = path.join(process.cwd(), 'public', 'uploads');
    }
    this.publicPrefix = '/uploads';

    if (!isWorkerRuntime() && typeof fs?.existsSync === 'function' && typeof fs?.mkdirSync === 'function') {
      try {
        if (!fs.existsSync(this.uploadDir)) {
          fs.mkdirSync(this.uploadDir, { recursive: true });
        }
      } catch (err) {
        console.warn('[LocalStorageProvider] Could not create local uploadDir (filesystem read-only or virtual):', err);
      }
    }
  }

  async uploadFile(file: Buffer, filename: string, mimeType: string): Promise<StoredFile> {
    if (isWorkerRuntime()) {
      throw new Error('Local filesystem storage is not supported in Cloudflare Workers. Please configure Cloudflare R2.');
    }

    const ext = path.extname(filename);
    const baseName = path.basename(filename, ext);
    const uniqueFilename = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}${ext}`;
    const filePath = path.join(this.uploadDir, uniqueFilename);

    await fs.promises.writeFile(filePath, file);

    const publicUrl = `${this.publicPrefix}/${uniqueFilename}`;

    return {
      filename: uniqueFilename,
      originalName: filename,
      mimeType,
      size: file.length,
      url: publicUrl,
      thumbnailUrl: mimeType.startsWith('image/') ? publicUrl : undefined,
    };
  }

  async deleteFile(urlOrFilename: string): Promise<boolean> {
    try {
      const filename = path.basename(urlOrFilename);
      const filePath = path.join(this.uploadDir, filename);
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
        return true;
      }
      return false;
    } catch (error) {
      console.error('Failed to delete file:', error);
      return false;
    }
  }

  getPublicUrl(filename: string): string {
    const base = process.env.APP_URL || 'http://localhost:3000';
    return `${base}${this.publicPrefix}/${filename}`;
  }
}
