import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireDevice } from "../lib/auth";
import { getMePayload } from "../lib/attendance-service";
import { sendOutbox, type AttendanceEvent } from "../lib/queue";
import { nowIso } from "../lib/time";

const app = new Hono<AppEnv>();

app.get("/me", async (c) => {
  const auth = await requireDevice(c);
  if (auth instanceof Response) return auth;
  const payload = await getMePayload(c.env, auth.employee, auth.device);
  return c.json(payload);
});

app.post("/device/unpair", async (c) => {
  const auth = await requireDevice(c);
  if (auth instanceof Response) return auth;
  const now = nowIso();
  await c.env.DB.prepare("UPDATE Device SET revokedAt = ? WHERE id = ? AND revokedAt IS NULL")
    .bind(now, auth.device.id)
    .run();
  const eventId = crypto.randomUUID();
  const event: AttendanceEvent = {
    eventId,
    type: "attendance.device.unpaired",
    source: "attendance-system",
    version: 1,
    occurredAt: now,
    employee: {
      id: auth.employee.id,
      name: auth.employee.name,
      employeeCode: auth.employee.employeeCode,
      department: auth.employee.department,
    },
    device: { id: auth.device.id, label: auth.device.label },
    actor: "employee",
  };
  await c.env.DB.prepare(
    "INSERT INTO QueueOutbox (id, topic, payloadJson, createdAt, sentAt, attempts, lastError) VALUES (?, ?, ?, ?, NULL, 0, NULL)",
  ).bind(eventId, event.type, JSON.stringify(event), now).run();
  c.executionCtx.waitUntil(sendOutbox(c.env, eventId));
  return c.json({ ok: true });
});

export default app;
