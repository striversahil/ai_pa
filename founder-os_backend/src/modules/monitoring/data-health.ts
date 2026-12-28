// data-health.ts — nightly read of the live rows for data-health-checks.ts.
//
// Reads only. The one thing it writes is its own last result (Setting
// `health:data:last`), so each night can tell new problems from known ones and
// notice enquiries vanishing (rows are never hard-deleted, so the count can
// only grow).
import { findProblems, type HealthInput, type HealthProblem } from './data-health-checks';

const LAST_KEY = 'health:data:last';

interface Db { prepare(sql: string): any }
const rows = async (db: Db, sql: string): Promise<any[]> => ((await db.prepare(sql).all())?.results ?? []) as any[];
const s = (v: unknown): string => String(v ?? '');

export async function readHealthInput(db: Db): Promise<HealthInput> {
  const [enquiries, quotes, orders, edited, log, threads] = await Promise.all([
    rows(db, `SELECT id, dailyNo, createdAt, rateStatus, status, sentRevisionAt, procurementSubmittedAt, unqualifiedAt, items FROM Enquiry`),
    rows(db, `SELECT q.id, q.quoteNo, q.enquiryId, q.status, q.total, q.soId, q.soNumber, q.updatedAt,
                     (SELECT COUNT(*) FROM core_quote_item i WHERE i.quoteId = q.id) AS lines
                FROM core_quote q WHERE q.zohoEstimateId = ''`),
    rows(db, `SELECT id, soNumber, value FROM CrmSalesOrder WHERE id IN (SELECT soId FROM core_quote WHERE soId <> '' AND zohoEstimateId = '')`),
    rows(db, `SELECT DISTINCT entityId FROM core_log WHERE domain = 'crm-dispatch' AND domain NOT IN ('database','api-access')
                AND action IN ('item_added', 'item_amended', 'item_cancelled', 'item_removed', 'order_cancelled_local', 'details_edited', 'packaging_updated')`),
    rows(db, `SELECT entityId, action, MIN(createdAt) AS at FROM core_log
               WHERE domain = 'enquiry' AND domain NOT IN ('database','api-access') AND action IN ('created', 'deleted') GROUP BY entityId, action`),
    rows(db, `SELECT DISTINCT enquiryId FROM EnquiryThread WHERE status = 'open'`),
  ]);
  const parse = (v: unknown): any[] | null => {
    try { const x = JSON.parse(s(v) || '[]'); return Array.isArray(x) ? x : null; } catch { return null; }
  };
  return {
    enquiries: enquiries.map((e) => ({
      id: s(e.id), dailyNo: Number(e.dailyNo) || null, createdAt: s(e.createdAt), rateStatus: s(e.rateStatus), status: s(e.status),
      sentRevisionAt: s(e.sentRevisionAt), procurementSubmittedAt: s(e.procurementSubmittedAt), unqualifiedAt: s(e.unqualifiedAt), items: parse(e.items),
    })),
    quotes: quotes.map((q) => ({
      id: s(q.id), quoteNo: s(q.quoteNo), enquiryId: s(q.enquiryId), status: s(q.status), total: Number(q.total) || 0,
      soId: s(q.soId), soNumber: s(q.soNumber), updatedAt: s(q.updatedAt), lines: Number(q.lines) || 0,
    })),
    orders: orders.map((o) => ({ id: s(o.id), soNumber: s(o.soNumber), value: Number(o.value) || 0 })),
    editedOrderIds: edited.map((r) => s(r.entityId)),
    createdIds: log.filter((r) => r.action === 'created').map((r) => ({ id: s(r.entityId), at: s(r.at) })),
    deletedIds: log.filter((r) => r.action === 'deleted').map((r) => s(r.entityId)),
    openThreadEnquiryIds: threads.map((r) => s(r.enquiryId)),
  };
}

export interface HealthReport {
  checkedAt: string;
  enquiries: number;
  quotes: number;
  fresh: HealthProblem[];
  known: HealthProblem[];
}

export async function runDataHealth(db: Db, now = new Date()): Promise<HealthReport> {
  const input = await readHealthInput(db);
  const last = await db.prepare('SELECT value FROM Setting WHERE key = ?').bind(LAST_KEY).first();
  let before: { enquiries?: number; keys?: string[] } = {};
  try { before = JSON.parse(s(last?.value) || '{}'); } catch { /* first run */ }

  const problems = findProblems(input);
  const total = input.enquiries.length;
  if (Number(before.enquiries) > total) {
    problems.unshift({ key: `count-dropped:${total}`, label: `There are ${total} enquiries, down from ${before.enquiries} at the last check` });
  }
  const seen = new Set(before.keys ?? []);
  await db.prepare(
    `INSERT INTO Setting (key, value, updatedAt) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`,
  ).bind(LAST_KEY, JSON.stringify({ enquiries: total, keys: problems.map((p) => p.key) }), now.toISOString()).run();
  return {
    checkedAt: now.toISOString(), enquiries: total, quotes: input.quotes.length,
    fresh: problems.filter((p) => !seen.has(p.key)), known: problems.filter((p) => seen.has(p.key)),
  };
}
