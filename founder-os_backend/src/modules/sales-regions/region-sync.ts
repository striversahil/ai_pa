// ─────────────────────────────────────────────────────────────────────────────
// modules/sales-regions/region-sync.ts — customer-derived region resolution + propagation.
//
// Decision 2026-12-17: region = linked Customer Master row's state via the live
// sales region catalog (`SalesRegion.states`). Every linked Estimate,
// core_quote and CrmSalesOrder follows its customer when the customer's
// state/district changes in Customer Master or the region catalog is edited.
// Unlinked / unmatched rows stay '' (Unmapped) and are reported, never guessed.
// ─────────────────────────────────────────────────────────────────────────────
import { getD1Database } from '../../shared/prisma-d1';
import { cacheDelPrefix } from '../../shared/cache';
import { invalidateDerivedEstimateCaches } from '../../shared/estimates-cache';
import { invalidateCrmFloorCache } from '../crm/store-parts/cache';
import { updateCustomerRegionRow, updateCustomerRegionsBatch } from '../master-data/store';
import { setQuotesCustomer, setQuotesRegion } from '../core-quote/store';
import { regionForCustomer as resolveCustomerRegion, type RegionCatalogRow } from './region-policy';
import { REGIONS as DEFAULT_REGIONS } from '../../automations/telecalling/regions';
import { fallbackDistrictsForRegion } from './regions';
import { loadGeoIndex } from './geography-store';
import { invalidateDebtorsCache } from '../../automations/debtors-tracker/cache';
import { syncMasterDebtorsRegion } from './debtors-sync';

type Db = any;
const dbOf = (db?: Db): Db => db || getD1Database();
const str = (v: unknown) => String(v ?? '');

function parseStates(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((s) => String(s)).filter(Boolean);
  try { const v = JSON.parse(String(raw ?? '[]')); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function all<T = any>(db: Db, sql: string, binds: unknown[] = []): Promise<T[]> {
  try { const res = await db.prepare(sql).bind(...binds).all(); return (res?.results ?? []) as T[]; } catch { return []; }
}
async function one<T = any>(db: Db, sql: string, binds: unknown[] = []): Promise<T | null> {
  try { return ((await db.prepare(sql).bind(...binds).first()) as T) ?? null; } catch { return null; }
}

/** Live region catalog (DB rows, bundled taxonomy fallback). */
export async function loadRegionCatalog(db?: Db): Promise<RegionCatalogRow[]> {
  const d = dbOf(db);
  const rows = await all<any>(d, `SELECT code, states, districts, active FROM "SalesRegion" ORDER BY "order"`);
  if (rows.length) {
    return rows.map((r) => ({
      code: str(r.code), states: parseStates(r.states), districts: parseStates(r.districts),
      active: r.active !== 0 && r.active !== false,
    }));
  }
  return DEFAULT_REGIONS.map((r) => ({
    code: r.id, states: r.states, districts: fallbackDistrictsForRegion(r.id), active: true,
  }));
}

/** Region for one customer location (district-first for India, geography map
 *  when the district sequence has no match, state fallback for non-domestic). */
export async function regionForCustomer(
  db: Db | undefined,
  customer: { country?: unknown; state?: unknown; district?: unknown; pincode?: unknown },
): Promise<string> {
  const [catalog, geo] = await Promise.all([
    loadRegionCatalog(db),
    loadGeoIndex(db).catch(() => null),
  ]);
  return resolveCustomerRegion(customer, catalog, geo ?? undefined);
}

/** The client's canonical state fields. */
export interface CustomerRegionInfo { customerId: string; region: string; state: string; district: string; country: string }

export async function customerRegionInfo(db: Db | undefined, customerId: string): Promise<CustomerRegionInfo | null> {
  if (!customerId) return null;
  const d = dbOf(db);
  const row = await one<any>(d, `SELECT id, country, state, district, pincode, region FROM core_customer WHERE id = ? LIMIT 1`, [customerId]);
  if (!row) return null;
  const [catalog, geo] = await Promise.all([
    loadRegionCatalog(d),
    loadGeoIndex(d).catch(() => null),
  ]);
  const region = resolveCustomerRegion(
    { country: row.country, state: row.state, district: row.district, pincode: row.pincode },
    catalog,
    geo ?? undefined,
  );
  return {
    customerId: str(row.id), region, state: str(row.state),
    district: str(row.district), country: str(row.country),
  };
}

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
export async function resolveRegionForEnquiry(db: Db | undefined, enquiryId: string): Promise<{ customerId: string; region: string }> {
  const d = dbOf(db);
  let cid = await linkCustomer(d, 'enquiry', enquiryId);
  if (!cid) {
    const enq = await one<any>(d, `SELECT clientCompany, contactName, contactPhone, contactEmail FROM Enquiry WHERE id = ? LIMIT 1`, [enquiryId]);
    if (enq) {
      cid = await matchCustomerId(d, {
        name: enq.clientCompany || enq.contactName,
        phone: enq.contactPhone,
        email: enq.contactEmail,
      });
    }
  }
  if (!cid) return { customerId: '', region: '' };
  const info = await customerRegionInfo(d, cid);
  return { customerId: cid, region: info?.region ?? '' };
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

export async function bustRegionCaches(): Promise<void> {
  await invalidateDerivedEstimateCaches().catch(() => {});
  await invalidateCrmFloorCache().catch(() => {});
  await cacheDelPrefix('telecalling:dashboard').catch(() => {});
}

/** Update the customer row + every linked estimate/quote/order. */
export async function syncLinkedRowsForCustomer(db: Db | undefined, customerId: string, region: string): Promise<{ quotes: number; estimates: number; orders: number }> {
  const d = dbOf(db);
  if (!customerId) return { quotes: 0, estimates: 0, orders: 0 };
  const enquiryIds = (await all<any>(d, `SELECT refId FROM ClientLink WHERE kind = 'enquiry' AND customerId = ?`, [customerId])).map((r) => str(r.refId)).filter(Boolean);
  const estimateIds = (await all<any>(d, `SELECT refId FROM ClientLink WHERE kind = 'estimate' AND customerId = ?`, [customerId])).map((r) => str(r.refId)).filter(Boolean);
  const estNumbers = new Set<string>();
  for (const c of chunk(enquiryIds, 80)) {
    for (const r of await all<any>(d, `SELECT DISTINCT estNumber FROM Enquiry WHERE id IN (${c.map(() => '?').join(',')}) AND TRIM(COALESCE(estNumber, '')) <> ''`, c)) estNumbers.add(str(r.estNumber).trim());
  }
  for (const c of chunk(estimateIds, 80)) {
    for (const r of await all<any>(d, `SELECT DISTINCT estimateNumber FROM "Estimate" WHERE estimateId IN (${c.map(() => '?').join(',')}) AND TRIM(COALESCE(estimateNumber, '')) <> ''`, c)) estNumbers.add(str(r.estimateNumber).trim());
  }
  // Quotes linked by customerId, enquiry id, or the backfilled estimate id.
  const quoteIds = new Set<string>();
  const quoteNos = new Set<string>();
  const zohoEstIds = new Set<string>();
  const addQuoteRows = (rows: any[]) => { for (const r of rows) { if (str(r.id)) quoteIds.add(str(r.id)); if (str(r.quoteNo)) quoteNos.add(str(r.quoteNo)); if (str(r.zohoEstimateId)) zohoEstIds.add(str(r.zohoEstimateId)); } };
  addQuoteRows(await all<any>(d, `SELECT id, quoteNo, zohoEstimateId FROM core_quote WHERE customerId = ?`, [customerId]));
  for (const c of chunk(enquiryIds, 80)) addQuoteRows(await all<any>(d, `SELECT id, quoteNo, zohoEstimateId FROM core_quote WHERE enquiryId IN (${c.map(() => '?').join(',')})`, c));
  for (const c of chunk(estimateIds, 80)) addQuoteRows(await all<any>(d, `SELECT id, quoteNo, zohoEstimateId FROM core_quote WHERE zohoEstimateId IN (${c.map(() => '?').join(',')})`, c.map((e) => `zq-${e}`)));

  await setQuotesCustomer([...quoteIds], customerId);
  const quotes = await setQuotesRegion([...quoteIds], region);

  // Estimates: ClientLink ids + enquiry estNumber rows + quote mirrors.
  let estimates = 0;
  const estimateChunks: string[][] = [];
  if (estimateIds.length) estimateChunks.push(estimateIds);
  const mirrorIds = new Set<string>();
  for (const qid of quoteIds) {
    const row = await one<any>(d, `SELECT zohoEstimateId FROM core_quote WHERE id = ? LIMIT 1`, [qid]);
    const z = str(row?.zohoEstimateId).trim();
    mirrorIds.add(z ? z.replace(/^zq-/, '') : `cq:${qid}`);
  }
  for (const c of chunk([...mirrorIds], 80)) estimateChunks.push(c);
  for (const c of estimateChunks) {
    const r = await d.prepare(`UPDATE "Estimate" SET region = ? WHERE estimateId IN (${c.map(() => '?').join(',')})`).bind(region, ...c).run().catch(() => null);
    estimates += Number(r?.meta?.changes ?? 0) || 0;
  }
  const nums = [...estNumbers];
  for (const c of chunk(nums, 80)) {
    const r = await d.prepare(`UPDATE "Estimate" SET region = ? WHERE estimateNumber IN (${c.map(() => '?').join(',')})`).bind(region, ...c).run().catch(() => null);
    estimates += Number(r?.meta?.changes ?? 0) || 0;
  }

  // Orders: customerId or reference = quoteNo / estimate number.
  let orders = 0;
  const refs = [...new Set([...quoteNos, ...nums])];
  const r1 = await d.prepare(`UPDATE "CrmSalesOrder" SET region = ?, customerId = CASE WHEN COALESCE(customerId, '') = '' THEN ? ELSE customerId END WHERE customerId = ?`)
    .bind(region, customerId, customerId).run().catch(() => null);
  orders += Number(r1?.meta?.changes ?? 0) || 0;
  for (const c of chunk(refs, 80)) {
    const r = await d.prepare(`UPDATE "CrmSalesOrder" SET region = ?, customerId = CASE WHEN COALESCE(customerId, '') = '' THEN ? ELSE customerId END WHERE referenceNumber IN (${c.map(() => '?').join(',')})`)
      .bind(region, customerId, ...c).run().catch(() => null);
    orders += Number(r?.meta?.changes ?? 0) || 0;
  }
  if (quotes || estimates || orders) await bustRegionCaches();
  return { quotes, estimates, orders };
}

/** Recompute one customer's stored region from state + propagate to linked rows. */
export async function recomputeCustomerRegion(db: Db | undefined, customerId: string): Promise<{ customerId: string; region: string; changed: { customer: boolean; quotes: number; estimates: number; orders: number } } | null> {
  const d = dbOf(db);
  const info = await customerRegionInfo(d, customerId);
  if (!info) return null;
  const row = await one<any>(d, `SELECT region FROM core_customer WHERE id = ?`, [customerId]);
  const changedCustomer = str(row?.region) !== info.region;
  if (changedCustomer) await updateCustomerRegionRow(customerId, info.region);
  const linked = await syncLinkedRowsForCustomer(d, customerId, info.region);
  // Mirror onto master-sourced Debtors rows so stored snapshot / Region map /
  // ledger stay aligned (manual and sheet rows are never touched).
  const synced = await syncMasterDebtorsRegion(d, customerId, info.region);
  if (changedCustomer) await bustRegionCaches();
  if (changedCustomer || synced > 0) await invalidateDebtorsCache();
  return { customerId, region: info.region, changed: { customer: changedCustomer, ...linked } };
}

/** Propagate a newly written enquiry ClientLink to its estimate, quote and orders. */
export async function syncEnquiryLinkRegion(db: Db | undefined, enquiryId: string): Promise<void> {
  const d = dbOf(db);
  if (!enquiryId) return;
  const cid = await linkCustomer(d, 'enquiry', enquiryId);
  if (!cid) return;
  const info = await customerRegionInfo(d, cid);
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
