// Read-only price flash. Mirror: frontend/src/enquiry/api.ts. Vendor data
// lives only in this scoped response, never in the shared enquiry cache.
import { getLiveCatalog, type LiveProduct } from '../../automations/product-line/catalog-live';
import { validateSpecsFor, type SpecValue } from '../../automations/product-line/kyp-schema';
import { baseRateFor } from '../../automations/product-line/rate-row';
import { toKnownRates, type KnownRateRow } from './product-rates';
import { isDeadRequirement, itemNeedsRates, isOpenSpecFlag } from './queues';
import { getManagementQueues } from './queues-cache';
import type { EnquiryItem, EnquiryStore } from './types';

/** Mirror: frontend/src/enquiry/usePurchasePrices.ts */
export function awaitingPurchase(it: EnquiryItem): boolean {
  return !!it.productId && !!it.lineId && !it.aiPending && it.classificationMarked !== 'unclassified'
    && it.finalRate == null && it.kypComplete === true && !it.kypMissing?.length && !isOpenSpecFlag(it) && itemNeedsRates(it);
}

// Index on (productId, attrKey). Fetch each product once, even for enquiries
// containing dozens of different sizes. Suppress superseded vendor quotes.
export const purchaseSQL = `WITH ranked AS (
  SELECT r.id, r.productId, r.attrValues, r.pricePerUnit, r.discountPercent, r.unit,
    r.moq, r.deliveryDays, r.quotedAt, v.name AS vendorName, v.vendorType,
    ROW_NUMBER() OVER (PARTITION BY r.productId, r.vendorId, COALESCE(NULLIF(r.attrKey,''),r.attrValues), r.unit, r.moq
      ORDER BY r.quotedAt DESC, r.updatedAt DESC, r.id DESC) AS recency
  FROM VendorRate r JOIN Vendor v ON v.id = r.vendorId AND v.active = 1
  JOIN ProductItem p ON p.id = r.productId AND p.active = 1
  WHERE r.productId IN (SELECT value FROM json_each(?)) AND r.active = 1
    AND r.pricePerUnit > 0 AND COALESCE(r.discountPercent, 0) BETWEEN 0 AND 100
) SELECT * FROM ranked WHERE recency = 1 ORDER BY quotedAt DESC, id`;

type Specs = Record<string, SpecValue>;
type FlashRate = KnownRateRow & { net: number; differences: string[] };
const canonical = (v: SpecValue) => JSON.stringify(Array.isArray(v) ? [...v].sort() : v);

export function comparePurchase(product: LiveProduct, values: Specs | undefined, rates: KnownRateRow[]) {
  const exact: FlashRate[] = [], similar: FlashRate[] = [];
  const wanted = validateSpecsFor(product, values);
  const keys = Object.keys(wanted.specs);
  if (!wanted.ok || wanted.missing.length || !keys.length) return { verified: false, exact, similar };
  for (const rate of rates) {
    const net = baseRateFor(rate.pricePerUnit, rate.discountPercent);
    if (!Number.isFinite(net) || net <= 0) continue;
    const offered = validateSpecsFor(product, rate.specs);
    if (!offered.ok || !Object.keys(offered.specs).length) continue;
    const differences: string[] = [];
    for (const key of keys) {
      const actual = offered.specs[key];
      const requested = wanted.specs[key];
      if (actual === undefined || canonical(actual) !== canonical(requested)) {
        differences.push(`${product.props[key]?.label ?? key}: ${actual ?? 'not specified'} (requested ${requested})`);
      }
    }
    if (!differences.length && !offered.missing.length) exact.push({ ...rate, net, differences });
    else if (differences.length && keys.some(k => offered.specs[k] !== undefined)) similar.push({ ...rate, net, differences });
  }
  exact.sort((a, b) => a.net - b.net);
  similar.sort((a, b) => a.differences.length - b.differences.length);
  return { verified: true, exact, similar: similar.slice(0, 8) };
}

export async function purchasePrices(db: D1Database, store: EnquiryStore) {
  const queues = await getManagementQueues(store);
  const items = new Map<string, EnquiryItem>();
  for (const e of [...queues.unprocessed, ...queues.procPending]) {
    if (isDeadRequirement(e)) continue;
    for (const it of e.items ?? []) if (awaitingPurchase(it)) items.set(`${e.id}:${it.lineId}`, it);
  }
  if (!items.size) return [];
  const ids = [...new Set([...items.values()].filter(it => Object.keys(it.specValues ?? {}).length).map(it => it.productId))];
  const [catalog, rows] = await Promise.all([
    getLiveCatalog(), ids.length ? db.prepare(purchaseSQL).bind(JSON.stringify(ids)).all<Record<string, unknown>>() : { results: [] },
  ]);
  const products = new Map(catalog.products.map(p => [p.id, p]));
  const rates = new Map<string, KnownRateRow[]>();
  for (const row of rows.results) {
    const pid = String(row.productId);
    let attrValues;
    try { attrValues = JSON.parse(String(row.attrValues)); } catch { continue; }
    const [rate] = toKnownRates([{ ...row, attrValues }]);
    if (!rate) continue;
    if (!rates.has(pid)) rates.set(pid, []);
    rates.get(pid)!.push(rate);
  }
  return [...items].flatMap(([key, it]) => {
    const p = products.get(it.productId!);
    if (!p) return [];
    return [{ key, productId: p.id, name: it.name, spec: it.spec, qty: it.qty,
      ...comparePurchase(p, it.specValues, rates.get(p.id) ?? []) }];
  });
}
