// customer-records/log.ts — the Customer Master audit trail (core_log rows).
// Mirrors founder-os_backend/src/shared/core-log.ts#LogRow and the route
// GET /api/master-data/customers/:id/log (worker/routes/customer-log.ts).

export interface LogRow {
  id: string;
  domain: string;
  entityType: string;
  entityId: string;
  refId: string | null;
  refLabel: string;
  action: string;
  eventType?: string;
  actorId: string;
  actorName: string;
  note: string | null;
  fromValue: string | null;
  toValue: string | null;
  qty: number | null;
  day: string;
  changes: Record<string, unknown>;
  createdAt: string;
}

export async function fetchCustomerLog(id: string): Promise<LogRow[]> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(id)}/log?limit=100`, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any)?.error || `Request failed (${res.status})`);
  return ((body as any).rows ?? []) as LogRow[];
}

export const ACTION_LABELS: Record<string, string> = {
  "customer-create": "Client created",
  "customer-edit": "Record edited",
  "customer-delete": "Client deleted",
  "field-report-update": "Updated from a field report",
  "field-report-create": "Created from a field report",
  "change-requested": "Change requested",
  "change-approved": "Change approved",
  "change-rejected": "Change rejected",
  "history-append": "Business history updated",
  "region-derived": "Region updated",
  "client-type-changed": "Client type changed",
};

export const FIELD_LABELS: Record<string, string> = {
  displayName: "Display name", companyName: "Company name", contactPerson: "Contact person",
  designation: "Designation", phones: "Phones", emails: "E-mails", gstin: "GSTIN", pincode: "Pincode",
  zone: "Zone", shippingAddress: "Shipping address",
  billingAddress: "Billing address", officeAddress: "Office address", factoryAddress: "Factory address",
  latitude: "Latitude", longitude: "Longitude", secondaryContacts: "Additional contacts", notes: "Notes",
  status: "Client status", region: "Region", subArea: "Sub-area", state: "State", country: "Country",
  district: "District", customerType: "Client type", customerTypes: "Client types",
  segment: "Category", typeBase: "Client type", oldRegion: "Region (before)", newRegion: "Region (after)",
  estimateNumber: "Estimate", customerName: "Client", oldClient: "Client (before)", newClient: "Client (after)",
  customerTypeBase: "Primary type", customerTypeTag: "Type tag", extra: "Additional information",
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[-_]/g, " ");
}

/** Catalogue event labels (shared/audit-catalog.ts) — the single client trail
 *  mixes domains now (client edits, calls, field visits), so the row is labelled
 *  by its eventType with the legacy action as the fallback. */
export const EVENT_LABELS: Record<string, string> = {
  "customer.created": "Client created",
  "customer.updated": "Record edited",
  "customer.imported": "Clients imported",
  "customer.deleted": "Client deleted",
  "customer.change_requested": "Change requested",
  "customer.business_history.updated": "Business history updated",
  "customer.client_type_changed": "Client type changed",
  "customer.region_updated": "Region updated",
  "customer.type_category_changed": "Client category mapped",
  "customer.segment_changed": "Consumer / reseller updated",
  "estimate.client_linked": "Estimate linked to client",
  "sales.region_district_sequence_updated": "District sequence saved",
  "call.logged": "Call logged",
  "call.dispositioned": "Call dispositioned",
  "fieldvisit.received": "Field visit received",
  "fieldvisit.reviewed": "Field visit reviewed",
  "fieldvisit.confirmed": "Field visit confirmed",
  "fieldvisit.discarded": "Field visit discarded",
};

export function eventLabel(row: LogRow): string {
  const key = String(row.eventType || "");
  return EVENT_LABELS[key] || actionLabel(row.action);
}

export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key;
}

/** One stored value → a short readable string (arrays/JSON flattened). */
export function showValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  let val: unknown = v;
  if (typeof v === "string" && /^[[{]/.test(v.trim())) {
    try { val = JSON.parse(v); } catch { val = v; }
  }
  if (Array.isArray(val)) {
    const parts = val.map((x) => (x && typeof x === "object" ? Object.values(x as object).flat().filter(Boolean).join(" ") : String(x)));
    return parts.filter(Boolean).join(", ") || "—";
  }
  if (val && typeof val === "object") return `${Object.keys(val as object).length} answer(s)`;
  const s = String(val);
  return s.length > 140 ? s.slice(0, 140) + "…" : s;
}

/** Field-level diffs of one row (before/after maps written since 0218). */
export function rowDiffs(row: LogRow): { key: string; before: string; after: string | null }[] {
  const fields = Array.isArray(row.changes.fields) ? (row.changes.fields as string[]) : [];
  const before = (row.changes.before ?? {}) as Record<string, unknown>;
  const after = (row.changes.after ?? null) as Record<string, unknown> | null;
  return fields.map((key) => ({
    key,
    before: showValue(before[key]),
    after: after ? showValue(after[key]) : null,
  }));
}
