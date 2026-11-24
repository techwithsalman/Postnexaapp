import { PrismaClient as PrismaClientDefault } from '@prisma/client';
import { PrismaClient as PrismaClientWasm } from '@prisma/client/wasm';
import { Pool as NeonPool, neonConfig } from '@neondatabase/serverless';
import { PrismaNeon } from '@prisma/adapter-neon';
import { Pool as PgPool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';

type PrismaClient = PrismaClientDefault;

declare global {
  // eslint-disable-next-line no-var
  var prisma: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var _neonPool: NeonPool | undefined;
  // eslint-disable-next-line no-var
  var _pgPool: PgPool | undefined;
}

// Enable Neon's HTTP fetch query transport for stateless serverless & edge runtimes.
// This routes Pool.query() via stateless HTTP fetch to Neon's SQL proxy,
// eliminating persistent WebSocket deadlocks and stale socket reuse across Cloudflare Worker requests.
neonConfig.poolQueryViaFetch = true;

// In standard Node.js / Edge environments, prefer native globalThis.WebSocket
if (typeof globalThis.WebSocket !== 'undefined') {
  neonConfig.webSocketConstructor = globalThis.WebSocket;
} else {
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
  let envUrl = '';
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getCloudflareContext } = require('@opennextjs/cloudflare');
    const ctx = getCloudflareContext();
    if (ctx?.env?.HYPERDRIVE?.connectionString) {
      envUrl = ctx.env.HYPERDRIVE.connectionString;
    } else if (ctx?.env?.DATABASE_URL) {
      envUrl = ctx.env.DATABASE_URL;
    }
  } catch {
    // getCloudflareContext fallback
  }

  if (!envUrl) {
    try {
      const g = globalThis as any;
      const cfSymbol = Symbol.for('__cloudflare-context__');
      const cfContext = g[cfSymbol] || g.__cf_context__;
      if (cfContext?.env?.HYPERDRIVE?.connectionString) {
        envUrl = cfContext.env.HYPERDRIVE.connectionString;
      } else if (cfContext?.env?.DATABASE_URL) {
        envUrl = cfContext.env.DATABASE_URL;
      } else if (g.env?.HYPERDRIVE?.connectionString) {
        envUrl = g.env.HYPERDRIVE.connectionString;
      } else if (g.env?.DATABASE_URL) {
        envUrl = g.env.DATABASE_URL;
      }
    } catch {
      // Context lookup fallback
    }
  }

  if (!envUrl) {
    envUrl = process.env.DATABASE_URL || '';
  }

  return sanitizeDatabaseUrl(envUrl);
}

export function getCloudflareStore(): any {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getCloudflareContext } = require('@opennextjs/cloudflare');
    const ctx = getCloudflareContext();
    if (ctx) {
      return ctx;
    }
  } catch {
    // getCloudflareContext not available or outside request
  }
  try {
    const g = globalThis as any;
    const cfSymbol = Symbol.for('__cloudflare-context__');
    return g[cfSymbol] || g.__cf_context__ || null;
  } catch {
    return null;
  }
}

function createPrismaClient(cfStore?: any): PrismaClient {
  const envUrl = getDatabaseUrl();
  const isPostgres = envUrl.startsWith('postgres://') || envUrl.startsWith('postgresql://');
  const isCloudflare = typeof (globalThis as any).WebSocketPair !== 'undefined' || process.env.NEXT_RUNTIME === 'edge' || Boolean(cfStore);

  if (isPostgres || isCloudflare) {
    if (!envUrl) {
      throw new Error('DATABASE_URL is not set or not accessible in Cloudflare Worker environment.');
    }
    const connectionString = envUrl;
    const isNeon = connectionString.includes('neon.tech');

    let adapter: any;
    if (isNeon) {
      let pool: NeonPool;
      if (cfStore) {
        if (!cfStore._neonPool) {
          cfStore._neonPool = new NeonPool({ connectionString });
        }
        pool = cfStore._neonPool;
      } else {
        // In local dev/Node.js, create pool with reconnect handling and error listener to prevent dead WebSocket socket reuse
        if (!global._neonPool) {
          global._neonPool = new NeonPool({ connectionString });
          global._neonPool.on('error', (err: any) => {
            console.warn('[Neon Pool Connection Reset]', err?.message);
            global._neonPool = undefined;
          });
        }
        pool = isCloudflare ? new NeonPool({ connectionString }) : global._neonPool;
      }
      adapter = new PrismaNeon(pool);
    } else {
      // Supabase or standard PostgreSQL via @prisma/adapter-pg
      const isHyperdrive = connectionString.includes('hyperdrive') || Boolean(cfStore?.env?.HYPERDRIVE);
      const poolConfig: any = {
        connectionString,
        max: 1,
        connectionTimeoutMillis: 10000,
      };
      if (!isHyperdrive) {
        poolConfig.ssl = { rejectUnauthorized: false };
      }

      let pool: PgPool;
      if (cfStore) {
        if (!cfStore._pgPool) {
          cfStore._pgPool = new PgPool(poolConfig);
          cfStore._pgPool.on('error', (err: any) => {
            console.warn('[PG Pool Connection Reset]', err?.message);
            delete cfStore._pgPool;
            delete cfStore._prismaClient;
          });
        }
        pool = cfStore._pgPool;
      } else {
        if (!global._pgPool) {
          global._pgPool = new PgPool(poolConfig);
          global._pgPool.on('error', (err: any) => {
            console.warn('[PG Pool Connection Reset]', err?.message);
            global._pgPool = undefined;
          });
        }
        pool = isCloudflare ? new PgPool(poolConfig) : global._pgPool;
      }
      adapter = new PrismaPg(pool);
    }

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
  const cfStore = getCloudflareStore();
  if (cfStore) {
    if (!cfStore._prismaClient) {
      cfStore._prismaClient = createPrismaClient(cfStore);
    }
    return cfStore._prismaClient;
  }

  const isCloudflare = typeof (globalThis as any).WebSocketPair !== 'undefined' || process.env.NEXT_RUNTIME === 'edge';
  if (isCloudflare) {
    // In Cloudflare Worker without request store, create a fresh client to prevent cross-request socket reuse
    return createPrismaClient();
  }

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

export function resetPrismaClient(): void {
  const cfStore = getCloudflareStore();
  if (cfStore) {
    try {
      delete cfStore._neonPool;
      delete cfStore._pgPool;
      delete cfStore._prismaClient;
    } catch {}
  }
  _clientInstance = null;
  global.prisma = undefined;
  global._neonPool = undefined;
  global._pgPool = undefined;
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
