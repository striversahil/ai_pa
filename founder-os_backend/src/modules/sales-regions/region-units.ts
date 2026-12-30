// region-units.ts — unit-aware region propagation for Customer Master.
//
// Company-only clients keep today's rule (customer geography). Once a client
// has units, each linked enquiry/quote/order/estimate follows the SELECTED
// unit's own region; there is no company fallback region for unit-linked rows.
// Split from region-sync.ts to keep both files under the 400-line rule.
import { updateCustomerRegionRow } from '../master-data/store';
import { setQuotesCustomer, setQuotesRegion } from '../core-quote/store';
import { zoneForRegion } from '../customer-push/pure';
import { invalidateDebtorsCache } from '../../automations/debtors-tracker/cache';
import { syncMasterDebtorsRegion } from './debtors-sync';
import {
  all, bustRegionCaches, chunk, customerRegionInfo, dbOf, one, str, unitRegionsForCustomer,
  type Db,
} from './region-info';

export async function syncLinkedRowsForCustomer(
  db: Db | undefined, customerId: string, region: string,
): Promise<{ quotes: number; estimates: number; orders: number }> {
  const d = dbOf(db);
  if (!customerId) return { quotes: 0, estimates: 0, orders: 0 };
  const unitMap = await unitRegionsForCustomer(d, customerId);
  const regionForUnit = (unitId: string): string => {
    const uid = str(unitId).trim();
    return uid ? (unitMap.get(uid)?.region ?? '') : region;
  };

  const enquiryRows = await all<any>(d,
    `SELECT refId, unitId FROM ClientLink WHERE kind = 'enquiry' AND customerId = ?`, [customerId]);
  const enquiryIds = enquiryRows.map((r) => str(r.refId)).filter(Boolean);
  const enquiryUnit = new Map<string, string>();
  for (const r of enquiryRows) enquiryUnit.set(str(r.refId), str(r.unitId));
  const estimateRows = await all<any>(d,
    `SELECT refId, unitId FROM ClientLink WHERE kind = 'estimate' AND customerId = ?`, [customerId]);
  const estimateIds = estimateRows.map((r) => str(r.refId)).filter(Boolean);
  const estimateUnit = new Map<string, string>();
  for (const r of estimateRows) estimateUnit.set(str(r.refId), str(r.unitId));

  // Quote rows linked by customerId, enquiry id, or Zoho estimate id.
  const quoteById = new Map<string, any>();
  const addQuotes = (rows: any[]) => { for (const r of rows) if (str(r.id)) quoteById.set(str(r.id), r); };
  addQuotes(await all<any>(d,
    `SELECT id, quoteNo, customerId, enquiryId, zohoEstimateId, customerUnitId, region FROM core_quote WHERE customerId = ?`,
    [customerId]));
  for (const c of chunk(enquiryIds, 80)) addQuotes(await all<any>(d,
    `SELECT id, quoteNo, customerId, enquiryId, zohoEstimateId, customerUnitId, region FROM core_quote WHERE enquiryId IN (${c.map(() => '?').join(',')})`,
    c));
  for (const c of chunk(estimateIds, 80)) addQuotes(await all<any>(d,
    `SELECT id, quoteNo, customerId, enquiryId, zohoEstimateId, customerUnitId, region FROM core_quote WHERE zohoEstimateId IN (${c.map(() => '?').join(',')})`,
    c.map((e) => `zq-${e}`)));

  const quoteRegion = new Map<string, string>();
  const quoteNoRegion = new Map<string, string>();
  const quoteNoUnit = new Map<string, string>();
  const quoteByEstimateRegion = new Map<string, string>();
  const quotesByRegion = new Map<string, string[]>();
  for (const q of quoteById.values()) {
    const uid = str(q.customerUnitId) || enquiryUnit.get(str(q.enquiryId)) || '';
    const r = regionForUnit(uid);
    const qid = str(q.id);
    quoteRegion.set(qid, r);
    if (str(q.quoteNo)) {
      quoteNoRegion.set(str(q.quoteNo), r);
      if (uid) quoteNoUnit.set(str(q.quoteNo), uid);
    }
    const estKey = str(q.zohoEstimateId).trim() ? str(q.zohoEstimateId).replace(/^zq-/, '') : `cq:${qid}`;
    quoteByEstimateRegion.set(estKey, r);
    if (str(q.region) !== r) quotesByRegion.set(r, [...(quotesByRegion.get(r) ?? []), qid]);
  }
  let quotes = 0;
  quotes += await setQuotesCustomer([...quoteById.keys()], customerId);
  for (const [r, ids] of quotesByRegion) quotes += await setQuotesRegion(ids, r);

  // Estimates: unit-linked estimate links + enquiry numbers + quote mirrors.
  const estNumbers = new Set<string>();
  for (const c of chunk(enquiryIds, 80)) {
    for (const r of await all<any>(d,
      `SELECT DISTINCT estNumber FROM Enquiry WHERE id IN (${c.map(() => '?').join(',')}) AND TRIM(COALESCE(estNumber, '')) <> ''`,
      c)) estNumbers.add(str(r.estNumber).trim());
  }
  for (const c of chunk(estimateIds, 80)) {
    for (const r of await all<any>(d,
      `SELECT DISTINCT estimateNumber FROM "Estimate" WHERE estimateId IN (${c.map(() => '?').join(',')}) AND TRIM(COALESCE(estimateNumber, '')) <> ''`,
      c)) estNumbers.add(str(r.estimateNumber).trim());
  }
  for (const [no] of quoteNoRegion) estNumbers.add(no);
  const estimateByRegion = new Map<string, string[]>();
  const addEst = (id: string, r: string) => {
    if (!id) return;
    estimateByRegion.set(r, [...(estimateByRegion.get(r) ?? []), id]);
  };
  for (const [id, r] of quoteByEstimateRegion) addEst(id, r);
  for (const [id, uid] of estimateUnit) {
    if (!quoteByEstimateRegion.has(id)) addEst(id, regionForUnit(uid));
  }
  let estimates = 0;
  for (const [r, ids] of estimateByRegion) {
    for (const c of chunk([...new Set(ids)], 80)) {
      const res = await d.prepare(`UPDATE "Estimate" SET region = ? WHERE estimateId IN (${c.map(() => '?').join(',')})`)
        .bind(r, ...c).run().catch(() => null);
      estimates += Number(res?.meta?.changes ?? 0) || 0;
    }
  }
  const numsByRegion = new Map<string, string[]>();
  for (const no of estNumbers) {
    let r = quoteNoRegion.get(no) ?? region;
    if (!quoteNoRegion.has(no)) {
      const hit = await one<any>(d,
        `SELECT l.unitId FROM Enquiry e JOIN ClientLink l ON l.kind = 'enquiry' AND l.refId = e.id
          WHERE e.estNumber = ? AND l.customerId = ? LIMIT 1`, [no, customerId]);
      if (hit) r = regionForUnit(str(hit.unitId));
    }
    numsByRegion.set(r, [...(numsByRegion.get(r) ?? []), no]);
  }
  for (const [r, nums] of numsByRegion) {
    for (const c of chunk([...new Set(nums)], 80)) {
      const res = await d.prepare(`UPDATE "Estimate" SET region = ? WHERE estimateNumber IN (${c.map(() => '?').join(',')})`)
        .bind(r, ...c).run().catch(() => null);
      estimates += Number(res?.meta?.changes ?? 0) || 0;
    }
  }

  // Orders: customerId or reference = quoteNo / estimate number.
  const refs = [...new Set([...quoteNoRegion.keys(), ...estNumbers])];
  const orderRows: any[] = [];
  orderRows.push(...await all<any>(d,
    `SELECT id, customerId, referenceNumber, customerUnitId, region FROM "CrmSalesOrder" WHERE customerId = ?`, [customerId]));
  for (const c of chunk(refs, 80)) {
    orderRows.push(...await all<any>(d,
      `SELECT id, customerId, referenceNumber, customerUnitId, region FROM "CrmSalesOrder" WHERE referenceNumber IN (${c.map(() => '?').join(',')})`,
      c));
  }
  const ordersByRegion = new Map<string, { fillCustomer: boolean; ids: string[] }>();
  for (const o of orderRows) {
    const uid = str(o.customerUnitId) || quoteNoUnit.get(str(o.referenceNumber)) || '';
    const r = regionForUnit(uid);
    const fill = !str(o.customerId);
    if (!fill && str(o.region) === r) continue;
    const key = `${r}|${fill ? customerId : ''}`;
    const g = ordersByRegion.get(key) ?? { fillCustomer: fill, ids: [] };
    g.ids.push(str(o.id));
    ordersByRegion.set(key, g);
  }
  let orders = 0;
  for (const [key, g] of ordersByRegion) {
    const r = key.slice(0, key.indexOf('|'));
    for (const c of chunk([...new Set(g.ids)], 80)) {
      const sql = g.fillCustomer
        ? `UPDATE "CrmSalesOrder" SET region = ?, customerId = CASE WHEN COALESCE(customerId, '') = '' THEN ? ELSE customerId END WHERE id IN (${c.map(() => '?').join(',')})`
        : `UPDATE "CrmSalesOrder" SET region = ? WHERE id IN (${c.map(() => '?').join(',')})`;
      const res = await d.prepare(sql).bind(...(g.fillCustomer ? [r, customerId] : [r]), ...c).run().catch(() => null);
      orders += Number(res?.meta?.changes ?? 0) || 0;
    }
  }
  if (quotes || estimates || orders) await bustRegionCaches();
  return { quotes, estimates, orders };
}

/** Recompute one customer + every unit region, then propagate to linked rows. */
export async function recomputeCustomerRegion(
  db: Db | undefined, customerId: string,
): Promise<{ customerId: string; region: string; changed: { customer: boolean; quotes: number; estimates: number; orders: number } } | null> {
  const d = dbOf(db);
  const info = await customerRegionInfo(d, customerId);
  if (!info) return null;
  const row = await one<any>(d, `SELECT region FROM core_customer WHERE id = ?`, [customerId]);
  const changedCustomer = str(row?.region) !== info.region;
  if (changedCustomer) await updateCustomerRegionRow(customerId, info.region);
  // Keep each unit's stored region/zone aligned with its own geography.
  const unitMap = await unitRegionsForCustomer(d, customerId);
  const unitRows = await all<any>(d, `SELECT id, region, zone FROM "CustomerUnit" WHERE customerId = ?`, [customerId]);
  for (const u of unitRows) {
    const uid = str(u.id);
    const next = unitMap.get(uid)?.region ?? '';
    const zone = zoneForRegion(next);
    if (str(u.region) !== next || str(u.zone) !== zone) {
      await d.prepare(`UPDATE "CustomerUnit" SET region = ?, zone = ?, updatedAt = ? WHERE id = ? AND customerId = ?`)
        .bind(next, zone, new Date().toISOString(), uid, customerId).run().catch(() => null);
    }
  }
  const linked = await syncLinkedRowsForCustomer(d, customerId, info.region);
  const synced = await syncMasterDebtorsRegion(d, customerId, info.region);
  if (changedCustomer) await bustRegionCaches();
  if (changedCustomer || synced > 0) await invalidateDebtorsCache();
  return { customerId, region: info.region, changed: { customer: changedCustomer, ...linked } };
}
