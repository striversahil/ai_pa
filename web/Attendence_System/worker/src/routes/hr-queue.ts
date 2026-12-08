import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireHr } from "../lib/auth";

const app = new Hono<AppEnv>();

app.get("/hr/queue-events", requireHr, async (c) => {
  const raw = Number(c.req.query("limit") || 50);
  const limit = Number.isFinite(raw) ? Math.min(100, Math.max(1, Math.round(raw))) : 50;
  const result = await c.env.DB.prepare(
    "SELECT id, type, employeeId, employeeName, payloadJson, receivedAt, ignored FROM AttendanceQueueEvent ORDER BY receivedAt DESC LIMIT ?",
  ).bind(limit).all<Record<string, unknown>>();
  const pending = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM QueueOutbox WHERE sentAt IS NULL").first<{ count: number }>();
  const events = (result.results ?? []).map((row) => {
    let payload: unknown = null;
    try { payload = JSON.parse(String(row.payloadJson)); } catch { payload = null; }
    return { ...row, payload };
  });
  return c.json({ events, pending: pending?.count ?? 0 });
});

export default app;
