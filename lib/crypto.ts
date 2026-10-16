import crypto from 'crypto';

const ALGORITHM = 'aes-256-cbc';
const IV_LENGTH = 16;

function sanitizeSecret(val: string | undefined): string {
  if (!val) return '';
  let str = val.trim();
  if (
    (str.startsWith('"') && str.endsWith('"')) ||
    (str.startsWith("'") && str.endsWith("'"))
  ) {
    str = str.slice(1, -1).trim();
  }
  return str;
}

export function getEncryptionKey(): string {
  let key = process.env.ENCRYPTION_KEY;
  if (!key) {
    try {
      const g = globalThis as any;
      const cfContext = g[Symbol.for('__cloudflare-context__')] || g.__cf_context__;
      if (cfContext?.env?.ENCRYPTION_KEY) {
        key = cfContext.env.ENCRYPTION_KEY;
      } else if (g.env?.ENCRYPTION_KEY) {
        key = g.env.ENCRYPTION_KEY;
      }
    } catch {
      // Not in Cloudflare request context
    }
  }
  return sanitizeSecret(key) || '0123456789abcdef0123456789abcdef';
}

/**
 * Encrypt sensitive string such as OAuth access and refresh tokens
 */
export function encryptToken(text: string): string {
  if (!text) return '';
  try {
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(
      ALGORITHM,
      Buffer.from(key.padEnd(32, '0').slice(0, 32)),
      iv
    );
    let encrypted = cipher.update(text);
    encrypted = Buffer.concat([encrypted, cipher.final()]);
    return `${iv.toString('hex')}:${encrypted.toString('hex')}`;
  } catch (error) {
    console.error('Failed to encrypt token:', error);
    return text;
  }
}

/**
 * Decrypt encrypted OAuth token
 */
export function decryptToken(text: string): string {
  if (!text) return '';
  try {
    const textParts = text.split(':');
    if (textParts.length !== 2) return text;
    const iv = Buffer.from(textParts[0], 'hex');
    const encryptedText = Buffer.from(textParts[1], 'hex');
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(
      ALGORITHM,
      Buffer.from(key.padEnd(32, '0').slice(0, 32)),
      iv
    );
    let decrypted = decipher.update(encryptedText);
    decrypted = Buffer.concat([decrypted, decipher.final()]);
    return decrypted.toString();
  } catch (error) {
    console.error('Failed to decrypt token:', error);
    return text;
  }
}
