// region-all.ts — region catalog / import propagation (split from region-sync, ≤400-line rule).
import { getD1Database } from '../../shared/prisma-d1';
import { updateCustomerRegionsBatch } from '../master-data/store';
import { setQuotesCustomer, setQuotesRegion } from '../core-quote/store';
import { regionForCustomer as resolveCustomerRegion } from './region-policy';
import { loadRegionCatalog, bustRegionCaches } from './region-sync';
import { loadGeoIndex } from './geography-store';
import { invalidateDebtorsCache } from '../../automations/debtors-tracker/cache';
import { syncAllMasterDebtorsRegions } from './debtors-sync';
import { zoneForRegion } from '../customer-push/pure';

type Db = any;
const dbOf = (db?: Db): Db => db || getD1Database();
const str = (v: unknown) => String(v ?? '');
function chunk<T>(list: T[], size: number): T[][] { const out: T[][] = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; }
async function all<T = any>(db: Db, sql: string, binds: unknown[] = []): Promise<T[]> {
  try { const res = await db.prepare(sql).bind(...binds).all(); return (res?.results ?? []) as T[]; } catch { return []; }
}

/** Region catalog changed (states edited): recompute every customer + linked row. */
export interface ChangedCustomer { id: string; label: string; before: string; after: string }
export async function recomputeAllRegions(db?: Db): Promise<{ customers: number; estimates: number; quotes: number; orders: number; changed: ChangedCustomer[] }> {
  const d = dbOf(db);
  const catalog = await loadRegionCatalog(d);
  const geo = await loadGeoIndex(d).catch(() => null);
  const customerRegion = new Map<string, string>();
  const toUpdate: ChangedCustomer[] = [];
  let cursor = '';
  for (let page = 0; page < 40; page++) {
    const rows = await all<any>(d, `SELECT id, country, state, district, pincode, region, COALESCE(NULLIF(TRIM(displayName), ''), companyName, '') AS label FROM core_customer WHERE id > ? AND ("status" IS NULL OR "status" <> 'DELETED') ORDER BY id LIMIT 500`, [cursor]);
    if (!rows.length) break;
    for (const r of rows) {
      const id = str(r.id);
      const region = resolveCustomerRegion({ country: r.country, state: r.state, district: r.district, pincode: r.pincode }, catalog, geo ?? undefined);
      customerRegion.set(id, region);
      if (str(r.region) !== region) toUpdate.push({ id, label: str(r.label), before: str(r.region), after: region });
      cursor = id;
    }
    if (rows.length < 500) break;
  }
  await updateCustomerRegionsBatch(toUpdate.map((u) => ({ id: u.id, region: u.after })));
  // Units own their region (no company fallback). Recompute + persist each.
  const unitRows = await all<any>(d,
    `SELECT id, customerId, name, country, state, district, pincode, region, zone FROM "CustomerUnit"`);
  const unitRegion = new Map<string, string>();
  for (const u of unitRows) {
    const uid = str(u.id);
    const region = resolveCustomerRegion(
      { country: u.country, state: u.state, district: u.district, pincode: u.pincode },
      catalog, geo ?? undefined,
    );
    unitRegion.set(uid, region);
    const zone = zoneForRegion(region);
    if (str(u.region) !== region || str(u.zone) !== zone) {
      await d.prepare(`UPDATE "CustomerUnit" SET region = ?, zone = ?, updatedAt = ? WHERE id = ?`)
        .bind(region, zone, new Date().toISOString(), uid).run().catch(() => null);
    }
  }
  // Keep master-sourced Debtors rows aligned with the live master region,
  // then refresh the cached Debtors payload.
  await syncAllMasterDebtorsRegions(d);
  await invalidateDebtorsCache();

  // Link maps (unit-aware).
  const enquiryLink = new Map<string, string>();
  const enquiryUnit = new Map<string, string>();
  for (const r of await all<any>(d, `SELECT refId, customerId, unitId FROM ClientLink WHERE kind = 'enquiry' AND customerId <> ''`)) {
    enquiryLink.set(str(r.refId), str(r.customerId));
    enquiryUnit.set(str(r.refId), str(r.unitId));
  }
  const estimateLink = new Map<string, string>();
  const estimateUnit = new Map<string, string>();
  for (const r of await all<any>(d, `SELECT refId, customerId, unitId FROM ClientLink WHERE kind = 'estimate' AND customerId <> ''`)) {
    estimateLink.set(str(r.refId), str(r.customerId));
    estimateUnit.set(str(r.refId), str(r.unitId));
  }
  const estNumLink = new Map<string, string>();
  const estNumUnit = new Map<string, string>();
  for (const r of await all<any>(d, `SELECT e.id, e.estNumber FROM Enquiry e WHERE TRIM(COALESCE(e.estNumber, '')) <> ''`)) {
    const cid = enquiryLink.get(str(r.id));
    if (cid && !estNumLink.has(str(r.estNumber).trim())) {
      estNumLink.set(str(r.estNumber).trim(), cid);
      estNumUnit.set(str(r.estNumber).trim(), enquiryUnit.get(str(r.id)) ?? '');
    }
  }
  const regionFor = (cid: string, uid: string): string => (
    str(uid).trim() ? (unitRegion.get(str(uid)) ?? '') : (customerRegion.get(cid) ?? '')
  );

  // Quotes (read raw, write through the model helper).
  const quotes = await all<any>(d, `SELECT id, quoteNo, customerId, enquiryId, zohoEstimateId, customerUnitId, region FROM core_quote`);
  const quoteNoCustomer = new Map<string, string>();
  const quoteNoRegion = new Map<string, string>();
  const quoteNoUnit = new Map<string, string>();
  const quoteByEstimateRegion = new Map<string, string>();
  const quotesByRegion = new Map<string, string[]>();
  const fillCustomer = new Map<string, string[]>();
  for (const q of quotes) {
    let cid = str(q.customerId);
    if (!cid && str(q.enquiryId)) cid = enquiryLink.get(str(q.enquiryId)) ?? '';
    if (!cid && str(q.zohoEstimateId).startsWith('zq-')) cid = estimateLink.get(str(q.zohoEstimateId).slice(3)) ?? '';
    if (!cid) continue;
    const uid = str(q.customerUnitId)
      || enquiryUnit.get(str(q.enquiryId))
      || estimateUnit.get(str(q.zohoEstimateId).replace(/^zq-/, '')) || '';
    const region = regionFor(cid, uid);
    if (str(q.quoteNo)) {
      quoteNoCustomer.set(str(q.quoteNo), cid);
      quoteNoRegion.set(str(q.quoteNo), region);
      if (uid) quoteNoUnit.set(str(q.quoteNo), str(uid));
    }
    const estKey = str(q.zohoEstimateId).trim() ? str(q.zohoEstimateId).replace(/^zq-/, '') : `cq:${str(q.id)}`;
    quoteByEstimateRegion.set(estKey, region);
    if (!str(q.customerId)) fillCustomer.set(cid, [...(fillCustomer.get(cid) ?? []), str(q.id)]);
    if (str(q.region) !== region) quotesByRegion.set(region, [...(quotesByRegion.get(region) ?? []), str(q.id)]);
  }
  let quotesChanged = 0;
  for (const [cid, ids] of fillCustomer) quotesChanged += await setQuotesCustomer(ids, cid);
  for (const [region, ids] of quotesByRegion) quotesChanged += await setQuotesRegion(ids, region);

  // Estimates.
  const estimates = await all<any>(d, `SELECT estimateId, estimateNumber, region FROM "Estimate"`);
  const estByRegion = new Map<string, string[]>();
  for (const e of estimates) {
    const id = str(e.estimateId);
    const quotedRegion = quoteByEstimateRegion.get(id);
    let region: string | null = quotedRegion !== undefined ? quotedRegion : null;
    if (region === null) {
      let cid = estimateLink.get(id) ?? '';
      if (!cid && str(e.estimateNumber)) cid = estNumLink.get(str(e.estimateNumber).trim()) ?? '';
      if (!cid) continue;
      const uid = estimateUnit.get(id)
        || (str(e.estimateNumber) ? estNumUnit.get(str(e.estimateNumber).trim()) ?? '' : '');
      region = regionFor(cid, uid);
    }
    if (str(e.region) !== region) estByRegion.set(region, [...(estByRegion.get(region) ?? []), id]);
  }
  let estimatesChanged = 0;
  for (const [region, ids] of estByRegion) {
    for (const c of chunk(ids, 80)) {
      const r = await d.prepare(`UPDATE "Estimate" SET region = ? WHERE estimateId IN (${c.map(() => '?').join(',')})`).bind(region, ...c).run().catch(() => null);
      estimatesChanged += Number(r?.meta?.changes ?? 0) || 0;
    }
  }

  // Sales orders.
  const orders = await all<any>(d, `SELECT id, customerId, referenceNumber, customerUnitId, region FROM "CrmSalesOrder"`);
  const orderGroups = new Map<string, { region: string; cid: string; ids: string[] }>();
  for (const o of orders) {
    let cid = customerRegion.has(str(o.customerId)) ? str(o.customerId) : '';
    if (!cid) cid = quoteNoCustomer.get(str(o.referenceNumber)) ?? estNumLink.get(str(o.referenceNumber).trim()) ?? '';
    if (!cid) continue;
    const ref = str(o.referenceNumber);
    const uid = str(o.customerUnitId) || quoteNoUnit.get(ref) || estNumUnit.get(ref) || '';
    const region = regionFor(cid, uid);
    const fill = !str(o.customerId);
    if (!fill && str(o.region) === region) continue;
    const key = `${region}|${fill ? cid : ''}`;
    const g = orderGroups.get(key) ?? { region, cid: fill ? cid : '', ids: [] };
    g.ids.push(str(o.id));
    orderGroups.set(key, g);
  }
  let ordersChanged = 0;
  for (const g of orderGroups.values()) {
    for (const c of chunk(g.ids, 80)) {
      const sql = g.cid
        ? `UPDATE "CrmSalesOrder" SET region = ?, customerId = CASE WHEN COALESCE(customerId, '') = '' THEN ? ELSE customerId END WHERE id IN (${c.map(() => '?').join(',')})`
        : `UPDATE "CrmSalesOrder" SET region = ? WHERE id IN (${c.map(() => '?').join(',')})`;
      const r = await d.prepare(sql).bind(...(g.cid ? [g.region, g.cid] : [g.region]), ...c).run().catch(() => null);
      ordersChanged += Number(r?.meta?.changes ?? 0) || 0;
    }
  }
  if (toUpdate.length || quotesChanged || estimatesChanged || ordersChanged) await bustRegionCaches();
  return { customers: toUpdate.length, estimates: estimatesChanged, quotes: quotesChanged, orders: ordersChanged, changed: toUpdate };
}
