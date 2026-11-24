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

export function isHyperdriveConnection(connectionString: string, cfStore?: any): boolean {
  if (cfStore?.env?.HYPERDRIVE) return true;
  try {
    const g = globalThis as any;
    const cfContext = g[Symbol.for('__cloudflare-context__')] || g.__cf_context__;
    if (cfContext?.env?.HYPERDRIVE) return true;
    if (g?.env?.HYPERDRIVE) return true;
  } catch {
    // Ignore context lookup errors
  }
  if (connectionString.includes('hyperdrive')) return true;
  return false;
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
      const pool = new NeonPool({ connectionString });
      adapter = new PrismaNeon(pool);
    } else {
      // Supabase or standard PostgreSQL via @prisma/adapter-pg
      const isHyperdrive = isHyperdriveConnection(connectionString, cfStore);
      const poolConfig: any = {
        connectionString,
        max: 10,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 10000,
      };
      // CRITICAL HYPERDRIVE REQUIREMENT:
      // When connecting via Cloudflare Hyperdrive, TLS/SSL is terminated and managed by Hyperdrive.
      // Application code in Workers connects to Hyperdrive over Cloudflare internal network WITHOUT SSL.
      // Enabling SSL causes the driver to initiate a TLS handshake against Hyperdrive's plain proxy,
      // hanging indefinitely and triggering Cloudflare Error 1101 / 1102.
      if (!isHyperdrive) {
        poolConfig.ssl = { rejectUnauthorized: false };
      }

      const pool = new PgPool(poolConfig);
      pool.on('error', (err: any) => {
        console.warn('[PostNexa DB Pool Warning]', err?.message);
      });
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

// Request-scoped client cache for Cloudflare Workers (keyed by ExecutionContext).
// Guarantees zero cross-request socket leakage, preventing stalled TCP connections.
const requestClientMap = new WeakMap<object, PrismaClient>();
let _clientInstance: PrismaClient | null = null;

export function getClient(): PrismaClient {
  const isCloudflare = typeof (globalThis as any).WebSocketPair !== 'undefined' || process.env.NEXT_RUNTIME === 'edge';

  if (isCloudflare) {
    const cfStore = getCloudflareStore();
    const reqCtx = cfStore?.ctx;
    if (reqCtx && typeof reqCtx === 'object') {
      let client = requestClientMap.get(reqCtx);
      if (!client) {
        client = createPrismaClient(cfStore);
        requestClientMap.set(reqCtx, client);
      }
      return client;
    }
    // Outside request context (cron trigger or background worker), return isolated client
    return createPrismaClient(cfStore);
  }

  // Node.js development / server runtime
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
