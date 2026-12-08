import type { Env } from "../env";
import { nowIso } from "./time";

export interface AttendanceEvent {
  eventId: string;
  type: string;
  source: "attendance-system";
  version: 1;
  occurredAt: string;
  employee: {
    id: string;
    name: string;
    employeeCode: string | null;
    department: string | null;
  };
  attendance?: Record<string, unknown>;
  location?: Record<string, unknown>;
  device?: Record<string, unknown>;
  actor: "employee" | "hr" | "system";
  changes?: Record<string, unknown>;
  request?: Record<string, unknown>;
}

export function outboxStatement(db: D1Database, event: AttendanceEvent) {
  return db.prepare(
    "INSERT INTO QueueOutbox (id, topic, payloadJson, createdAt, sentAt, attempts, lastError) VALUES (?, ?, ?, ?, NULL, 0, NULL)",
  ).bind(event.eventId, event.type, JSON.stringify(event), event.occurredAt);
}

export async function sendOutbox(env: Env, eventId: string): Promise<void> {
  const row = await env.DB.prepare(
    "SELECT id, topic, payloadJson, attempts FROM QueueOutbox WHERE id = ? AND sentAt IS NULL",
  )
    .bind(eventId)
    .first<{ id: string; topic: string; payloadJson: string; attempts: number }>();
  if (!row) return;
  try {
    await env.ATTENDANCE_QUEUE.send(JSON.parse(row.payloadJson) as Record<string, unknown>);
    await env.DB.prepare("UPDATE QueueOutbox SET sentAt = ?, attempts = attempts + 1, lastError = NULL WHERE id = ?")
      .bind(nowIso(), eventId)
      .run();
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "queue send failed";
    await env.DB.prepare("UPDATE QueueOutbox SET attempts = attempts + 1, lastError = ? WHERE id = ?")
      .bind(message, eventId)
      .run();
  }
}

export async function flushOutbox(env: Env, limit = 50): Promise<number> {
  const rows = await env.DB.prepare(
    "SELECT id FROM QueueOutbox WHERE sentAt IS NULL ORDER BY createdAt LIMIT ?",
  )
    .bind(limit)
    .all<{ id: string }>();
  let sent = 0;
  for (const row of rows.results ?? []) {
    await sendOutbox(env, row.id);
    sent += 1;
  }
  return sent;
}

export async function handleQueue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    try {
      const body = (message.body ?? {}) as Record<string, unknown>;
      const type = typeof body.type === "string" ? body.type : "unknown";
      const ignored = !type.startsWith("attendance.");
      const employee = (body.employee ?? {}) as Record<string, unknown>;
      const eventId = typeof body.eventId === "string" ? body.eventId : message.id;
      await env.DB.prepare(
        `INSERT OR IGNORE INTO AttendanceQueueEvent
          (id, messageId, type, employeeId, employeeName, payloadJson, receivedAt, ignored)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          eventId,
          message.id,
          type,
          typeof employee.id === "string" ? employee.id : null,
          typeof employee.name === "string" ? employee.name : null,
          JSON.stringify(body),
          nowIso(),
          ignored ? 1 : 0,
        )
        .run();
      message.ack();
    } catch (error) {
      console.error("Queue message failed", error);
      message.retry();
    }
  }
}

export async function handleScheduled(env: Env): Promise<void> {
  await flushOutbox(env);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM HrSession WHERE expiresAt < ?").bind(now),
    env.DB.prepare("DELETE FROM PairingCode WHERE expiresAt < ? AND usedAt IS NULL").bind(now),
    env.DB.prepare("DELETE FROM RateLimit WHERE windowStart < ?").bind(Math.floor(Date.now() / 1000) - 86400),
  ]);
}
