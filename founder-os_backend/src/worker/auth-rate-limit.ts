// worker/auth-rate-limit.ts — scoped auth rate limit (IP for credential routes,
// session for /api/auth/me so shared office IPs never lock each other out).
//
// One tiny shared bucket for every /api/auth/* route used to lock an office
// NAT out of login: /api/auth/me runs on every page load, login runs twice
// (start + callback), and Admin loads users/scopes/roles in parallel. Each
// route family now gets its own window so normal login bursts are not blocked
// while credential-exchange endpoints remain bounded. In-memory per isolate
// (best-effort abuse brake; Cloudflare rate limiting is the durable layer).

import { readSessionCookie } from '../modules/auth/session';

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
    // The Pages proxy forwards the visitor IP in x-fos-client-ip because
    // Cloudflare may rewrite cf-connecting-ip on the Pages -> Worker subrequest.
    const proxiedIp = c.req.header('x-fos-client-ip')?.trim();
    const ip = String(
      (proxiedIp || c.req.header('cf-connecting-ip')
        || c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
        || 'unknown').slice(0, 80),
    );
    // /api/auth/me is a read-only session validation, not credential guessing:
    // one bucket per session keeps multiple tabs and office NAT users isolated.
    // Login start/callback/logout/admin routes stay per-IP.
    const sessionId = rule.key === 'me' ? readSessionCookie(c.req.header('cookie') ?? null) : null;
    const subject = sessionId ? `session:${sessionId}` : `ip:${ip}`;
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
    const mapKey = `${rule.key}:${subject}`;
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
