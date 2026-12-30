// ─────────────────────────────────────────────────────────────────────────────
// modules/sales-regions/region-sync.ts — customer-derived region resolution + propagation.
//
// Decision 2026-12-17: region = linked Customer Master row's state via the live
// sales region catalog (`SalesRegion.states`). Every linked Estimate,
// core_quote and CrmSalesOrder follows its customer when the customer's
// state/district changes in Customer Master or the region catalog is edited.
// Unlinked / unmatched rows stay '' (Unmapped) and are reported, never guessed.
// ─────────────────────────────────────────────────────────────────────────────
import { setQuotesCustomer, setQuotesRegion } from '../core-quote/store';
import {
  all, bustRegionCaches, chunk, customerRegionInfo, dbOf, one, str, type Db,
} from './region-info';

export {
  bustRegionCaches, customerRegionInfo, loadRegionCatalog, regionForCustomer, unitRegionsForCustomer,
} from './region-info';
export { recomputeCustomerRegion, syncLinkedRowsForCustomer } from './region-units';
export type { CustomerRegionInfo } from './region-info';

async function linkCustomer(db: Db, kind: 'enquiry' | 'estimate', refId: string): Promise<string> {
  if (!refId) return '';
  const row = await one<any>(db, `SELECT customerId FROM ClientLink WHERE kind = ? AND refId = ? AND customerId <> '' LIMIT 1`, [kind, refId]);
  return str(row?.customerId);
}

/** Safe exact/phone/email matcher — a single unambiguous live client only. */
export async function matchCustomerId(db: Db | undefined, input: { name?: unknown; phone?: unknown; email?: unknown }): Promise<string> {
  const d = dbOf(db);
  const name = str(input.name).trim();
  const ids = new Set<string>();
  if (name) {
    const rows = await all<any>(d,
      `SELECT id FROM core_customer WHERE status <> 'DELETED'
         AND LOWER(TRIM(COALESCE(NULLIF(TRIM(displayName), ''), companyName))) = LOWER(TRIM(?)) LIMIT 4`, [name]);
    for (const r of rows) ids.add(str(r.id));
  }
  const digits = str(input.phone).replace(/\D/g, '');
  if (digits.length >= 7) {
    const tail = digits.slice(-10);
    const rows = await all<any>(d, `SELECT id FROM core_customer WHERE status <> 'DELETED' AND phonesJson LIKE ? LIMIT 4`, [`%${tail}%`]);
    for (const r of rows) ids.add(str(r.id));
  }
  const email = str(input.email).trim().toLowerCase();
  if (email.includes('@')) {
    const rows = await all<any>(d, `SELECT id FROM core_customer WHERE status <> 'DELETED' AND LOWER(emailsJson) LIKE ? LIMIT 4`, [`%${email}%`]);
    for (const r of rows) ids.add(str(r.id));
  }
  return ids.size === 1 ? [...ids][0] : '';
}

/** Client id for one estimate: ClientLink → enquiry link → Zoho customer id → safe match. */
export async function customerIdForEstimate(db: Db | undefined, est: { estimateId?: unknown; estimateNumber?: unknown; customerName?: unknown; contactPhone?: unknown; contactEmail?: unknown }, explicit?: string): Promise<string> {
  if (explicit) return explicit;
  const d = dbOf(db);
  const estimateId = str(est?.estimateId).trim();
  const viaLink = await linkCustomer(d, 'estimate', estimateId);
  if (viaLink) return viaLink;
  const number = str(est?.estimateNumber).trim();
  if (number) {
    const rows = await all<any>(d,
      `SELECT l.customerId FROM Enquiry e JOIN ClientLink l ON l.kind = 'enquiry' AND l.refId = e.id
        WHERE l.customerId <> '' AND TRIM(COALESCE(e.estNumber, '')) = ? LIMIT 1`, [number]);
    if (rows[0]?.customerId) return str(rows[0].customerId);
  }
  if (estimateId) {
    const zd = await one<any>(d, `SELECT zohoCustomerId FROM "EstimateDetail" WHERE estimateId = ? AND zohoCustomerId <> '' LIMIT 1`, [estimateId]);
    if (zd?.zohoCustomerId) {
      const hit = await one<any>(d, `SELECT id FROM core_customer WHERE (id = ? OR zohoCustomerId = ?) AND status <> 'DELETED' LIMIT 1`, [zd.zohoCustomerId, zd.zohoCustomerId]);
      if (hit?.id) return str(hit.id);
    }
  }
  return matchCustomerId(d, { name: est?.customerName, phone: est?.contactPhone, email: est?.contactEmail });
}

/** Client id for one quote: stored customerId → enquiry ClientLink → estimate link/zoho id → safe match. */
export async function customerIdForQuote(db: Db | undefined, q: { customerId?: unknown; enquiryId?: unknown; zohoEstimateId?: unknown; clientName?: unknown; contactPhone?: unknown; contactEmail?: unknown }): Promise<{ customerId: string; via: string }> {
  const d = dbOf(db);
  const stored = str(q?.customerId).trim();
  if (stored) {
    const exists = await one<any>(d, `SELECT id FROM core_customer WHERE id = ? LIMIT 1`, [stored]);
    if (exists) return { customerId: stored, via: 'stored' };
  }
  const enquiryId = str(q?.enquiryId).trim();
  if (enquiryId) {
    const c = await linkCustomer(d, 'enquiry', enquiryId);
    if (c) return { customerId: c, via: 'enquiry' };
  }
  const z = str(q?.zohoEstimateId).trim();
  if (z) {
    const estId = z.startsWith('zq-') ? z.slice(3) : z;
    const viaEst = await customerIdForEstimate(d, { estimateId: estId });
    if (viaEst) return { customerId: viaEst, via: 'estimate' };
  }
  const matched = await matchCustomerId(d, { name: q?.clientName, phone: q?.contactPhone, email: q?.contactEmail });
  return { customerId: matched, via: matched ? 'match' : '' };
}

/** Region for an enquiry's linked customer. A missing ClientLink falls back
 *  to the safe exact/phone/email matcher (one unambiguous live client only);
 *  legal-suffix duplicates stay unmatched rather than guessing a region. */
export async function resolveRegionForEnquiry(
  db: Db | undefined, enquiryId: string,
): Promise<{ customerId: string; region: string; unitId: string; unitName: string }> {
  const d = dbOf(db);
  const linked = await one<any>(d,
    `SELECT customerId, unitId FROM ClientLink WHERE kind = 'enquiry' AND refId = ? AND customerId <> '' LIMIT 1`,
    [enquiryId]);
  let cid = str(linked?.customerId);
  let unitId = str(linked?.unitId);
  if (!cid) {
    const enq = await one<any>(d, `SELECT clientCompany, contactName, contactPhone, contactEmail FROM Enquiry WHERE id = ? LIMIT 1`, [enquiryId]);
    if (enq) {
      cid = await matchCustomerId(d, {
        name: enq.clientCompany || enq.contactName,
        phone: enq.contactPhone,
        email: enq.contactEmail,
      });
      unitId = '';
    }
  }
  if (!cid) return { customerId: '', region: '', unitId: '', unitName: '' };
  const info = await customerRegionInfo(d, cid, unitId);
  return { customerId: cid, region: info?.region ?? '', unitId: info?.unitId ?? '', unitName: info?.unitName ?? '' };
}

/** Client id from an estimate number that already has an enquiry mapping. */
export async function customerIdForEnquiryNumber(db: Db | undefined, estNumber: unknown): Promise<string> {
  const d = dbOf(db);
  const num = str(estNumber).trim();
  if (!num) return '';
  const rows = await all<any>(d,
    `SELECT l.customerId FROM Enquiry e JOIN ClientLink l ON l.kind = 'enquiry' AND l.refId = e.id
      WHERE l.customerId <> '' AND TRIM(COALESCE(e.estNumber, '')) = ? LIMIT 1`, [num]);
  return str(rows[0]?.customerId);
}

/** Propagate a newly written enquiry ClientLink to its estimate, quote and orders. */
export async function syncEnquiryLinkRegion(db: Db | undefined, enquiryId: string): Promise<void> {
  const d = dbOf(db);
  if (!enquiryId) return;
  const linked = await one<any>(d,
    `SELECT customerId, unitId FROM ClientLink WHERE kind = 'enquiry' AND refId = ? AND customerId <> '' LIMIT 1`,
    [enquiryId]);
  const cid = str(linked?.customerId);
  if (!cid) return;
  const info = await customerRegionInfo(d, cid, str(linked?.unitId));
  if (!info) return;
  const region = info.region;
  const rows = await all<any>(d, `SELECT id, quoteNo, zohoEstimateId FROM core_quote WHERE enquiryId = ?`, [enquiryId]);
  const qids = rows.map((r) => str(r.id)).filter(Boolean);
  let changed = await setQuotesCustomer(qids, cid);
  changed += await setQuotesRegion(qids, region);
  const enq = await one<any>(d, `SELECT estNumber FROM Enquiry WHERE id = ? LIMIT 1`, [enquiryId]);
  const nums = [...new Set([str(enq?.estNumber).trim(), ...rows.map((r) => str(r.quoteNo))].filter(Boolean))];
  // Quote mirror rows are `cq:<quoteId>` for app quotes, or the Zoho estimate
  // id for `zq-…` quotes. Updating only Enquiry.estNumber missed app quote
  // mirrors (EST-26120344 stayed blank on the leaderboard after linking).
  const mirrorIds = [...new Set(rows.map((r) => {
    const z = str((r as any).zohoEstimateId).trim();
    return z ? z.replace(/^zq-/, '') : `cq:${str((r as any).id)}`;
  }).filter(Boolean))];
  for (const c of chunk(mirrorIds, 80)) {
    const r = await d.prepare(`UPDATE "Estimate" SET region = ? WHERE estimateId IN (${c.map(() => '?').join(',')})`).bind(region, ...c).run().catch(() => null);
    changed += Number(r?.meta?.changes ?? 0) || 0;
  }
  for (const c of chunk(nums, 80)) {
    const r = await d.prepare(`UPDATE "Estimate" SET region = ? WHERE estimateNumber IN (${c.map(() => '?').join(',')})`).bind(region, ...c).run().catch(() => null);
    changed += Number(r?.meta?.changes ?? 0) || 0;
  }
  for (const c of chunk(nums, 80)) {
    const r = await d.prepare(`UPDATE "CrmSalesOrder" SET region = ?, customerId = CASE WHEN COALESCE(customerId, '') = '' THEN ? ELSE customerId END WHERE referenceNumber IN (${c.map(() => '?').join(',')})`)
      .bind(region, cid, ...c).run().catch(() => null);
    changed += Number(r?.meta?.changes ?? 0) || 0;
  }
  if (changed) await bustRegionCaches();
}

/** Propagate a freshly linked estimate (mapOpenEstimates / approve) to its row + orders. */
export async function syncEstimateLinkRegion(db: Db | undefined, estimateId: string, customerId?: string): Promise<void> {
  const d = dbOf(db);
  const est = await one<any>(d, `SELECT estimateId, estimateNumber FROM "Estimate" WHERE estimateId = ? LIMIT 1`, [estimateId]);
  if (!est) return;
  const cid = customerId || await customerIdForEstimate(d, est);
  if (!cid) return;
  const info = await customerRegionInfo(d, cid);
  if (!info) return;
  let changed = 0;
  const r1 = await d.prepare(`UPDATE "Estimate" SET region = ? WHERE estimateId = ?`).bind(info.region, estimateId).run().catch(() => null);
  changed += Number(r1?.meta?.changes ?? 0) || 0;
  const num = str(est.estimateNumber).trim();
  if (num) {
    const qrows = await all<any>(d, `SELECT id, quoteNo, zohoEstimateId FROM core_quote WHERE zohoEstimateId = ?`, [`zq-${estimateId}`]);
    const qids = qrows.map((r) => str(r.id)).filter(Boolean);
    changed += await setQuotesCustomer(qids, cid);
    changed += await setQuotesRegion(qids, info.region);
    const refs = [...new Set([num, ...qrows.map((r) => str(r.quoteNo)).filter(Boolean)])];
    for (const c of chunk(refs, 80)) {
      const r3 = await d.prepare(`UPDATE "CrmSalesOrder" SET region = ?, customerId = CASE WHEN COALESCE(customerId, '') = '' THEN ? ELSE customerId END WHERE referenceNumber IN (${c.map(() => '?').join(',')})`)
        .bind(info.region, cid, ...c).run().catch(() => null);
      changed += Number(r3?.meta?.changes ?? 0) || 0;
    }
  }
  if (changed) await bustRegionCaches();
}
