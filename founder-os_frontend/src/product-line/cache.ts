// cache.ts — the Product Line catalogue, kept IN THE BROWSER.
//
// Founder decision 2026-12-15: browsing/opening/editing products and specs must
// not be a server round trip. The workspace hydrates instantly from this
// snapshot (stale-while-revalidate) and every optimistic edit is written back,
// so a reload paints the catalogue straight away and the network only runs in
// the background.
//
// What is stored: the typed catalogue + the workspace payload (products, guide
// rows, vendors, counted totals). NOT the quotes — the rates sheet stays
// server-paged (it can be tens of thousands of rows).
//
// Safety: versioned key, SSR-guarded, size-capped, and every read is a
// try/catch — a corrupt/oversized cache must behave exactly like "no cache".
import type { LiveCatalog, Payload } from "./types";

const KEY = "product-line:snapshot:v1";
/** localStorage is ~5 MB per origin; leave room for everything else. */
const MAX_CHARS = 3_000_000;

export interface CatalogueSnapshot {
  /** Epoch ms of the write — used only for the "cached" hint. */
  at: number;
  catalog: LiveCatalog;
  payload: Payload;
}

const canUseStorage = (): boolean => {
  try {
    return typeof window !== "undefined" && !!window.localStorage;
  } catch {
    return false;
  }
};

/** The last snapshot, or null. Never throws. */
export function readCatalogueSnapshot(): CatalogueSnapshot | null {
  if (!canUseStorage()) return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CatalogueSnapshot;
    if (!parsed || !parsed.catalog || !parsed.payload) return null;
    if (!Array.isArray(parsed.catalog.products) || !parsed.payload.guide) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Replace the snapshot. Skips (and clears) when it would blow the budget. */
export function writeCatalogueSnapshot(catalog: LiveCatalog, payload: Payload): void {
  if (!canUseStorage()) return;
  try {
    const body = JSON.stringify({ at: Date.now(), catalog, payload } satisfies CatalogueSnapshot);
    if (body.length > MAX_CHARS) {
      // A catalogue this big means something is wrong; a stale cache is worse
      // than no cache, so drop it and let the server be the only source.
      window.localStorage.removeItem(KEY);
      return;
    }
    window.localStorage.setItem(KEY, body);
  } catch {
    /* quota/private mode — the app still works, just uncached */
  }
}

export function clearCatalogueSnapshot(): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Whole-catalogue search/filter helpers — pure, so they never touch the API.
 *  (The Products tab filters locally; this keeps the rule in one place.) */
export function matchesProductQuery(
  product: { label: string; key: string; category: string; aliases: string[] },
  needle: string,
): boolean {
  const q = needle.trim().toLowerCase();
  if (!q) return true;
  return (
    product.label.toLowerCase().includes(q) ||
    product.key.includes(q) ||
    product.category.toLowerCase().includes(q) ||
    product.aliases.some((a) => a.toLowerCase().includes(q))
  );
}