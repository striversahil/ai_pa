import type { Env } from "../env";

export interface RateResult {
  ok: boolean;
  retryAfterSeconds: number;
}

export async function rateLimit(env: Env, key: string, limit: number, windowSeconds: number): Promise<RateResult> {
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare("SELECT windowStart, count FROM RateLimit WHERE key = ?")
    .bind(key)
    .first<{ windowStart: number; count: number }>();
  if (!row || now - row.windowStart >= windowSeconds) {
    await env.DB.prepare(
      "INSERT INTO RateLimit (key, windowStart, count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET windowStart = excluded.windowStart, count = 1",
    )
      .bind(key, now)
      .run();
    return { ok: true, retryAfterSeconds: 0 };
  }
  if (row.count >= limit) {
    return { ok: false, retryAfterSeconds: Math.max(1, windowSeconds - (now - row.windowStart)) };
  }
  await env.DB.prepare("UPDATE RateLimit SET count = count + 1 WHERE key = ?").bind(key).run();
  return { ok: true, retryAfterSeconds: 0 };
}

export async function pruneRateLimits(env: Env, olderThanSeconds = 86400): Promise<void> {
  const cutoff = Math.floor(Date.now() / 1000) - olderThanSeconds;
  await env.DB.prepare("DELETE FROM RateLimit WHERE windowStart < ?").bind(cutoff).run();
}
