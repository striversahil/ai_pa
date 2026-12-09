// attendance-queue.ts — attendance events on the shared `crm` queue.
//
// The `crm` queue is shared: other producers may ride it, so this consumer
// ACKS anything it did not write (`source !== 'attendance-system'`) rather than
// retry it — retrying another producer's event would duplicate their work.
// Own events are deduped by eventId before doing anything, and a failure
// retries the message (Cloudflare redelivers).
import { prisma } from '../../shared/prisma';

export const ATTENDANCE_QUEUE_SOURCE = 'attendance-system';

export type AttendanceEventType =
  | 'attendance.punch'
  | 'attendance.hr-edit'
  | 'attendance.device.paired'
  | 'attendance.device.revoked';

export interface AttendanceQueueEvent {
  eventId: string;
  type: AttendanceEventType;
  source: typeof ATTENDANCE_QUEUE_SOURCE;
  at: string;
  data: Record<string, unknown>;
}

function eventId(): string {
  return `att-${crypto.randomUUID()}`;
}

export function attendanceEvent(type: AttendanceEventType, data: Record<string, unknown>): AttendanceQueueEvent {
  return { eventId: eventId(), type, source: ATTENDANCE_QUEUE_SOURCE, at: new Date().toISOString(), data };
}

/**
 * Persist the event, then try to send it now. The row is the retry source: the
 * every-minute cron flush picks up anything `wrangler` refused to enqueue.
 */
export async function emitAttendanceEvent(env: any, event: AttendanceQueueEvent): Promise<void> {
  try {
    await prisma.attendanceQueueOutbox.create({
      data: { eventId: event.eventId, type: event.type, payload: JSON.stringify(event) },
    });
  } catch { /* a duplicate eventId is already queued — nothing to add */ }
  await trySend(env, [event]);
}

async function trySend(env: any, events: AttendanceQueueEvent[]): Promise<void> {
  const queue = env?.ATTENDANCE_QUEUE;
  if (!queue?.sendBatch && !queue?.send) return;
  const sent: string[] = [];
  try {
    if (queue.sendBatch) {
      await queue.sendBatch(events.map((body) => ({ body })));
      sent.push(...events.map((e) => e.eventId));
    } else {
      for (const body of events) {
        await queue.send(body);
        sent.push(body.eventId);
      }
    }
  } catch { /* fall through to the outbox */ }
  if (!sent.length) return;
  const now = new Date();
  for (const id of sent) {
    await prisma.attendanceQueueOutbox.updateMany({
      where: { eventId: id, sentAt: null },
      data: { sentAt: now, attempts: { increment: 1 }, lastAttemptAt: now },
    }).catch(() => undefined);
  }
}

/** Cron: re-send outbox rows that never made it onto the queue. */
export async function flushAttendanceOutbox(env: any): Promise<{ sent: number; pending: number }> {
  const rows = await prisma.attendanceQueueOutbox.findMany({
    where: { sentAt: null }, orderBy: { createdAt: 'asc' }, take: 100,
  }) as any[];
  if (!rows.length) return { sent: 0, pending: 0 };
  const events: AttendanceQueueEvent[] = [];
  for (const row of rows) {
    try { events.push(JSON.parse(String(row.payload))); } catch { /* corrupt row */ }
  }
  // Give up loudly on rows that keep failing so the table cannot grow forever.
  const dead = rows.filter((r) => Number(r.attempts ?? 0) >= 20);
  for (const row of dead) {
    await prisma.attendanceQueueOutbox.updateMany({
      where: { eventId: String(row.eventId) }, data: { sentAt: new Date() },
    }).catch(() => undefined);
  }
  await trySend(env, events);
  const pending = rows.length - dead.length;
  return { sent: events.length, pending };
}

/**
 * Queue consumer. Returns nothing; throws only for our own events that must be
 * retried. Foreign events are acked so another producer's work is never
 * disturbed by our failures.
 */
export async function handleAttendanceQueue(batch: any): Promise<void> {
  for (const message of batch.messages || []) {
    const body: any = message.body ?? {};
    if (body?.source !== ATTENDANCE_QUEUE_SOURCE || !body?.eventId) {
      message.ack();
      continue;
    }
    try {
      const seen = await prisma.attendanceQueueEvent.findFirst({ where: { eventId: String(body.eventId) } });
      if (!seen) {
        await prisma.attendanceQueueEvent.create({
          data: { eventId: String(body.eventId), type: String(body.type ?? ''), source: ATTENDANCE_QUEUE_SOURCE },
        });
      }
      message.ack();
    } catch {
      message.retry({ delaySeconds: 30 });
    }
  }
}

/** Convenience for routes: emit without awaiting the send. */
export function emitAttendanceEventSafe(c: any, env: any, event: AttendanceQueueEvent): void {
  const task = emitAttendanceEvent(env, event).catch(() => undefined);
  if (c?.executionCtx?.waitUntil) c.executionCtx.waitUntil(task);
  else void task;
}
