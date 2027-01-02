// worker/auth-rate-limit.ts — scoped per-IP rate limit for auth endpoints.
//
// One tiny shared bucket for every /api/auth/* route used to lock an office
// NAT out of login: /api/auth/me runs on every page load, login runs twice
// (start + callback), and Admin loads users/scopes/roles in parallel. Each
// route family now gets its own window so normal login bursts are not blocked
// while credential-exchange endpoints remain bounded. In-memory per isolate
// (best-effort abuse brake; Cloudflare rate limiting is the durable layer).

const MINUTE_MS = 60_000;

export interface AuthRateLimitRule {
  key: string;
  max: number;
  windowMs: number;
}

export function authLimitFor(path: string): AuthRateLimitRule {
  if (path === '/api/auth/google') return { key: 'login-start', max: 120, windowMs: MINUTE_MS };
  if (path === '/api/auth/google/callback') return { key: 'login-callback', max: 120, windowMs: MINUTE_MS };
  if (path === '/api/auth/me') return { key: 'me', max: 1200, windowMs: MINUTE_MS };
  if (path === '/api/auth/logout') return { key: 'logout', max: 120, windowMs: MINUTE_MS };
  if (path === '/api/auth/view-as' || path.startsWith('/api/auth/view-as/')) {
    return { key: 'view-as', max: 120, windowMs: MINUTE_MS };
  }
  return { key: 'other', max: 300, windowMs: MINUTE_MS };
}

export function authRateLimit(): (c: any, next: () => Promise<void>) => Promise<unknown> {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return async (c, next) => {
    const path = new URL(c.req.url).pathname;
    const rule = authLimitFor(path);
    const ip = String(
      c.req.header('cf-connecting-ip')
      || c.req.header('x-fos-client-ip')
      || c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
      || 'unknown',
    );
    const now = Date.now();
    if (hits.size > 2000) {
      for (const [key, value] of hits) if (now > value.resetAt) hits.delete(key);
      // Keep the map bounded on a long-lived isolate even under scattered IPs.
      while (hits.size > 10000) {
        const oldest = hits.keys().next().value;
        if (oldest === undefined) break;
        hits.delete(oldest);
      }
    }
    const mapKey = `${rule.key}:${ip}`;
    const entry = hits.get(mapKey);
    if (!entry || now > entry.resetAt) {
      hits.set(mapKey, { count: 1, resetAt: now + rule.windowMs });
    } else {
      entry.count += 1;
      if (entry.count > rule.max) {
        const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        c.header('Retry-After', String(retryAfter));
        return c.json({
          error: `Too many requests — retry in ${retryAfter}s`,
          code: 'RATE_LIMITED',
          retryAfter,
        }, 429);
      }
    }
    await next();
  };
}
