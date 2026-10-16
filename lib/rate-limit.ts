const cache = new Map<string, { count: number; expiresAt: number }>();

export function getRateLimit(key: string, limit: number, windowMs: number): { success: boolean; limit: number; remaining: number } {
  const now = Date.now();
  const record = cache.get(key);

  if (!record || now > record.expiresAt) {
    cache.set(key, { count: 1, expiresAt: now + windowMs });
    return { success: true, limit, remaining: limit - 1 };
  }

  if (record.count >= limit) {
    return { success: false, limit, remaining: 0 };
  }

  record.count += 1;
  cache.set(key, record);
  
  // Lazy cleanup if cache grows large to prevent memory growth without running background timers
  if (cache.size > 500) {
    for (const [k, v] of cache.entries()) {
      if (now > v.expiresAt) {
        cache.delete(k);
      }
    }
  }

  return { success: true, limit, remaining: limit - record.count };
}

