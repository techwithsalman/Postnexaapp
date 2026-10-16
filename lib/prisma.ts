import { PrismaClient } from '@prisma/client';
import { Pool, neonConfig } from '@neondatabase/serverless';
import { PrismaNeon } from '@prisma/adapter-neon';

declare global {
  // eslint-disable-next-line no-var
  var prisma: PrismaClient | undefined;
}

// In standard Node.js environments (local dev / tests), provide WebSocket polyfill to neonConfig
if (typeof WebSocket === 'undefined') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ws = require('ws');
    neonConfig.webSocketConstructor = ws;
  } catch {
    // Native WebSocket will be used on Cloudflare Workers / Edge
  }
}

function getResolvedDatabaseUrl(): { dbUrl: string; isPostgres: boolean; absolutePath: string } {
  const envUrl = process.env.DATABASE_URL || '';
  
  if (envUrl.startsWith('postgres://') || envUrl.startsWith('postgresql://')) {
    return { dbUrl: envUrl, isPostgres: true, absolutePath: 'PostgreSQL Database' };
  }

  const rawPath = envUrl.startsWith('file:') ? envUrl.replace(/^file:/, '') : envUrl;

  let normalizedPath = rawPath.replace(/\\/g, '/');
  if (!normalizedPath || normalizedPath === './dev.db' || normalizedPath === 'dev.db') {
    normalizedPath = `${process.cwd().replace(/\\/g, '/')}/prisma/dev.db`;
  }

  const dbUrl = normalizedPath.startsWith('file:') ? normalizedPath : `file:${normalizedPath}`;
  return { dbUrl, isPostgres: false, absolutePath: normalizedPath };
}

const { dbUrl, isPostgres, absolutePath: dbPath } = getResolvedDatabaseUrl();

if (process.env.NEXT_RUNTIME !== 'edge' && typeof (globalThis as any).WebSocketPair === 'undefined') {
  console.log(`[DATABASE DIAGNOSTIC] Absolute Database Path: ${dbPath}`);
}

function createPrismaClient(): PrismaClient {
  if (isPostgres) {
    const pool = new Pool({ connectionString: dbUrl });
    const adapter = new PrismaNeon(pool);
    return new PrismaClient({
      adapter,
      log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
    });
  }

  return new PrismaClient({
    datasources: {
      db: {
        url: dbUrl,
      },
    },
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });
}

export const prisma = global.prisma || createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  global.prisma = prisma;
}

if (
  process.env.NODE_ENV === 'development' &&
  process.env.RUN_DB_DIAGNOSTICS === 'true' &&
  Boolean(process.env.DATABASE_URL) &&
  process.env.NEXT_RUNTIME !== 'edge' &&
  typeof (globalThis as any).WebSocketPair === 'undefined'
) {
  prisma.socialAccount
    .findFirst({
      where: { platform: 'TIKTOK', status: 'CONNECTED' },
    })
    .then((acc) => {
      console.log(`[DATABASE DIAGNOSTIC] TikTok SocialAccount Found: ${Boolean(acc)}`);
      if (acc) {
        console.log(`[DATABASE DIAGNOSTIC] TikTok User: @${acc.username} (${acc.name})`);
      }
    })
    .catch(() => {
      console.log('[DATABASE DIAGNOSTIC] TikTok SocialAccount Found: false');
    });
}

export default prisma;


