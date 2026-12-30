// Refresh only the technical snapshot on active, already classified lines.
// Runs on writes and a bounded sweep, never in a dashboard read.
import { getLiveCatalog } from '../../automations/product-line/catalog-live';
import { mutateEnquiry } from './fresh-write';
import { awaitingPurchase } from './purchase-prices';
import { isDeadRequirement } from './queues';
import { getManagementQueues } from './queues-cache';
import { evaluateSpecCheck, productQuestions } from './spec-check';
import { createEnquiryStore } from './store';
import type { Enquiry, EnquiryItem, EnquiryStore } from './types';
import { itemSnapshot } from './vision-intake-parts/pure';

const needsSnapshot = (it: EnquiryItem) => awaitingPurchase(it) && !it.specValues;
const pending = (row: Enquiry) => !isDeadRequirement(row) && (row.rateStatus !== 'sent' || row.sentRevisionAt)
  && row.items?.some(needsSnapshot);

export async function refreshPurchaseSpecs(env: Record<string, unknown>, store: EnquiryStore, row: Enquiry) {
  if (!pending(row)) return false;
  const products = new Map((await getLiveCatalog()).products.map(p => [p.id, p]));
  const entries = row.items.filter(needsSnapshot).flatMap(item => {
    const product = products.get(item.productId!);
    return product ? [{ item, product, questions: productQuestions(product) }] : [];
  }).slice(0, 12);
  const results = await evaluateSpecCheck(env, entries);
  const snapshots = new Map(entries.map(({ item }, i) => [itemSnapshot(item), results[i]?.specValues]));
  if (![...snapshots.values()].some(Boolean)) return false;
  let changed = false;
  await mutateEnquiry(store, row.id, fresh => {
    changed = false;
    if (!pending(fresh)) return null;
    const items = fresh.items.map((it: EnquiryItem) => {
      const values = snapshots.get(itemSnapshot(it));
      if (!values || !needsSnapshot(it)) return it;
      changed = true;
      return { ...it, specValues: values };
    });
    return changed ? { items } : null;
  });
  return changed;
}

export function priceStore(env: Record<string, unknown>) {
  return createEnquiryStore(env, { actorName: 'Purchase spec extraction' });
}

/** Fill older open items and retry an interrupted waitUntil. Never changes
 *  product identity, flags, prices, decisions or historical classifications. */
export async function sweepPurchaseSpecs(env: Record<string, unknown>, scheduledTime: number) {
  const store = priceStore(env);
  const { unprocessed } = await getManagementQueues(store);
  const rows = unprocessed.filter(pending);
  const changed: string[] = [];
  // Rotate past rows that could not be checked (provider failure, deactivated product).
  for (let i = 0; i < Math.min(rows.length, 3); i++) {
    const row = rows[(Math.floor(scheduledTime / 900000) * 3 + i) % rows.length];
    if (await refreshPurchaseSpecs(env, store, row)) changed.push(row.id);
  }
  return changed;
}
