import { Hono } from "hono";
import type { AppEnv } from "../env";
import { randomBase64Url, sha256Hex } from "../lib/crypto";
import { cleanText, clientIp, jsonError, readJson, userAgent } from "../lib/http";
import { rateLimit } from "../lib/rate-limit";
import { nowIso } from "../lib/time";
import { sendOutbox, type AttendanceEvent } from "../lib/queue";

const app = new Hono<AppEnv>();
const MAX_ACTIVE_DEVICES = 2;

interface PairBody {
  code?: string;
  label?: string;
}

app.post("/pair", async (c) => {
  const ip = clientIp(c);
  const limited = await rateLimit(c.env, `pair:${ip}`, 15, 600);
  if (!limited.ok) return jsonError(c, 429, "rate_limited", "Too many pairing attempts. Try again shortly.", { retryAfterSeconds: limited.retryAfterSeconds });
  const body = await readJson<PairBody>(c);
  const rawCode = cleanText(body?.code, 10).replace(/\s+/g, "");
  if (!/^\d{6}$/.test(rawCode)) return jsonError(c, 400, "bad_code", "Enter the 6-digit pairing code from HR.");
  const codeHash = await sha256Hex(rawCode);
  const row = await c.env.DB.prepare(
    `SELECT p.id AS pairingId, p.employeeId, p.expiresAt,
            e.name, e.employeeCode, e.designation, e.department, e.shiftStart, e.shiftEnd, e.active
       FROM PairingCode p JOIN Employee e ON e.id = p.employeeId
      WHERE p.codeHash = ? AND p.usedAt IS NULL AND p.expiresAt > ? AND e.active = 1
      ORDER BY p.createdAt DESC LIMIT 1`,
  ).bind(codeHash, nowIso()).first<{
    pairingId: string;
    employeeId: string;
    expiresAt: string;
    name: string;
    employeeCode: string | null;
    designation: string | null;
    department: string | null;
    shiftStart: string;
    shiftEnd: string;
    active: number;
  }>();
  if (!row) return jsonError(c, 401, "bad_code", "That code is invalid or has expired. Ask HR for a new one.");
  const active = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM Device WHERE employeeId = ? AND revokedAt IS NULL",
  ).bind(row.employeeId).first<{ count: number }>();
  if ((active?.count ?? 0) >= MAX_ACTIVE_DEVICES) {
    return jsonError(c, 409, "device_limit", "This employee already has two paired devices. Ask HR to remove one first.");
  }
  const token = randomBase64Url(32);
  const tokenHash = await sha256Hex(token);
  const deviceId = crypto.randomUUID();
  const now = nowIso();
  const label = cleanText(body?.label, 60) || "Mobile browser";
  const ua = userAgent(c);
  const update = c.env.DB.prepare("UPDATE PairingCode SET usedAt = ? WHERE id = ? AND usedAt IS NULL")
    .bind(now, row.pairingId);
  const insert = c.env.DB.prepare(
    `INSERT INTO Device (id, employeeId, tokenHash, label, userAgent, ip, createdAt, lastSeenAt, revokedAt)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, NULL
      WHERE EXISTS (SELECT 1 FROM PairingCode WHERE id = ? AND usedAt = ?)`,
  ).bind(deviceId, row.employeeId, tokenHash, label, ua, ip, now, now, row.pairingId, now);
  const results = await c.env.DB.batch([update, insert]);
  if ((results[0]?.meta?.changes ?? 0) === 0) {
    return jsonError(c, 409, "code_used", "That code has already been used. Ask HR for a new one.");
  }
  const eventId = crypto.randomUUID();
  const event: AttendanceEvent = {
    eventId,
    type: "attendance.device.paired",
    source: "attendance-system",
    version: 1,
    occurredAt: now,
    employee: { id: row.employeeId, name: row.name, employeeCode: row.employeeCode, department: row.department },
    device: { id: deviceId, label },
    actor: "system",
    request: { ip, userAgent: ua },
  };
  await c.env.DB.prepare(
    "INSERT INTO QueueOutbox (id, topic, payloadJson, createdAt, sentAt, attempts, lastError) VALUES (?, ?, ?, ?, NULL, 0, NULL)",
  ).bind(eventId, event.type, JSON.stringify(event), now).run();
  c.executionCtx.waitUntil(sendOutbox(c.env, eventId));
  return c.json({
    token,
    device: { id: deviceId, label, pairedAt: now },
    employee: {
      id: row.employeeId,
      name: row.name,
      employeeCode: row.employeeCode,
      designation: row.designation,
      department: row.department,
      shiftStart: row.shiftStart,
      shiftEnd: row.shiftEnd,
    },
  });
});

export default app;
