/**
 * Utility for resolving environment variables and Cloudflare Worker secrets uniformly
 * across Node.js and Cloudflare Workers (workerd) runtimes.
 */

export function sanitizeEnvValue(val: string | undefined | null): string {
  if (!val) return '';
  let str = String(val).trim();
  if (
    (str.startsWith('"') && str.endsWith('"')) ||
    (str.startsWith("'") && str.endsWith("'"))
  ) {
    str = str.slice(1, -1).trim();
  }
  return str;
}

export function getEnv(key: string, defaultValue = ''): string {
  if (process.env[key] !== undefined && process.env[key] !== '') {
    return sanitizeEnvValue(process.env[key]);
  }

  try {
    const g = globalThis as any;
    const cfSymbol = Symbol.for('__cloudflare-context__');
    const cfContext = g[cfSymbol] || g.__cf_context__;
    if (cfContext?.env?.[key] !== undefined && cfContext.env[key] !== '') {
      return sanitizeEnvValue(cfContext.env[key]);
    } else if (g.env?.[key] !== undefined && g.env[key] !== '') {
      return sanitizeEnvValue(g.env[key]);
    }
  } catch {
    // context lookup fallback
  }

  return defaultValue;
}

export default getEnv;
