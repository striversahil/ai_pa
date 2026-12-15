// history.ts — append concluded estimates to the client's Business History.
// Founder request 2026-12-08: "when that particular estimate converted or
// declined it should append in the business history accordingly". Runs on the
// native 15-min cron slot (D1-only, no LLM). An estimate is appended ONCE —
// EstimateDetail.historyAppendedAt is the marker — and only when it closed on
// or after HISTORY_START (the imported KYP history already covers the past).
// The account is the estimate's ClientLink, else the Customer Master row whose
// zohoCustomerId equals the estimate's Zoho customer id. No account → marked
// 'no-account' so the sweep never re-reads it. Every append is a core_log row.
import { logStatement } from '../../shared/core-log';
import { parseBusinessHistory } from '../master-data/business-history';
import { HISTORY_START, normalizeItems } from './estimate-items';
import { appendEstimate } from './history-pure';

type Db = D1Database;

export interface HistoryReport { scanned: number; appended: number; noAccount: number }

export async function appendClosedEstimates(db: Db, limit = 50): Promise<HistoryReport> {
  const report: HistoryReport = { scanned: 0, appended: 0, noAccount: 0 };
  const res: any = await db.prepare(
    `SELECT e.estimateId, e.estimateNumber, e.status, e.acceptedAt, e.declinedAt, e.total,
            d.itemsJson, d.zohoCustomerId,
            COALESCE(NULLIF(l.customerId, ''), (SELECT c.id FROM core_customer c WHERE d.zohoCustomerId <> ''
              AND c.zohoCustomerId = d.zohoCustomerId AND c.tombstonedAt IS NULL LIMIT 1), '') AS customerId
       FROM Estimate e
       JOIN EstimateDetail d ON d.estimateId = e.estimateId
       LEFT JOIN ClientLink l ON l.kind = 'estimate' AND l.refId = e.estimateId
      WHERE d.historyAppendedAt IS NULL AND (
            (e.status IN ('accepted','confirmed') AND COALESCE(e.acceptedAt, '') >= ?)
         OR (e.status = 'declined' AND COALESCE(e.declinedAt, '') >= ?))
      LIMIT ?`,
  ).bind(HISTORY_START, HISTORY_START, limit).all();
  const rows = (res?.results ?? []) as any[];
  const at = new Date().toISOString();
  for (const r of rows) {
    report.scanned += 1;
    const status = String(r.status).toLowerCase() === 'declined' ? 'declined' : 'accepted';
    const customerId = String(r.customerId ?? '');
    if (!customerId) {
      await db.prepare(`UPDATE EstimateDetail SET historyStatus = 'no-account', historyAppendedAt = ? WHERE estimateId = ?`)
        .bind(at, String(r.estimateId)).run();
      report.noAccount += 1;
      continue;
    }
    const cust: any = await db.prepare(
      `SELECT business_history, displayName, companyName FROM core_customer WHERE id = ?`,
    ).bind(customerId).first();
    if (!cust) continue;
    let items = [] as ReturnType<typeof normalizeItems>;
    try { items = normalizeItems(JSON.parse(String(r.itemsJson ?? '[]'))); } catch { items = []; }
    const closedOn = String((status === 'accepted' ? r.acceptedAt : r.declinedAt) ?? '');
    const out = appendEstimate(parseBusinessHistory(cust.business_history), {
      estimateNumber: String(r.estimateNumber ?? ''), status, closedOn, items, total: Number(r.total) || 0,
    });
    await db.batch([
      // LOG-FIRST (OPERATIONS_PLATFORM_PLAN.md §2.1): the entry is the record of
      // the append; the two UPDATEs are the projection it describes.
      logStatement(db, {
        domain: 'master-data', entityType: 'customer', entityId: customerId,
        refId: String(r.estimateId), refLabel: String(cust.displayName || cust.companyName || ''),
        action: 'history-append', eventType: 'customer.business_history.updated', actorName: 'Zoho sync',
        note: `${r.estimateNumber} ${status === 'accepted' ? 'converted' : 'declined'} — added to ${out.year} business history`,
        changes: { estimateNumber: r.estimateNumber, status, year: out.year, categories: out.categories },
        createdAt: at,
      }),
      db.prepare(`UPDATE core_customer SET business_history = ?, updatedAt = ? WHERE id = ?`)
        .bind(JSON.stringify(out.history), at, customerId),
      db.prepare(`UPDATE EstimateDetail SET historyStatus = ?, historyAppendedAt = ? WHERE estimateId = ?`)
        .bind(status, at, String(r.estimateId)),
    ]);
    report.appended += 1;
  }
  return report;
}
