import { PrismaClient as PrismaClientDefault } from '@prisma/client';
import { PrismaClient as PrismaClientWasm } from '@prisma/client/wasm';
import { Pool, neonConfig } from '@neondatabase/serverless';
import { PrismaNeon } from '@prisma/adapter-neon';

type PrismaClient = PrismaClientDefault;

declare global {
  // eslint-disable-next-line no-var
  var prisma: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var _neonPool: Pool | undefined;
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

export function sanitizeDatabaseUrl(raw: string | undefined): string {
  if (!raw) return '';
  let str = raw.trim();
  if (
    (str.startsWith('"') && str.endsWith('"')) ||
    (str.startsWith("'") && str.endsWith("'"))
  ) {
    str = str.slice(1, -1).trim();
  }
  return str;
}

export function getDatabaseUrl(): string {
  let envUrl = process.env.DATABASE_URL || '';
  if (!envUrl) {
    try {
      const g = globalThis as any;
      const cfSymbol = Symbol.for('__cloudflare-context__');
      const cfContext = g[cfSymbol] || g.__cf_context__;
      if (cfContext?.env?.DATABASE_URL) {
        envUrl = cfContext.env.DATABASE_URL;
      } else if (g.env?.DATABASE_URL) {
        envUrl = g.env.DATABASE_URL;
      }
    } catch {
      // Context lookup fallback
    }
  }
  return sanitizeDatabaseUrl(envUrl);
}

function createPrismaClient(): PrismaClient {
  const envUrl = getDatabaseUrl();
  const isPostgres = envUrl.startsWith('postgres://') || envUrl.startsWith('postgresql://');
  const isCloudflare = typeof (globalThis as any).WebSocketPair !== 'undefined' || process.env.NEXT_RUNTIME === 'edge';

  if (isPostgres || isCloudflare) {
    if (!envUrl) {
      throw new Error('DATABASE_URL is not set or not accessible in Cloudflare Worker environment.');
    }
    const connectionString = envUrl;
    let pool = global._neonPool;
    if (!pool) {
      pool = new Pool({ connectionString });
      if (process.env.NODE_ENV !== 'production') {
        global._neonPool = pool;
      }
    }
    const adapter = new PrismaNeon(pool);
    const ClientConstructor = isCloudflare ? (PrismaClientWasm as unknown as typeof PrismaClientDefault) : PrismaClientDefault;
    return new ClientConstructor({
      adapter,
      log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
    });
  }

  const rawPath = envUrl.startsWith('file:') ? envUrl.replace(/^file:/, '') : envUrl;
  let normalizedPath = rawPath.replace(/\\/g, '/');
  if (!normalizedPath || normalizedPath === './dev.db' || normalizedPath === 'dev.db') {
    normalizedPath = `${process.cwd().replace(/\\/g, '/')}/prisma/dev.db`;
  }
  const dbUrl = normalizedPath.startsWith('file:') ? normalizedPath : `file:${normalizedPath}`;

  return new PrismaClientDefault({
    datasources: {
      db: {
        url: dbUrl,
      },
    },
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });
}

let _clientInstance: PrismaClient | null = null;

export function getClient(): PrismaClient {
  if (global.prisma) {
    return global.prisma;
  }
  if (!_clientInstance) {
    const client = createPrismaClient();
    _clientInstance = client;
    if (process.env.NODE_ENV !== 'production') {
      global.prisma = client;
    }
  }
  return _clientInstance;
}

export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getClient();
    const value = Reflect.get(client, prop, receiver);
    if (typeof value === 'function') {
      return value.bind(client);
    }
    return value;
  },
});

export default prisma;
