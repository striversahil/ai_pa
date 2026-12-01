"use client";

// hooks.ts — Stock data hooks (components never fetch).
// The catalogue is cached in KV server-side; inventory/movements ride the
// standard paged hook so page/search/filters are all server-side.
import { useMemo } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { usePagedQuery } from "@/hooks/usePagedQuery";
import { stockApi } from "./api";
import type { MovementQuery, StockItemQuery, StockLine, StockMovement } from "./types";

export function useStockOverview() {
  return useLiveQuery(() => stockApi.overview(), { events: ["stock"], deps: [] });
}

export function useStockCatalog() {
  // Products/specs change from the Product Line workspace, not from stock writes.
  return useLiveQuery(() => stockApi.catalog(), { events: ["product-line"], deps: [] });
}

export function useStockLocations() {
  return useLiveQuery(() => stockApi.locations(), { events: ["stock"], deps: [] });
}

export function useStockItem(id: string | null) {
  return useLiveQuery(() => (id ? stockApi.item(id) : Promise.resolve(null)), {
    events: ["stock"], deps: [id], clearOnError: true,
  });
}

/** Server-paged inventory; the caller must memoize `filters`. */
export function useStockItems(filters: StockItemQuery, enabled = true) {
  const specKey = (filters.spec ?? []).join("\u0000");
  const serverFilters = useMemo(() => ({
    category: filters.category,
    product: filters.product,
    status: filters.status,
    sort: filters.sort,
    incomplete: filters.incomplete,
    inactive: filters.inactive,
    location: filters.location,
    spec: specKey ? specKey.split("\u0000") : undefined,
  }), [filters.category, filters.product, filters.status, filters.sort, filters.incomplete, filters.inactive, filters.location, specKey]);
  return usePagedQuery<StockLine>("/stock/items", { events: ["stock"], filters: serverFilters, enabled, limit: 50 });
}

/** Server-paged movement ledger. */
export function useStockMovements(filters: MovementQuery, enabled = true) {
  return usePagedQuery<StockMovement>("/stock/movements", { events: ["stock"], filters: { ...filters }, enabled, limit: 50 });
}
