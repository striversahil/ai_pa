import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireHr } from "../lib/auth";
import { randomSixDigitCode, sha256Hex } from "../lib/crypto";
import { jsonError } from "../lib/http";
import { nowIso } from "../lib/time";
import { outboxStatement, sendOutbox, type AttendanceEvent } from "../lib/queue";

const app = new Hono<AppEnv>();

app.get("/hr/devices", requireHr, async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT d.id, d.employeeId, d.label, d.createdAt, d.lastSeenAt, d.revokedAt,
            e.name AS employeeName, e.employeeCode, e.department
       FROM Device d JOIN Employee e ON e.id = d.employeeId
      ORDER BY CASE WHEN d.revokedAt IS NULL THEN 0 ELSE 1 END, d.createdAt DESC`,
  ).all<Record<string, unknown>>();
  return c.json({ devices: rows.results ?? [] });
});

app.post("/hr/employees/:id/pairing-code", requireHr, async (c) => {
  const employeeId = c.req.param("id");
  const employee = await c.env.DB.prepare(
    "SELECT id, name, employeeCode, department FROM Employee WHERE id = ? AND active = 1",
  ).bind(employeeId).first<{ id: string; name: string; employeeCode: string | null; department: string | null }>();
  if (!employee) return jsonError(c, 404, "not_found", "This employee is not active.");
  const now = nowIso();
  await c.env.DB.prepare("UPDATE PairingCode SET usedAt = ? WHERE employeeId = ? AND usedAt IS NULL")
    .bind(now, employeeId)
    .run();
  const code = randomSixDigitCode();
  const codeHash = await sha256Hex(code);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await c.env.DB.prepare(
    "INSERT INTO PairingCode (id, employeeId, codeHash, expiresAt, usedAt, createdBy, createdAt) VALUES (?, ?, ?, ?, NULL, 'HR', ?)",
  ).bind(crypto.randomUUID(), employeeId, codeHash, expiresAt, now).run();
  return c.json({ code, expiresAt, employee });
});

app.post("/hr/devices/:id/revoke", requireHr, async (c) => {
  const id = c.req.param("id");
  const row = await c.env.DB.prepare(
    `SELECT d.*, e.name AS employeeName, e.employeeCode, e.department
       FROM Device d JOIN Employee e ON e.id = d.employeeId WHERE d.id = ?`,
  ).bind(id).first<Record<string, unknown>>();
  if (!row) return jsonError(c, 404, "not_found", "Device not found.");
  if (!row.revokedAt) {
    const now = nowIso();
    await c.env.DB.prepare("UPDATE Device SET revokedAt = ? WHERE id = ?").bind(now, id).run();
    const eventId = crypto.randomUUID();
    const event: AttendanceEvent = {
      eventId,
      type: "attendance.device.revoked",
      source: "attendance-system",
      version: 1,
      occurredAt: now,
      employee: {
        id: String(row.employeeId),
        name: String(row.employeeName),
        employeeCode: row.employeeCode ? String(row.employeeCode) : null,
        department: row.department ? String(row.department) : null,
      },
      device: { id, label: row.label ?? null },
      actor: "hr",
    };
    await c.env.DB.prepare(
      "INSERT INTO QueueOutbox (id, topic, payloadJson, createdAt, sentAt, attempts, lastError) VALUES (?, ?, ?, ?, NULL, 0, NULL)",
    ).bind(eventId, event.type, JSON.stringify(event), now).run();
    c.executionCtx.waitUntil(sendOutbox(c.env, eventId));
  }
  return c.json({ ok: true });
});

export default app;
