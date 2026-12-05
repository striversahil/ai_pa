// ── Device sync: calls + dispositions + breaks + live state in one request ──
// The phone queues everything offline and resends until each item comes back
// in `accepted*` (its "processed" tick). Every write is idempotent, so a
// resend after a dropped response never double-counts.
import { parseBatch } from '../device-calls/parse';
import { insertCalls } from '../device-calls/store';
import { istDay } from '../device-calls/types';
import { getConfig, pendingRowForNumber, settleQueueRow } from './queue';
import { LIVE_STATES } from './types';
import { capCallback, toKey } from './pure';

type Db = D1Database;
const MAX_OFFLINE_DAYS = 90;

export interface SyncResult {
  acceptedCalls: string[];
  rejectedCalls: Array<{ id: string; error: string }>;
  acceptedBreaks: string[];
  rejectedBreaks: Array<{ id: string; error: string }>;
  configVersion: string;
}

function isoOrNull(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Calls made outside the dialer are kept only when the number is a customer's. */
async function isCustomerNumber(db: Db, number: string): Promise<boolean> {
  const last10 = number.replace(/\D/g, '').slice(-10);
  if (last10.length < 10) return false;
  const row: any = await db.prepare(
    `SELECT id FROM core_customer WHERE phonesJson LIKE ? AND (status IS NULL OR status <> 'DELETED') LIMIT 1`,
  ).bind(`%${last10}%`).first().catch(() => null);
  return !!row;
}

async function syncCalls(db: Db, list: any[], device: { deviceId: string; telecallerId: string }, out: SyncResult): Promise<number> {
  const cfg = await getConfig(db);
  let stored = 0;
  for (const raw of list.slice(0, 200)) {
    const id = String(raw?.id ?? '');
    // One bad row never fails the batch: it is left unacknowledged (the phone resends
    // it later) while the rest — and the live state — still land.
    try {
      if (await syncOneCall(db, raw, id, cfg, device, out)) stored++;
    } catch (e) {
      console.error('dialer sync: call not stored', id, (e as Error)?.message ?? e);
    }
  }
  return stored;
}

async function syncOneCall(
  db: Db, raw: any, id: string, cfg: Awaited<ReturnType<typeof getConfig>>,
  device: { deviceId: string; telecallerId: string }, out: SyncResult,
): Promise<boolean> {
  {
    const parsed = await parseBatch({ calls: [raw] }, device.deviceId, MAX_OFFLINE_DAYS);
    const call = parsed.calls[0];
    if (!call) { out.rejectedCalls.push({ id, error: parsed.errors[0] ?? 'invalid call' }); return false; }
    // Phone-dialer calls (call log, app ≥ 1.2.0) follow the Controller switch;
    // older apps' external calls keep the customer-number-only rule.
    const fromPhone = raw?.origin === 'phone';
    const keep = fromPhone ? cfg.trackPhoneCalls : raw?.external !== true || (await isCustomerNumber(db, call.numberE164));
    if (!keep) {
      out.acceptedCalls.push(id); // acknowledged, never stored
      return false;
    }
    await insertCalls(db, [call], device.telecallerId);
    if (fromPhone) await db.prepare(`UPDATE DeviceCall SET origin='phone' WHERE idempotencyKey=?`).bind(call.idempotencyKey).run();
    const disposition = toKey(raw?.disposition);
    const queueId = String(raw?.queueId ?? '').slice(0, 64) || null;
    const callbackAt = capCallback(isoOrNull(raw?.callbackAt), call.attemptAt, cfg.followUpMaxDays);
    if (disposition) {
      await db.prepare(
        `UPDATE DeviceCall SET disposition=?, remarks=?, callbackAt=?, queueId=COALESCE(?, queueId),
                customerId=COALESCE(NULLIF(?, ''), customerId), manual=?, autoSaved=?, updatedAt=?
          WHERE idempotencyKey=?`,
      ).bind(
        disposition, String(raw?.remarks ?? '').slice(0, 500), callbackAt, queueId,
        String(raw?.customerId ?? '').slice(0, 64), raw?.manual ? 1 : 0, raw?.autoSaved ? 1 : 0,
        new Date().toISOString(), call.idempotencyKey,
      ).run();
      // Settle the queue row once per call (settleQueueRow is idempotent by call key).
      // NOT_DISPOSED (timer ran out with talk time) is not a retry: the row closes
      // and the report flags the call for review; a retry disposition on a call
      // with real talk time closes too (cfg.connectedMinSec).
      // `holdQueue` (app 1.2.7+): the agent moved on to ANOTHER number of the same
      // lead, so this attempt is logged but the lead stays open for that number.
      // No queue id (manual dial, older app): settle the agent's waiting row for
      // this number instead of leaving it to be dialed again.
      const rowId = queueId ?? (fromPhone ? null : await pendingRowForNumber(db, device.telecallerId, call.numberE164));
      if (rowId && raw?.holdQueue !== true) {
        await settleQueueRow(db, cfg, device.telecallerId, rowId, disposition, callbackAt,
          { attemptAt: call.attemptAt, durationSec: call.durationSec, idempotencyKey: call.idempotencyKey });
      }
    }
    out.acceptedCalls.push(id);
    return true;
  }
}

async function syncBreaks(db: Db, list: any[], device: { deviceId: string; telecallerId: string }, out: SyncResult): Promise<void> {
  const now = new Date().toISOString();
  for (const raw of list.slice(0, 100)) {
    const id = String(raw?.id ?? '').slice(0, 64);
    const startAt = isoOrNull(raw?.startAt);
    const reason = toKey(raw?.reason);
    if (!id || !startAt || !reason) { out.rejectedBreaks.push({ id, error: 'id, reason and startAt required' }); continue; }
    const endAt = isoOrNull(raw?.endAt);
    const durationSec = endAt ? Math.max(0, Math.round((Date.parse(endAt) - Date.parse(startAt)) / 1000)) : 0;
    await db.prepare(
      `INSERT INTO DialerBreak(id, idempotencyKey, deviceId, telecallerId, reason, note, startAt, endAt, durationSec, day, receivedAt, updatedAt)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(idempotencyKey) DO UPDATE SET endAt=COALESCE(excluded.endAt, DialerBreak.endAt),
         durationSec=MAX(DialerBreak.durationSec, excluded.durationSec), note=excluded.note, updatedAt=excluded.updatedAt`,
    ).bind(crypto.randomUUID(), `${device.deviceId}|${id}`, device.deviceId, device.telecallerId, reason,
      String(raw?.note ?? '').slice(0, 200), startAt, endAt, durationSec, istDay(startAt), now, now).run();
    out.acceptedBreaks.push(id);
  }
}

export async function applySync(db: Db, body: any, device: { id: string; deviceId: string; telecallerId: string }): Promise<SyncResult & { storedCalls: number }> {
  const out: SyncResult = { acceptedCalls: [], rejectedCalls: [], acceptedBreaks: [], rejectedBreaks: [], configVersion: '' };
  // Live state FIRST: the board and the agent's live account must follow the
  // phone even while a backlog of calls is still being written.
  await writeLiveState(db, body, device.id);
  const storedCalls = Array.isArray(body?.calls) ? await syncCalls(db, body.calls, device, out) : 0;
  if (Array.isArray(body?.breaks)) await syncBreaks(db, body.breaks, device, out);
  out.configVersion = (await getConfig(db)).updatedAt;
  return { ...out, storedCalls };
}

async function writeLiveState(db: Db, body: any, registrationId: string): Promise<void> {
  const state = String(body?.state?.state ?? '');
  const live = LIVE_STATES.has(state) ? state : '';
  const now = new Date().toISOString();
  // Who the phone is dialing (app 1.2.7+): the agent's Founder OS opens that
  // account live. Only a reported state replaces it, so older apps leave ''.
  await db.prepare(
    `UPDATE DeviceRegistration SET lastSeenAt=?, liveState=CASE WHEN ? != '' THEN ? ELSE liveState END,
            liveDetail=?, liveAt=?, pendingSync=?, appVersion=COALESCE(NULLIF(?, ''), appVersion),
            liveCustomerId=CASE WHEN ? != '' THEN ? ELSE liveCustomerId END,
            liveMobile=CASE WHEN ? != '' THEN ? ELSE liveMobile END,
            liveCallKey=CASE WHEN ? != '' THEN ? ELSE liveCallKey END
      WHERE id=?`,
  ).bind(
    now, live, live,
    String(body?.state?.detail ?? '').slice(0, 160), now,
    Math.max(0, Math.min(100000, Number(body?.state?.pendingSync ?? 0) || 0)),
    String(body?.appVersion ?? '').slice(0, 40),
    live, String(body?.state?.customerId ?? '').slice(0, 64),
    live, String(body?.state?.mobile ?? '').slice(0, 20),
    live, String(body?.state?.callKey ?? '').slice(0, 64),
    registrationId,
  ).run();
}
