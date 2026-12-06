// filters.ts — filter state and server query params for the customer master.
//
// The transformed extract is the ONLY contract: company, types, status, zone,
// country/state/city/pincode, primary + secondary contacts, valid emails, the four
// addresses, GSTIN and the Zoho id. Display name, owner, pipeline, estimate /
// sales-order counters and duplicate reviews are not in the file, so they are
// not filtered, sorted, exported or rendered.
//
// Filtering, search, sorting, KPI tiles and filter options run on the SERVER
// (founder paging standard 2026-11-21): this file only shapes the filter state
// into query params — mirror of
// founder-os_backend/src/modules/master-data/list-query.ts
// `parseCustomerFilters` (same param names).
export interface MasterFilters {
  q: string;
  status: string;
  typeBase: string;
  /** Country opens first; state options stay empty until it is chosen. */
  country: string;
  state: string;
  /** City value from the transformed `location.district`; options narrow to the state. */
  district: string;
  hasEmail: boolean;
  hasPhone: boolean;
  hasGstin: boolean;
  hasPincode: boolean;
}

export const EMPTY_FILTERS: MasterFilters = {
  q: "",
  status: "",
  typeBase: "",
  country: "",
  state: "",
  district: "",
  hasEmail: false,
  hasPhone: false,
  hasGstin: false,
  hasPincode: false,
};

export function hasActiveFilters(f: MasterFilters): boolean {
  return (
    !!f.q || !!f.status || !!f.typeBase || !!f.country || !!f.state || !!f.district ||
    f.hasEmail || f.hasPhone || f.hasGstin || f.hasPincode
  );
}

/** Server sort keys the list query knows. */
export type SortKey = "name" | "city" | "type" | "status";

export interface SortState {
  key: SortKey;
  dir: "asc" | "desc";
}

export const DEFAULT_SORT: SortState = { key: "name", dir: "asc" };

/** Filters + sort → server query params (search `q` rides the paged hook). */
export function filterParams(
  f: MasterFilters,
  sort: SortState = DEFAULT_SORT,
): Record<string, string | undefined> {
  const flag = (b: boolean) => (b ? "1" : undefined);
  return {
    status: f.status,
    typeBase: f.typeBase,
    country: f.country,
    state: f.state,
    district: f.district,
    hasEmail: flag(f.hasEmail),
    hasPhone: flag(f.hasPhone),
    hasGstin: flag(f.hasGstin),
    hasPincode: flag(f.hasPincode),
    sort: sort.key,
    dir: sort.dir,
  };
}
