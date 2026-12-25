// hooks.ts — Product Line data hooks (components stay render-only).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api/client";
import { useLiveQuery, type LiveQueryResult } from "@/hooks/useLiveData";
import { readCatalogueSnapshot, writeCatalogueSnapshot } from "./cache";

// Catalogue mutations live in mutations.ts (400-line budget); re-exported so
// every caller keeps importing the one Product Line hook surface.
export { useProductMutations } from "./mutations";
export type { ProductMutations } from "./mutations";
import {
  catalogWithGuide,
  catalogWithProduct,
  catalogWithoutGuide,
  catalogWithoutProduct,
  draftProductRow,
  mergeGuideRow,
  payloadWithGuide,
  payloadWithProduct,
  payloadWithoutProduct,
  withGuideOrder,
} from "./optimistic";
import { productLineApi } from "./api";
import { EMPTY_FILTERS, RATES_PAGE_DEFAULT, toQuery, type RateFilters } from "./filters";
import type { LiveCatalog, Paged, Payload, ProductAttachment, PromptPayload, RateBatchRow, RateRow } from "./types";

/**
 * Workspace payload (products + guide + vendors + totals).
 *
 * LOCAL FIRST: the last snapshot in the browser paints immediately (no skeleton,
 * no server wait); the live query then revalidates in the background and takes
 * over the moment it lands. `loading` is therefore only true when there is
 * neither a snapshot nor data.
 */
export function usePayload(): LiveQueryResult<Payload> {
  const q = useLiveQuery<Payload>(() => productLineApi.payload(), { events: ["product-line"], pollMs: 60000 });
  const [cached] = useState<Payload | null>(() => readCatalogueSnapshot()?.payload ?? null);
  return useLocalFirst(q, cached);
}

/** Show the cached value until the server answers; never a skeleton when warm. */
function useLocalFirst<T>(q: LiveQueryResult<T>, cached: T | null): LiveQueryResult<T> {
  const data = q.data ?? cached;
  return { ...q, data, loading: q.loading && data === null };
}

/**
 * Persist the catalogue + payload after every change (including optimistic
 * ones), so the next open is instant and the cache never lies about the last
 * edit. Debounced: a drag fires many patches in a row.
 */
export function usePersistCatalogue(catalog: LiveCatalog | null, payload: Payload | null): void {
  useEffect(() => {
    if (!catalog || !payload) return;
    const t = setTimeout(() => writeCatalogueSnapshot(catalog, payload), 300);
    return () => clearTimeout(t);
  }, [catalog, payload]);
}

/** The live catalogue — typed specs the editors and the KYP export use. */
export function useCatalog() {
  const q = useLiveQuery<LiveCatalog>(() => productLineApi.catalog(), { events: ["product-line"], pollMs: 60000 });
  const [cached] = useState<LiveCatalog | null>(() => readCatalogueSnapshot()?.catalog ?? null);
  // LOCAL FIRST: the catalogue is already in the browser on a reload.
  const local = useLocalFirst(q, cached);
  const data = local.data;
  const byId = useMemo(() => {
    const map = new Map<string, LiveCatalog["products"][number]>();
    for (const p of data?.products ?? []) map.set(p.id, p);
    return map;
  }, [data]);
  const byKey = useMemo(() => {
    const map = new Map<string, LiveCatalog["products"][number]>();
    for (const p of data?.products ?? []) map.set(p.key, p);
    return map;
  }, [data]);
  return { ...local, products: data?.products ?? [], categories: data?.categories ?? [], byId, byKey };
}


export interface UseRatesResult {
  rows: RateRow[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
  loading: boolean;
  refreshing: boolean;
  error: unknown;
  setPage: (n: number) => void;
  setLimit: (n: number) => void;
  /** What the builder currently shows (never queried until `run()`). */
  draft: RateFilters;
  patch: (patch: Partial<RateFilters>) => void;
  /** The filters the visible page was fetched with. */
  applied: RateFilters;
  /** "Run query" — commit the draft and go back to page 1. */
  run: () => void;
  /** Commit one change immediately (batch drill-down, deep links). */
  patchAndRun: (patch: Partial<RateFilters>) => void;
  /** True while the builder differs from what is displayed. */
  dirty: boolean;
  resetFilters: () => void;
  refresh: () => void;
}

/**
 * The rates sheet: one query at a time, driven by an explicit "Run query".
 * The filter builder edits `draft`; nothing is fetched until it is run, so a
 * dozen range fields cost one request instead of a dozen.
 */
export function useRates(initial: Partial<RateFilters> = {}): UseRatesResult {
  const base = useMemo(() => ({ ...EMPTY_FILTERS, ...initial }), [initial]);
  const [draft, setDraft] = useState<RateFilters>(base);
  const [applied, setApplied] = useState<RateFilters>(base);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(RATES_PAGE_DEFAULT);
  const quietUntil = useRef(0);

  const query = toQuery(applied, page, limit);
  const result = useLiveQuery<Paged<RateRow> | null>(
    () => api.get<Paged<RateRow>>(`/product-line/rates?${query}`),
    { deps: [query] },
  );

  const patch = useCallback((p: Partial<RateFilters>) => {
    setDraft((d) => ({ ...d, ...p }));
  }, []);

  const run = useCallback(() => {
    setApplied((a) => (JSON.stringify(a) === JSON.stringify(draft) ? { ...draft } : draft));
    setPage(1);
  }, [draft]);

  const patchAndRun = useCallback((p: Partial<RateFilters>) => {
    setDraft((d) => {
      const next = { ...d, ...p };
      setApplied(next);
      return next;
    });
    setPage(1);
  }, []);

  const resetFilters = useCallback(() => {
    setDraft(base);
    setApplied(base);
    setPage(1);
  }, [base]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(applied);

  return {
    rows: result.data?.rows ?? [],
    total: result.data?.total ?? 0,
    page: result.data?.page ?? page,
    totalPages: result.data?.totalPages ?? 1,
    limit: result.data?.limit ?? limit,
    loading: result.loading,
    refreshing: result.refreshing,
    error: result.error,
    setPage,
    setLimit,
    draft,
    patch,
    applied,
    run,
    patchAndRun,
    dirty,
    resetFilters,
    refresh: useCallback(() => {
      quietUntil.current = Date.now() + 1500;
      setApplied((a) => ({ ...a }));
    }, []),
  };
}

/** One quote + its product's spec contract (the drawer). */
export function useRateDetail(id: string | null) {
  return useLiveQuery(
    () => (id ? productLineApi.rateDetail(id) : Promise.resolve(null)),
    { events: ["product-line"], deps: [id] },
  );
}

/** The saved rate-intake prompt (template + rendered vendor block). */
export function usePrompt() {
  const [data, setData] = useState<PromptPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    setLoading(true);
    return productLineApi
      .prompt()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, loading, error, refresh: load, setData };
}

/** Product media for one product (refreshes on every product-line write). */
export function useProductAttachments(productId: string | null) {
  const q = useLiveQuery<{ attachments: ProductAttachment[] }>(
    () => (productId ? productLineApi.attachments(productId) : Promise.resolve({ attachments: [] })),
    { events: ["product-line"], deps: [productId] },
  );
  return { attachments: q.data?.attachments ?? [], loading: q.loading, refresh: q.refresh };
}

/** The paste log — live on `product-line` so a new import appears at once. */
export function useBatches() {
  const q = useLiveQuery<{ batches: RateBatchRow[] }>(() => productLineApi.batches(), { events: ["product-line"] });
  return { batches: q.data?.batches ?? [], loading: q.loading, refresh: q.refresh };
}
