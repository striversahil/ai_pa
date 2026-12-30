"use client";

// usePagedQuery — the ONE data hook for a paged list screen.
// Founder standard (2026-11-21): page numbers, 50 rows, search over the whole
// table on the server, COUNT totals, and live writes show a "N new changes"
// banner instead of reloading under the user. Pair with <Pager> and
// <ChangesBanner> from @/components/ui.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api/client";
import { useLiveEvent, useLiveQuery, type LiveEvent } from "@/hooks/useLiveData";
import { PAGE_SIZE, pagedUrl, type Paged } from "@/lib/paging";

const SEARCH_DEBOUNCE_MS = 300;
/** Our own save broadcasts a live event too; don't count it as "new". */
const SELF_WRITE_QUIET_MS = 4000;

export interface UsePagedQueryOptions {
  /** Live event types that mean this list changed (counted for the banner). */
  events: string[];
  /** Extra server filters; changing one jumps back to page 1. */
  /** A `string[]` value is repeated as its own query param (e.g. `spec=`). */
  filters?: Record<string, string | number | string[] | undefined | null>;
  limit?: number;
  /** Seed the server search on mount (e.g. a provider-scoped view). */
  initialQ?: string;
  /** false = don't fetch yet (e.g. tab not open). */
  enabled?: boolean;
}

/** What a paged list component receives as a prop. */
export type PagedQuery<T> = ReturnType<typeof usePagedQuery<T>>;

/** `R` = the full response when the endpoint adds fields beside the page
 *  (e.g. dispatch's `viewer`); read them from `data`. */
export function usePagedQuery<T, R extends Paged<T> = Paged<T>>(base: string, opts: UsePagedQueryOptions) {
  const { events, filters = {}, limit = PAGE_SIZE, initialQ = "", enabled = true } = opts;
  const seed = initialQ.trim();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState(seed);
  const [debouncedQ, setDebouncedQ] = useState(seed);
  const [changes, setChanges] = useState(0);
  const quietUntil = useRef(0);

  useEffect(() => {
    // Match the server's 200-char bound before the value reaches the URL, so a
    // huge paste can never build a giant request or stall the tab.
    const t = setTimeout(() => setDebouncedQ(q.trim().slice(0, 200)), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [q]);

  // New search or filter → back to page 1 (derived during render, no effect).
  const resetKey = `${debouncedQ}|${JSON.stringify(filters)}`;
  const [lastResetKey, setLastResetKey] = useState(resetKey);
  if (lastResetKey !== resetKey) {
    setLastResetKey(resetKey);
    setPage(1);
  }

  const url = pagedUrl(base, { ...filters, page, limit, q: debouncedQ });
  const query = useLiveQuery<R | null>(
    () => (enabled ? api.get<R>(url) : Promise.resolve(null)),
    { events: () => false, deps: [url, enabled] },
  );

  useLiveEvent((e: LiveEvent) => {
    if (!enabled || !events.includes(e.type)) return;
    if (Date.now() < quietUntil.current) return;
    setChanges((n) => n + 1);
  });

  /** Reload the current page now (after our own save, or from the banner). */
  const refresh = useCallback(() => {
    quietUntil.current = Date.now() + SELF_WRITE_QUIET_MS;
    setChanges(0);
    query.refresh();
  }, [query]);

  const data = query.data;
  return {
    data: data ?? null,
    rows: data?.rows ?? [],
    total: data?.total ?? 0,
    totalPages: data?.totalPages ?? 1,
    page,
    limit,
    setPage,
    q,
    /** Debounced search actually sent to the server (for neighbour queries). */
    appliedQ: debouncedQ,
    setQ,
    loading: query.loading,
    refreshing: query.refreshing,
    error: query.error,
    hasData: data != null,
    changes,
    refresh,
  };
}
