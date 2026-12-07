// ── Dialer config + per-agent queue persistence (D1) ────────────────────────
import { CONFIG_KEY, type DialerBatchView, type DialerConfig, type QueueItemView } from './types';
import { inPaymentWindow, last10, leadContacts, normalizeConfig, parseStoredConfig, paymentAttemptCap, queueOutcome } from './pure';
import { ensurePaymentMode } from './payment-followup';
import { istDay } from '../device-calls/types';
import { displayNameForEmail } from '../../shared/employee-name';
import { loadEmployeeNameIndex } from '../../shared/employee-name-store';

type Db = D1Database;

export async function getConfig(db: Db): Promise<DialerConfig> {
  const row: any = await db.prepare('SELECT value FROM Setting WHERE key = ?').bind(CONFIG_KEY).first().catch(() => null);
  return parseStoredConfig(row?.value);
}

export async function saveConfig(db: Db, raw: unknown, actor: string): Promise<DialerConfig> {
  const cfg = normalizeConfig(raw, actor);
  await db.prepare(
    `INSERT INTO Setting(key, value, updatedAt) VALUES(?,?,?)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value, updatedAt=excluded.updatedAt`,
  ).bind(CONFIG_KEY, JSON.stringify(cfg), cfg.updatedAt).run();
  // Re-saving the settings is the advertised way to retry today's payment run
  // (the run marker stops a phone re-materialising the same day). Clearing it
  // is safe: materialise() reuses a waiting row for the same number instead of
  // inserting a duplicate.
  await db.prepare('DELETE FROM DialerPaymentRun WHERE day = ?').bind(istDay(new Date())).run().catch(() => undefined);
  return cfg;
}

export interface EnqueueRow {
  /** Caller-side row id — echoed back so the caller can mark outcomes. */
  ref: string;
  telecallerId: string;
  customerId: string;
  mobile: string;
  name: string;
  batchId: string;
}

/**
 * Add pushed leads to agents' queues. A number already waiting for that agent
 * is skipped (partial unique index), never duplicated.
 */
export async function enqueueLeads(db: Db, rows: EnqueueRow[]): Promise<{ queued: string[]; duplicates: string[] }> {
  const queued: string[] = [];
  const duplicates: string[] = [];
  const now = new Date();
  const base = now.getTime() * 1000;
  for (let i = 0; i < rows.length; i += 40) {
    const slice = rows.slice(i, i + 40);
    const results = await db.batch(slice.map((r, j) => db.prepare(
      `INSERT OR IGNORE INTO DialerQueue(id, telecallerId, customerId, mobile, name, batchId, source, status, attempts, dueAt, position, createdAt, updatedAt)
       VALUES(?,?,?,?,?,?,'push','pending',0,?,?,?,?)`,
    ).bind(crypto.randomUUID(), r.telecallerId, r.customerId, r.mobile, r.name, r.batchId,
      now.toISOString(), base + i + j, now.toISOString(), now.toISOString())));
    results.forEach((res: any, j) => ((res?.meta?.changes ?? 0) > 0 ? queued : duplicates).push(slice[j].ref));
  }
  return { queued, duplicates };
}

/** Due work for one agent: callbacks first, then due retries, then pushes in push order. */
export async function listDue(db: Db, telecallerId: string, limit = 50): Promise<{ items: QueueItemView[]; waiting: number }> {
  const cfg = await getConfig(db);
  const purpose = await ensurePaymentMode(db, cfg, telecallerId);
  const now = new Date().toISOString();
  const res: any = await db.prepare(
    `SELECT q.id, q.customerId, q.mobile, q.name, q.source, q.attempts, q.dueAt, q.lastDisposition,
            c.companyName, c.region, c.state, c.district, c.customerTypeBase,
            c.contactPerson, c.designation, c.phonesJson, c.secondaryContactsJson
       FROM DialerQueue q LEFT JOIN core_customer c ON c.id = q.customerId
      WHERE q.telecallerId = ? AND q.purpose = ? AND q.status = 'pending' AND q.dueAt <= ?
      ORDER BY CASE q.source WHEN 'callback' THEN 0 WHEN 'retry' THEN 1 ELSE 2 END, q.dueAt, q.position
      LIMIT ?`,
  ).bind(telecallerId, purpose, now, Math.max(1, Math.min(limit, 200))).all();
  const later: any = await db.prepare(
    `SELECT COUNT(*) AS n FROM DialerQueue WHERE telecallerId = ? AND purpose = ? AND status = 'pending' AND dueAt > ?`,
  ).bind(telecallerId, purpose, now).first();
  const items = ((res?.results ?? []) as any[]).map((r) => ({
    id: String(r.id),
    customerId: String(r.customerId ?? ''),
    mobile: String(r.mobile ?? ''),
    name: String(r.name ?? ''),
    company: String(r.companyName ?? ''),
    region: String(r.region ?? ''),
    state: String(r.state ?? ''),
    district: String(r.district ?? ''),
    clientType: String(r.customerTypeBase ?? ''),
    source: String(r.source ?? 'push'),
    attempts: Number(r.attempts ?? 0),
    dueAt: String(r.dueAt ?? ''),
    lastDisposition: String(r.lastDisposition ?? ''),
    contacts: leadContacts(String(r.mobile ?? ''), r.contactPerson, r.designation, r.phonesJson, r.secondaryContactsJson),
  }));
  return { items, waiting: Number(later?.n ?? 0) };
}

/**
 * Close or re-queue a queue row after its disposition. No-op for foreign rows.
 * Idempotent by CALL: `settledBy` holds the idempotency key of the call that
 * settled the row, so a resend of that call is ignored. (The old guard compared
 * the row's server-clock `updatedAt` with the phone-clock `attemptAt`: a phone a
 * few minutes behind never settled a fresh lead, which then came back again and
 * again even after a connected disposition.) A sync that died between saving
 * the disposition and settling still heals on the resend.
 */
export async function settleQueueRow(
  db: Db, cfg: DialerConfig, telecallerId: string, queueId: string, disposition: string, callbackAt: string | null,
  call: { attemptAt: string; durationSec: number; idempotencyKey: string },
): Promise<void> {
  const row: any = await db.prepare(
    `SELECT id, attempts, status, settledBy, purpose FROM DialerQueue WHERE id = ? AND telecallerId = ? LIMIT 1`,
  ).bind(queueId, telecallerId).first();
  if (!row || row.status !== 'pending') return;
  if (call.idempotencyKey && String(row.settledBy ?? '') === call.idempotencyKey) return;
  const attempts = Number(row.attempts ?? 0) + 1;
  const cap = row.purpose === 'payment' ? paymentAttemptCap(cfg) : cfg.retryMax;
  const next = queueOutcome(cfg, disposition, attempts, callbackAt, Date.now(), call.durationSec, cap);
  const now = new Date().toISOString();
  await db.prepare(
    `UPDATE DialerQueue SET status=?, source=COALESCE(NULLIF(?, ''), source), dueAt=COALESCE(?, dueAt),
            attempts=?, lastDisposition=?, settledBy=?, updatedAt=? WHERE id=?`,
  ).bind(next.status, next.source, next.dueAt, attempts, disposition, call.idempotencyKey, now, queueId).run();
}

/**
 * The agent's waiting row for this number, when the phone sent no queue id
 * (a manual dial to a queued lead, or an older app that lost the id): the call
 * still settles the lead, so a customer already spoken to is not dialed again.
 */
export async function pendingRowForNumber(db: Db, telecallerId: string, number: string): Promise<string | null> {
  const key = last10(number);
  if (!key) return null;
  const row: any = await db.prepare(
    `SELECT id FROM DialerQueue WHERE telecallerId = ? AND status = 'pending'
        AND substr(replace(replace(replace(mobile, '+', ''), ' ', ''), '-', ''), -10) = ?
      ORDER BY dueAt LIMIT 1`,
  ).bind(telecallerId, key).first().catch(() => null);
  return row?.id ? String(row.id) : null;
}

/** Pull back an agent's waiting leads (all, or one push batch). */
export async function recallQueue(db: Db, telecallerId: string, batchId?: string): Promise<number> {
  const now = new Date().toISOString();
  const stmt = batchId
    ? db.prepare(`UPDATE DialerQueue SET status='recalled', updatedAt=? WHERE telecallerId=? AND batchId=? AND status='pending'`).bind(now, telecallerId, batchId)
    : db.prepare(`UPDATE DialerQueue SET status='recalled', updatedAt=? WHERE telecallerId=? AND status='pending'`).bind(now, telecallerId);
  const { meta } = await stmt.run();
  return Number((meta as any)?.changes ?? 0);
}

/** Dialer push batches since a time, newest first, with where their leads stand. */
export async function listBatches(db: Db, sinceIso: string): Promise<DialerBatchView[]> {
  const res: any = await db.prepare(
    `SELECT q.batchId, MIN(q.createdAt) AS createdAt, COUNT(*) AS total, COUNT(DISTINCT q.telecallerId) AS agents,
            SUM(CASE WHEN q.status = 'pending' THEN 1 ELSE 0 END) AS waiting,
            SUM(CASE WHEN q.status IN ('done', 'unreachable') THEN 1 ELSE 0 END) AS worked,
            SUM(CASE WHEN q.status = 'recalled' THEN 1 ELSE 0 END) AS removed,
            b.region, b.state, b.requestedByName
       FROM DialerQueue q LEFT JOIN CustomerPushBatch b ON b.id = q.batchId
      WHERE q.batchId <> '' AND q.batchId NOT LIKE 'payment:%' AND q.createdAt >= ?
      GROUP BY q.batchId ORDER BY createdAt DESC LIMIT 100`,
  ).bind(sinceIso).all();
  return ((res?.results ?? []) as any[]).map((r) => ({
    batchId: String(r.batchId), createdAt: String(r.createdAt ?? ''),
    region: String(r.region ?? ''), state: String(r.state ?? ''), requestedByName: String(r.requestedByName ?? ''),
    agents: Number(r.agents ?? 0), total: Number(r.total ?? 0), waiting: Number(r.waiting ?? 0),
    worked: Number(r.worked ?? 0), removed: Number(r.removed ?? 0),
  }));
}

/**
 * Take a whole push batch off every agent's dialer: its waiting leads (pushes,
 * retries and callbacks alike) become `recalled`. Phones drop them on their
 * next queue pull (≤ 1 min while the dialer is open); calls already made stay.
 */
export async function removeBatch(db: Db, batchId: string): Promise<number> {
  const { meta } = await db.prepare(
    `UPDATE DialerQueue SET status='recalled', updatedAt=? WHERE batchId=? AND status='pending'`,
  ).bind(new Date().toISOString(), batchId).run();
  return Number((meta as any)?.changes ?? 0);
}

/** Leads that hit the retry cap (never re-queued), newest first. */
export async function listUnreachable(db: Db, sinceIso: string): Promise<any[]> {
  const res: any = await db.prepare(
    `SELECT q.id, q.telecallerId, q.mobile, q.name, q.attempts, q.lastDisposition, q.updatedAt, t.name AS agentName, t.email AS agentEmail
       FROM DialerQueue q LEFT JOIN Telecaller t ON t.id = q.telecallerId
      WHERE q.status = 'unreachable' AND q.updatedAt >= ? ORDER BY q.updatedAt DESC LIMIT 300`,
  ).bind(sinceIso).all();
  const employees = await loadEmployeeNameIndex();
  return ((res?.results ?? []) as any[]).map((r) => ({
    id: String(r.id), telecallerId: String(r.telecallerId),
    agentName: displayNameForEmail(employees, r.agentEmail, String(r.agentName ?? '')),
    mobile: String(r.mobile ?? ''), name: String(r.name ?? ''), attempts: Number(r.attempts ?? 0),
    lastDisposition: String(r.lastDisposition ?? ''), updatedAt: String(r.updatedAt ?? ''),
  }));
}

/** Waiting counts per agent (due now / scheduled later) for the board. */
export async function queueCounts(db: Db): Promise<Map<string, { due: number; later: number }>> {
  const now = new Date().toISOString();
  // The board must show the queue the phones are actually working: during the
  // payment window that is the payment rows, never the halted lead backlog.
  const cfg = await getConfig(db);
  const purpose = inPaymentWindow(cfg, new Date()) ? 'payment' : 'lead';
  const res: any = await db.prepare(
    `SELECT telecallerId, SUM(CASE WHEN dueAt <= ? THEN 1 ELSE 0 END) AS due, SUM(CASE WHEN dueAt > ? THEN 1 ELSE 0 END) AS later
       FROM DialerQueue WHERE status = 'pending' AND purpose = ? GROUP BY telecallerId`,
  ).bind(now, now, purpose).all();
  const out = new Map<string, { due: number; later: number }>();
  for (const r of (res?.results ?? []) as any[]) out.set(String(r.telecallerId), { due: Number(r.due ?? 0), later: Number(r.later ?? 0) });
  return out;
}
