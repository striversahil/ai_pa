/**
 * api.ts — Customer master HTTP surface.
 * Mirrors founder-os_backend/src/worker/routes/master-data.ts.
 */

import type {
  CreateCustomerInput, CustomerExtraSchema, CustomerPatch, CustomerSchemaConfig, CustomerSectionDef, CustomerUnit, CustomerUnitInput, EditorEntry, ExportFieldOptions, MasterCapabilities, MasterCustomer, MasterCustomerDetail,
  MasterImportResult, MasterOutstanding, MasterSummary, DuplicateReview, TypeBaseEntry,
} from "./types";
import type { CustomerLedger } from "@/debtors-tracker/types";
import { pagedUrl } from "@/lib/paging";
import type { LocationOptions } from "./locations";

async function jsonOrThrow<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any)?.error || `Request failed (${res.status})`);
  return body as T;
}

/** Paged customer list (usePagedQuery base URL) — founder paging standard. */
export const CUSTOMERS_URL = "/api/master-data/customers";

/** Header, region tabs, KPI tiles + filter options (COUNT/GROUP BY, cached). */
export async function getMasterSummary(region: string | undefined, state: string, country = ""): Promise<MasterSummary> {
  const res = await fetch(pagedUrl("/api/master-data/summary", { region, country, state }), { cache: "no-store" });
  return jsonOrThrow<MasterSummary>(res);
}

/** State / district / city picker vocabulary (India geography catalog + live
 *  book, cached server-side). Any signed-in viewer may read it. */
export async function getLocationOptions(country: string, state: string): Promise<LocationOptions> {
  const res = await fetch(pagedUrl("/api/master-data/locations", { country, state }), { cache: "no-store" });
  return jsonOrThrow<LocationOptions>(res);
}

export interface PincodeLocation {
  pincode: string;
  state: string;
  city: string;
  regionCode: string;
  zone: string;
  latitude: number;
  longitude: number;
}

/** 6-digit pincode → default state/city/region/coordinates from the geography map. */
export async function lookupPincode(pincode: string): Promise<PincodeLocation> {
  const res = await fetch(pagedUrl("/api/master-data/locations/pincode", { pin: pincode }), { cache: "no-store" });
  return jsonOrThrow<PincodeLocation>(res);
}

/** Duplicate-review rows for one region (the review tab groups them). */
export async function getDuplicateRows(region: string): Promise<MasterCustomer[]> {
  const res = await fetch(pagedUrl("/api/master-data/duplicates", { region }), { cache: "no-store" });
  return (await jsonOrThrow<{ rows: MasterCustomer[] }>(res)).rows ?? [];
}

/** Root-only field registry for the export picker (groups, labels, defaults). */
export async function getExportFields(): Promise<ExportFieldOptions> {
  const res = await fetch("/api/master-data/export/fields", { cache: "no-store" });
  return jsonOrThrow<ExportFieldOptions>(res);
}

/** Root-only multi-format download. `fields` = the picker's selected keys;
 *  omitted = the historical default projection. Business history, call logs
 *  and receivables are never written by import; this only reads what was asked. */
export async function downloadCustomers(
  params: Record<string, string | number | undefined>,
  format: "csv" | "json" | "tsv",
  fields?: string[],
): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(pagedUrl("/api/master-data/export", {
    ...params,
    format,
    fields: fields && fields.length ? fields.join(",") : undefined,
  }), { cache: "no-store" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as any)?.error || `Export failed (${res.status})`);
  }
  const disposition = res.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return {
    blob: await res.blob(),
    filename: match?.[1] || `customer-master.${format}`,
  };
}

export async function getMasterCustomer(id: string): Promise<MasterCustomerDetail> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(id)}`, { cache: "no-store" });
  const body = await jsonOrThrow<{ customer: MasterCustomerDetail }>(res);
  return body.customer;
}

/** Live receivables row for the Business outstanding section (404/mismatch = null). */
export async function getMasterOutstanding(id: string): Promise<MasterOutstanding> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(id)}/outstanding`, { cache: "no-store" });
  return jsonOrThrow<MasterOutstanding>(res);
}

/** Master-scoped ledger so a master-only viewer can open the statement. */
export async function getMasterLedger(id: string, opts: { asOf?: string | null } = {}): Promise<CustomerLedger> {
  const qs = opts.asOf ? `?asOf=${encodeURIComponent(opts.asOf)}` : "";
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(id)}/ledger${qs}`, { cache: "no-store" });
  return jsonOrThrow<CustomerLedger>(res);
}

/** Same situation/promise store as the Debtors tracker (one source, live-synced). */
export async function saveMasterSituation(
  id: string,
  patch: { situation?: string; situationRemarks?: string; promisedDays?: number | null; promisedDate?: string | null },
): Promise<{ ok: boolean; customerKey: string }> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(id)}/situation`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  return jsonOrThrow<{ ok: boolean; customerKey: string }>(res);
}

/** Manual new client (sales-head/root) — returns the created record so the
 *  drawer can open on it immediately. */
export async function createMasterCustomer(input: CreateCustomerInput): Promise<MasterCustomerDetail> {
  const res = await fetch(CUSTOMERS_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = await jsonOrThrow<{ customer: MasterCustomerDetail }>(res);
  return body.customer;
}

export async function patchMasterCustomer(id: string, patch: CustomerPatch): Promise<MasterCustomerDetail> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  const body = await jsonOrThrow<{ customer: MasterCustomerDetail }>(res);
  return body.customer;
}

/** Address-only edit — every sales-dashboard viewer; whitelists billing + shipping. */
export async function patchMasterCustomerAddresses(
  id: string,
  patch: { shippingAddress?: string; billingAddress?: string },
): Promise<MasterCustomerDetail> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(id)}/addresses`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  const body = await jsonOrThrow<{ customer: MasterCustomerDetail }>(res);
  return body.customer;
}

/** Hard delete (managers only). Pipeline rows are refused server-side — the
 *  caller surfaces the error and suggests Inactive instead. */
export async function createCustomerUnit(customerId: string, input: CustomerUnitInput): Promise<CustomerUnit> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(customerId)}/units`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  return (await jsonOrThrow<{ unit: CustomerUnit }>(res)).unit;
}

export async function updateCustomerUnit(customerId: string, unitId: string, input: CustomerUnitInput): Promise<CustomerUnit> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(customerId)}/units/${encodeURIComponent(unitId)}`, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  return (await jsonOrThrow<{ unit: CustomerUnit }>(res)).unit;
}

export async function deleteCustomerUnit(customerId: string, unitId: string): Promise<{ id: string; name: string }> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(customerId)}/units/${encodeURIComponent(unitId)}`, {
    method: "DELETE",
  });
  return jsonOrThrow<{ id: string; name: string }>(res);
}

export async function deleteMasterCustomer(id: string): Promise<{ id: string; name: string }> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  return jsonOrThrow<{ id: string; name: string }>(res);
}

export async function setDuplicateReview(
  group: string,
  review: DuplicateReview,
): Promise<{ group: string; review: DuplicateReview; changed: number }> {
  const res = await fetch(`/api/master-data/duplicates/${encodeURIComponent(group)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ review }),
  });
  return jsonOrThrow(res);
}

export async function listEditors(): Promise<EditorEntry[]> {
  const res = await fetch("/api/master-data/editors", { cache: "no-store" });
  const body = await jsonOrThrow<{ editors: EditorEntry[] }>(res);
  return body.editors ?? [];
}

export async function setEditor(userId: string, canEdit: boolean): Promise<EditorEntry> {
  const res = await fetch(`/api/master-data/editors/${encodeURIComponent(userId)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ canEdit }),
  });
  const body = await jsonOrThrow<{ editor: EditorEntry }>(res);
  return body.editor;
}

export async function importMasterData(file: unknown): Promise<MasterImportResult> {
  const res = await fetch("/api/master-data/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(file),
  });
  return jsonOrThrow<MasterImportResult>(res);
}

export async function getCapabilities(): Promise<MasterCapabilities> {
  const res = await fetch("/api/master-data/capabilities", { cache: "no-store" });
  return jsonOrThrow<MasterCapabilities>(res);
}

/** Sales-head's allowed client-type vocabulary (view-gated; appointed editors
 *  can read it for the drawer dropdown — writes stay manager-only). */
/** Additional-information schema for a customer's types — the UNION, in the
 * customer's own type order (the drawer asks every selected family). */
export async function getExtraSchema(types: string[]): Promise<CustomerExtraSchema> {
  const res = await fetch(pagedUrl("/api/master-data/customer-schema", { types: types.join(",") }), { cache: "no-store" });
  const body = await jsonOrThrow<{ types?: string[]; sections?: CustomerSectionDef[] }>(res);
  return {
    types: Array.isArray(body.types) ? body.types : [],
    sections: Array.isArray(body.sections) ? body.sections : [],
  };
}

/** Controller config — one schema per client type (Sales Controller UI). */
export async function getTypeSchemas(): Promise<CustomerSchemaConfig> {
  const res = await fetch("/api/master-data/customer-schema", { cache: "no-store" });
  const body = await jsonOrThrow<{ types?: CustomerSchemaConfig["types"] }>(res);
  return { types: Array.isArray(body.types) ? body.types : [] };
}

/** Controller save for ONE client type (sales-head/root). */
export async function saveTypeSchema(typeKey: string, label: string, sections: CustomerSectionDef[]): Promise<CustomerSchemaConfig["types"][number]> {
  const res = await fetch("/api/master-data/customer-schema/" + encodeURIComponent(typeKey), {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ label, sections }),
  });
  const body = await jsonOrThrow<{ schema: CustomerSchemaConfig["types"][number] }>(res);
  return body.schema;
}

/** Controller delete — refused (409) while a live customer carries the type. */
export async function deleteTypeSchema(typeKey: string): Promise<{ typeKey: string }> {
  const res = await fetch("/api/master-data/customer-schema/" + encodeURIComponent(typeKey), { method: "DELETE" });
  return jsonOrThrow<{ typeKey: string }>(res);
}

/** Controller create — a new allowed client type (sales-head/root). Zero
 *  clients is fine: the type becomes pickable everywhere on the next read. */
export async function createCustomerType(name: string): Promise<{ typeKey: string }> {
  const res = await fetch("/api/master-data/customer-types", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  return jsonOrThrow<{ typeKey: string }>(res);
}

export interface DeleteTypeResult {
  typeKey: string;
  replacement: string | null;
  clientsRetyped: number;
  draftsRetyped: number;
  campaignsRetyped: number;
}

/** Controller delete — while live clients carry the type, `replaceWith`
 *  (another allowed type) is required and every carrier moves to it in the
 *  same call. The 409 carries `requiresReplacement` + `inUse` for the dialog. */
export async function deleteCustomerType(typeKey: string, replaceWith?: string): Promise<DeleteTypeResult> {
  const qs = replaceWith ? `?replaceWith=${encodeURIComponent(replaceWith)}` : "";
  const res = await fetch("/api/master-data/customer-types/" + encodeURIComponent(typeKey) + qs, { method: "DELETE" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw Object.assign(new Error((body as any)?.error || `Delete failed (${res.status})`), {
      status: res.status,
      requiresReplacement: !!(body as any)?.requiresReplacement,
      inUse: Number((body as any)?.inUse ?? 0) || 0,
    });
  }
  return res.json();
}

export async function getTypeBases(): Promise<TypeBaseEntry[]> {
  const res = await fetch("/api/master-data/type-bases", { cache: "no-store" });
  const body = await jsonOrThrow<{ bases: TypeBaseEntry[] }>(res);
  return body.bases ?? [];
}
