// filters.ts — filter state, server query params and CSV for the customer master.
//
// The transformed extract is the ONLY contract: company, types, status, zone,
// state/city/pincode, primary + secondary contacts, valid emails, the four
// addresses, GSTIN and the Zoho id. Display name, owner, pipeline, estimate /
// sales-order counters and duplicate reviews are not in the file, so they are
// not filtered, sorted, exported or rendered.
//
// Filtering, search, sorting, KPI tiles and filter options run on the SERVER
// (founder paging standard 2026-11-21): this file only shapes the filter state
// into query params — mirror of
// founder-os_backend/src/modules/master-data/list-query.ts
// `parseCustomerFilters` (same param names).
import type { MasterCustomer } from "./types";

export interface MasterFilters {
  q: string;
  status: string;
  typeBase: string;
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
  state: "",
  district: "",
  hasEmail: false,
  hasPhone: false,
  hasGstin: false,
  hasPincode: false,
};

export function hasActiveFilters(f: MasterFilters): boolean {
  return (
    !!f.q || !!f.status || !!f.typeBase || !!f.state || !!f.district ||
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

const CSV_COLUMNS: Array<[string, (r: MasterCustomer) => string | number]> = [
  ["Customer ID (Zoho)", (r) => r.zohoCustomerId],
  ["Company Name", (r) => r.company],
  ["Customer Type", (r) => r.customerType],
  ["Client Types", (r) => r.customerTypes.join(" / ")],
  ["Status", (r) => r.status],
  ["Zone", (r) => r.zone],
  ["State", (r) => r.state],
  ["City", (r) => r.city],
  ["Pincode", (r) => r.pincode],
  ["Latitude", (r) => r.latitude],
  ["Longitude", (r) => r.longitude],
  ["Contact Person", (r) => r.contact],
  ["Designation", (r) => r.designation],
  ["Phones", (r) => r.phones.join(" / ")],
  ["Emails", (r) => r.emails.join(" / ")],
  ["GSTIN", (r) => r.gstin],
  ["Shipping Address", (r) => r.shippingAddress],
  ["Billing Address", (r) => r.billingAddress],
  ["Office Address", (r) => r.officeAddress],
  ["Factory Address", (r) => r.factoryAddress],
  ["Additional Contacts", (r) => r.secondaryContacts
    .map((c) => [c.name, c.designation, c.phones.join(" / ")]
      .filter(Boolean).join(" · "))
    .join(" || ")],
];

/** CSV of exactly what the filters produced — the founder's export contract. */
export function toCsv(rows: MasterCustomer[]): string {
  const escape = (v: string | number) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = CSV_COLUMNS.map(([label]) => escape(label)).join(",");
  const body = rows.map((r) => CSV_COLUMNS.map(([, pick]) => escape(pick(r))).join(","));
  return [header, ...body].join("\n");
}
