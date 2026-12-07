// ── Auto dialer: payment follow-up window ───────────────────────────────────
// During the Controller's daily IST window every paired phone stops receiving
// pushed leads and gets its region's overdue debtors instead. The queue row
// keeps its original push/retry source; `purpose` is the switch. Rows created
// for the window carry batchId `payment:<day>` so the end-of-window cleanup
// can restore only the rows it borrowed from the normal queue.
import { istDay } from '../device-calls/types';
import { inPaymentWindow, last10 } from './pure';
import type { DialerConfig } from './types';
import type { CustomerAgeingRow } from '../../automations/debtors-tracker/types';
import { getDebtorsTrackerData } from '../../automations/debtors-tracker/payload';
import { runStatements, type SqlStatement } from '../../automations/debtors-tracker/batch-write';

type Db = D1Database;
export type QueuePurpose = 'lead' | 'payment';
export const PAYMENT_BATCH_PREFIX = 'payment:';

function isDisputed(row: CustomerAgeingRow): boolean {
  return row.situation === 'DISPUTED' || /\bdisput(?:e|ed)\b/i.test(String(row.situationRemarks ?? ''));
}

/** Overdue clients for one region, promised-today/oldest due first, one row per number. */
export function pickPaymentRows(rows: CustomerAgeingRow[], region: string, today: string): CustomerAgeingRow[] {
  const seen = new Set<string>();
  const picked: CustomerAgeingRow[] = [];
  for (const row of rows) {
    const key = last10(row.phone);
    if (!key || seen.has(key)) continue;
    if (String(row.region || '') !== region) continue;
    if (Number(row.grossDue ?? 0) <= 0.005) continue;
    if (isDisputed(row)) continue;
    seen.add(key);
    picked.push(row);
  }
  const todayRank = (row: CustomerAgeingRow): number => {
    const p = String(row.promisedDate || '');
    if (!p) return 2;
    return p <= today ? 0 : 1;
  };
  return picked.sort((a, b) => {
    const rank = todayRank(a) - todayRank(b);
    if (rank !== 0) return rank;
    const pa = String(a.promisedDate || '9999-12-31');
    const pb = String(b.promisedDate || '9999-12-31');
    if (pa !== pb) return pa < pb ? -1 : 1;
    return Number(b.grossDue ?? 0) - Number(a.grossDue ?? 0);
  });
}

async function agentRegion(db: Db, telecallerId: string): Promise<string> {
  const row: any = await db.prepare('SELECT region FROM Telecaller WHERE id = ? LIMIT 1').bind(telecallerId).first().catch(() => null);
  return String(row?.region ?? '').trim();
}

async function masterIdsFor(db: Db, keys: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < keys.length; i += 50) {
    const slice = keys.slice(i, i + 50);
    const res: any = await db.prepare(
      `SELECT customerKey, masterCustomerId FROM PaymentCustomer WHERE customerKey IN (${slice.map(() => '?').join(',')})`,
    ).bind(...slice).all().catch(() => ({ results: [] }));
    for (const row of (res?.results ?? []) as any[]) out.set(String(row.customerKey), String(row.masterCustomerId ?? ''));
  }
  return out;
}

/** Put the picked debtors on this agent's queue. Returns how many rows are waiting. */
async function materialize(db: Db, telecallerId: string, picked: CustomerAgeingRow[], day: string, now: Date): Promise<number> {
  if (picked.length === 0) return 0;
  const pending: any = await db.prepare(
    `SELECT id, mobile FROM DialerQueue WHERE telecallerId = ? AND status = 'pending'`,
  ).bind(telecallerId).all().catch(() => ({ results: [] }));
  const waiting = new Map<string, string>();
  for (const row of (pending?.results ?? []) as any[]) {
    const key = last10(row.mobile);
    if (key && !waiting.has(key)) waiting.set(key, String(row.id));
  }
  const masterIds = await masterIdsFor(db, picked.map((r) => r.customerKey));
  const nowIso = now.toISOString();
  const base = now.getTime() * 1000;
  const statements: SqlStatement[] = [];
  let order = 0;
  for (const row of picked) {
    const key = last10(row.phone);
    if (!key) continue;
    const existing = waiting.get(key);
    if (existing) {
      statements.push({
        sql: `UPDATE DialerQueue SET purpose = 'payment', dueAt = ?, updatedAt = ? WHERE id = ? AND status = 'pending'`,
        params: [nowIso, nowIso, existing],
      });
      continue;
    }
    statements.push({
      sql: `INSERT OR IGNORE INTO DialerQueue(id, telecallerId, customerId, mobile, name, batchId, source, status, attempts, dueAt, position, purpose, createdAt, updatedAt)
       VALUES(?,?,?,?,?,?, 'payment', 'pending', 0, ?, ?, 'payment', ?, ?)`,
      params: [crypto.randomUUID(), telecallerId, masterIds.get(row.customerKey) ?? '', row.phone, row.customerName,
        `${PAYMENT_BATCH_PREFIX}${day}`, nowIso, base + order++, nowIso, nowIso],
    });
  }
  await runStatements(statements);
  return picked.length;
}

/** Restore rows that were borrowed from the normal queue (fresh payment rows stay hidden). */
async function clearBorrowed(db: Db, telecallerId: string, nowIso: string): Promise<void> {
  await db.prepare(
    `UPDATE DialerQueue SET purpose = 'lead', updatedAt = ?
      WHERE telecallerId = ? AND purpose = 'payment' AND batchId NOT LIKE '${PAYMENT_BATCH_PREFIX}%'`,
  ).bind(nowIso, telecallerId).run().catch(() => undefined);
  // A fresh payment row nobody reached before the window closed must not sit
  // pending forever: it would block a later push of the same number through
  // the one-waiting-row-per-agent unique index. Close it; tomorrow's run
  // materialises a new row with fresh attempts.
  await db.prepare(
    `UPDATE DialerQueue SET status = 'recalled', updatedAt = ?
      WHERE telecallerId = ? AND status = 'pending' AND batchId LIKE '${PAYMENT_BATCH_PREFIX}%'`,
  ).bind(nowIso, telecallerId).run().catch(() => undefined);
}

/**
 * Switch one agent's queue for the current minute. Outside the window the
 * normal purpose is restored; inside it the region's overdue debtors are
 * materialized once per day (after that the phone pulls the same rows).
 */
export async function ensurePaymentMode(db: Db, cfg: DialerConfig, telecallerId: string, at = new Date()): Promise<QueuePurpose> {
  const nowIso = at.toISOString();
  if (!inPaymentWindow(cfg, at)) {
    await clearBorrowed(db, telecallerId, nowIso);
    return 'lead';
  }
  const day = istDay(at);
  const done: any = await db.prepare(
    'SELECT telecallerId FROM DialerPaymentRun WHERE telecallerId = ? AND day = ? LIMIT 1',
  ).bind(telecallerId, day).first().catch(() => null);
  if (done) return 'payment';

  const region = await agentRegion(db, telecallerId);
  let picked: CustomerAgeingRow[] = [];
  if (region) {
    try {
      const data = await getDebtorsTrackerData();
      picked = pickPaymentRows(data.customers ?? [], region, istDay(at));
    } catch (e) {
      console.error('dialer payment follow-up: debtors read failed', (e as Error)?.message ?? e);
      picked = [];
    }
  }
  const queued = await materialize(db, telecallerId, picked, day, at);
  await db.prepare(
    'INSERT OR IGNORE INTO DialerPaymentRun(telecallerId, day, region, queued, createdAt) VALUES(?,?,?,?,?)',
  ).bind(telecallerId, day, region, queued, nowIso).run().catch(() => undefined);
  return 'payment';
}

export function paymentBatchId(day: string): string {
  return `${PAYMENT_BATCH_PREFIX}${day}`;
}