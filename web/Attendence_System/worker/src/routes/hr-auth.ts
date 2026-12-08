import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireHr } from "../lib/auth";
import { randomBase64Url, sha256Hex, verifyPasscode } from "../lib/crypto";
import { bearer, cleanText, clientIp, jsonError, readJson, userAgent } from "../lib/http";
import { rateLimit } from "../lib/rate-limit";
import { nowIso } from "../lib/time";

const app = new Hono<AppEnv>();

app.post("/hr/login", async (c) => {
  const ip = clientIp(c);
  const limited = await rateLimit(c.env, `hr-login:${ip}`, 8, 600);
  if (!limited.ok) return jsonError(c, 429, "rate_limited", "Too many sign-in attempts. Try again shortly.", { retryAfterSeconds: limited.retryAfterSeconds });
  const body = await readJson<{ passcode?: string }>(c);
  const passcode = cleanText(body?.passcode, 120);
  if (!passcode) return jsonError(c, 400, "bad_request", "Enter the HR passcode.");
  if (!c.env.HR_PASSCODE) return jsonError(c, 503, "not_configured", "HR sign-in is not configured yet.");
  if (!(await verifyPasscode(passcode, c.env.HR_PASSCODE))) {
    return jsonError(c, 401, "bad_passcode", "That passcode is not correct.");
  }
  const token = randomBase64Url(32);
  const tokenHash = await sha256Hex(token);
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  await c.env.DB.prepare(
    "INSERT INTO HrSession (id, tokenHash, createdAt, expiresAt, lastSeenAt, ip, userAgent) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(crypto.randomUUID(), tokenHash, createdAt, expiresAt, createdAt, ip, userAgent(c))
    .run();
  return c.json({ token, expiresAt });
});

app.get("/hr/me", requireHr, async (c) => {
  return c.json({ ok: true, session: c.get("hr") });
});

app.post("/hr/logout", requireHr, async (c) => {
  const token = bearer(c);
  if (token) {
    const hash = await sha256Hex(token);
    await c.env.DB.prepare("DELETE FROM HrSession WHERE tokenHash = ?").bind(hash).run();
  }
  return c.json({ ok: true });
});

export default app;
