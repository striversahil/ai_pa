// core-quote/review.ts — reconcile an existing quotation with the latest
// enquiry lines when a revision returns to Quote Stage. Existing quote lines
// are the baseline; only missing enquiry lines append automatically. Legacy
// quote rows without a source index fall back to a unique normalised name.
import type { CoreQuoteItem } from "./types";

const lineSig = (it: CoreQuoteItem) => JSON.stringify([
  it.name, it.description, it.qty, it.unit, it.rate, it.discountPct, it.gstPct,
  (it.media ?? []).map((m) => `${m.type}:${m.url}`).sort(),
]);
const normName = (name: string) => String(name ?? "").trim().toLowerCase().replace(/\s+/g, " ");

function pairIncoming(existing: CoreQuoteItem[], incoming: CoreQuoteItem[]): Map<number, CoreQuoteItem> {
  const pairs = new Map<number, CoreQuoteItem>();
  const used = new Set<CoreQuoteItem>();
  const byIndex = new Map<number, CoreQuoteItem>();
  for (const it of incoming) if (it.itemIndex >= 0) byIndex.set(it.itemIndex, it);
  // Current rows carry the enquiry item index.
  existing.forEach((it, idx) => {
    if (it.kind === "section" || it.itemIndex < 0) return;
    const hit = byIndex.get(it.itemIndex);
    if (!hit || used.has(hit)) return;
    pairs.set(idx, hit);
    used.add(hit);
  });
  // Legacy rows (index -1): match by name only when exactly one line matches.
  existing.forEach((it, idx) => {
    if (it.kind === "section" || it.itemIndex >= 0 || pairs.has(idx)) return;
    const key = normName(it.name);
    if (!key) return;
    const hits = incoming.filter((cand) => !used.has(cand) && normName(cand.name) === key);
    if (hits.length !== 1) return;
    pairs.set(idx, hits[0]);
    used.add(hits[0]);
  });
  return pairs;
}

export interface QuoteReviewMerge {
  items: CoreQuoteItem[];
  added: number;
  changed: number;
  /** Source indexes belonging to the original quote lines (including legacy
   *  rows linked by name), safe to refresh with "apply latest". */
  existingIndexes: Set<number>;
}

/** Existing lines + missing enquiry lines. Existing values are never overwritten. */
export function reconcileQuoteItems(existing: CoreQuoteItem[], incoming: CoreQuoteItem[]): QuoteReviewMerge {
  const pairs = pairIncoming(existing, incoming);
  let changed = 0;
  const existingIndexes = new Set<number>();
  const items = existing.map((it, idx) => {
    const latest = pairs.get(idx);
    if (!latest) return it;
    if (it.kind !== "section" && it.itemIndex < 0) {
      // Establish the source identity on legacy rows without changing values.
      const linked = { ...it, itemIndex: latest.itemIndex };
      existingIndexes.add(linked.itemIndex);
      if (lineSig(it) !== lineSig(latest)) changed++;
      return linked;
    }
    if (it.kind !== "section" && it.itemIndex >= 0) existingIndexes.add(it.itemIndex);
    if (lineSig(it) !== lineSig(latest)) changed++;
    return it;
  });
  const used = new Set(pairs.values());
  let added = 0;
  for (const it of incoming) {
    if (used.has(it)) continue;
    used.add(it);
    added++;
    items.push({ ...it, no: items.length + 1 });
  }
  return { items, added, changed, existingIndexes };
}

/** Explicit "apply latest enquiry values" action for the original quote lines. */
export function applyIncomingQuoteChanges(
  existing: CoreQuoteItem[], incoming: CoreQuoteItem[], only?: Set<number>,
): CoreQuoteItem[] {
  const byIndex = new Map<number, CoreQuoteItem>();
  for (const it of incoming) if (it.itemIndex >= 0) byIndex.set(it.itemIndex, it);
  return existing.map((it) => {
    if (it.kind === "section" || it.itemIndex < 0) return it;
    if (only && !only.has(it.itemIndex)) return it;
    const latest = byIndex.get(it.itemIndex);
    if (!latest || lineSig(it) === lineSig(latest)) return it;
    return { ...latest, no: it.no };
  });
}
