// ── Client link: map open Zoho estimates to Customer Master ──────────────────
// Founder rule 2026-12-08: only OPEN estimates (Zoho `sent` + `draft`) are
// mapped automatically; concluded ones (accepted / declined) are never
// back-mapped. Evidence ladder, first hit wins:
//   1. the enquiry that owns the estimate (Enquiry.estNumber) and its picked account
//   1b. the estimate's own Zoho customer id = the account's zohoCustomerId
//       (EstimateDetail, mig 0219 — an unlinked row is re-tried once it appears)
//   2. a Controller client-segment decision (ClientSegment.masterCustomerId)
//   3. the global matcher the Debtors region map uses (phone → e-mail → exact
//      name → stripped → compact → fuzzy, unanimous only) — resolveRegion
// Suggested / ambiguous / unmatched rows are stored with their candidates and
// no customerId, so the sync never re-scores them; `remap` re-runs everything
// a person did not decide.
import { loadMasterRegionIndex } from '../../automations/debtors-tracker/region-map-parts/store';
import { resolveRegion } from '../../automations/debtors-tracker/region-map-parts/pure';
import { loadManuals } from '../../automations/telecalling/client-segments-parts/io';
import { normalizeClientKey } from '../../automations/telecalling/client-segments-parts/pure';
import { linkStatement, type LinkWrite } from './store';
import { syncEstimateLinkRegion } from '../sales-regions/region-sync';
import type { LinkMatchKind, MapReport } from './types';

type Db = D1Database;

export const OPEN_ESTIMATE_STATUSES = ['sent', 'draft'] as const;

const estKey = (s: unknown): string => String(s ?? '').trim().toUpperCase();

export async function mapOpenEstimates(db: Db, opts: { remap?: boolean } = {}): Promise<MapReport> {
  const report: MapReport = { scanned: 0, linked: 0, unmatched: 0, byKind: {} };
  const redo = opts.remap ? `OR l.matchKind NOT IN ('picked','approved')` : '';
  // `zohoMatch`: the Customer Master row whose Zoho id equals the estimate's
  // own Zoho customer id (EstimateDetail, mig 0219) — an exact key, rung 2.
  const res: any = await db.prepare(
    `SELECT e.estimateId, e.estimateNumber, e.customerName, e.contactPhone, e.contactEmail,
            (SELECT c.id FROM EstimateDetail d JOIN core_customer c ON c.zohoCustomerId = d.zohoCustomerId
              WHERE d.estimateId = e.estimateId AND d.zohoCustomerId <> '' AND c.tombstonedAt IS NULL LIMIT 1) AS zohoMatch
       FROM Estimate e LEFT JOIN ClientLink l ON l.kind = 'estimate' AND l.refId = e.estimateId
      WHERE e.status IN ('sent','draft') AND (l.refId IS NULL ${redo}
         OR (l.customerId = '' AND EXISTS (SELECT 1 FROM EstimateDetail d JOIN core_customer c ON c.zohoCustomerId = d.zohoCustomerId
              WHERE d.estimateId = e.estimateId AND d.zohoCustomerId <> '' AND c.tombstonedAt IS NULL)))`,
  ).all();
  const rows = (res?.results ?? []) as any[];
  if (!rows.length) return report;

  const [enqRes, manuals, idx] = await Promise.all([
    db.prepare(
      `SELECT e.estNumber, l.customerId FROM Enquiry e JOIN ClientLink l ON l.kind = 'enquiry' AND l.refId = e.id
        WHERE l.customerId <> '' AND TRIM(COALESCE(e.estNumber,'')) <> ''`,
    ).all().catch(() => ({ results: [] })),
    loadManuals(),
    loadMasterRegionIndex(),
  ]);
  const byEnquiry = new Map<string, string>();
  for (const r of ((enqRes as any)?.results ?? []) as any[]) byEnquiry.set(estKey(r.estNumber), String(r.customerId));
  const live = new Set(idx.rows.map((r) => r.id));

  const writes: LinkWrite[] = [];
  for (const r of rows) {
    report.scanned += 1;
    const refId = String(r.estimateId);
    let w: LinkWrite;
    const fromEnquiry = byEnquiry.get(estKey(r.estimateNumber));
    const seg = manuals.get(normalizeClientKey(r.customerName));
    const segId = String(seg?.masterCustomerId ?? '');
    const zohoMatch = String(r.zohoMatch ?? '');
    if (fromEnquiry) {
      w = { kind: 'estimate', refId, customerId: fromEnquiry, matchKind: 'enquiry', score: 1 };
    } else if (zohoMatch) {
      w = { kind: 'estimate', refId, customerId: zohoMatch, matchKind: 'zoho', score: 1 };
    } else if (segId && live.has(segId)) {
      w = { kind: 'estimate', refId, customerId: segId, matchKind: 'segment', score: 1 };
    } else {
      const m = resolveRegion({ customerName: String(r.customerName ?? ''), phone: String(r.contactPhone ?? ''), email: String(r.contactEmail ?? '') }, idx);
      const linked = m.kind !== 'suggested' && m.kind !== 'ambiguous' && m.kind !== 'unmatched';
      w = {
        kind: 'estimate', refId, customerId: linked ? m.masterCustomerId : '', matchKind: m.kind as LinkMatchKind,
        score: m.score, candidates: m.candidates.map((cand) => ({ id: cand.id, name: cand.name, region: cand.region, score: cand.score })),
      };
    }
    w.byName = 'auto';
    if (w.customerId) report.linked += 1; else report.unmatched += 1;
    report.byKind[w.matchKind] = (report.byKind[w.matchKind] ?? 0) + 1;
    writes.push(w);
  }
  const at = new Date().toISOString();
  const stmts = writes.map((w) => linkStatement(db, w, at));
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  // A newly linked estimate follows its customer's derived region.
  for (const w of writes) {
    if (w.customerId) await syncEstimateLinkRegion(db, w.refId, w.customerId).catch(() => null);
  }
  return report;
}

/** estimateId → Customer Master id for linked estimates. */
export async function estimateCustomerIds(db: Db, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 80) {
    const slice = ids.slice(i, i + 80);
    const res: any = await db.prepare(
      `SELECT refId, customerId FROM ClientLink WHERE kind = 'estimate' AND customerId <> '' AND refId IN (${slice.map(() => '?').join(',')})`,
    ).bind(...slice).all().catch(() => ({ results: [] }));
    for (const r of (res?.results ?? []) as any[]) out.set(String(r.refId), String(r.customerId));
  }
  return out;
}
