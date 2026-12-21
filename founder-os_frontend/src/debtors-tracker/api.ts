/**
 * Debtors Tracker — dashboard mutations (row editor + corrections).
 * Mirrors the worker routes in
 * founder-os_backend/src/worker/routes/debtors-tracker.ts (accounts scope).
 * `ZipPlan` mirrors `ZipMatchPlan` in
 * founder-os_backend/src/automations/debtors-tracker/attachments.ts — keep
 * the shapes identical (matching is FY + trailing number).
 */

import type { CustomerLedger, CustomerRemark, DebtorsTrackerPayload } from "./types";

/** Fields the row editor may set (must match INVOICE_EDITABLE_FIELDS). */
export const INVOICE_EDITABLE_FIELDS = [
  "contactName", "contactPhone", "contactMail", "lastCallDate", "callStatus",
  "paymentStatus", "remarks", "accountStatus", "mis", "accountsRemarks",
  "employee", "state", "region", "ledgerLink",
] as const;

/** Sales (`debtors-tracker` scope) may only edit the follow-up subset. */
export const FOLLOW_UP_FIELDS = [
  "lastCallDate", "callStatus", "paymentStatus", "remarks",
] as const;

/** Any tracker viewer edits follow-up fields plus the customer-wide region.
 *  Mirrors `TRACKER_EDITABLE_FIELDS` in imports-parts/pure.ts. */
export const TRACKER_EDITABLE_FIELDS = [...FOLLOW_UP_FIELDS, "region"] as const;

export type InvoiceEditableField = (typeof INVOICE_EDITABLE_FIELDS)[number];

export type InvoicePatch = Partial<Record<InvoiceEditableField, string | null>>;

export type CustomerContactPatch = {
  phone?: string;
  email?: string;
  region?: string;
  notes?: string;
  whatsappOptIn?: boolean;
};

async function request(url: string, init: RequestInit): Promise<void> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
}

export type ImportKind = "debtors" | "collections";

/**
 * Import report (worker `DebtorImportReport` / `CollectionImportReport`).
 * Mirrors founder-os_backend/src/automations/debtors-tracker/types-parts/types.ts.
 */
export interface ImportReport {
  parsed: number;
  created: number;
  updated: number;
  rebooked?: number;
  restored?: number;
  conflicts?: { invoiceNo: string; customerName: string; existingCustomerName: string; reason: string }[];
  pdfsRelinked?: number;
  skippedLines?: number;
  skipped?: string[];
  duplicated?: number;
  merged?: number;
  matchedByInvoice?: number;
  matchedByCustomer?: number;
  advances?: number;
  unmatched?: number;
  /** Slice state: the client resumes at `cursor` until `done`. */
  cursor?: number;
  total?: number;
  done?: boolean;
}

/**
 * One BOUNDED slice of a paste. The worker applies at most ~1,500 rows per
 * call and answers `{done, cursor}`; re-POSTing the same text with the returned
 * cursor finishes the rest. Every write is an idempotent upsert, so retrying a
 * slice is always safe (a 1,000-row paste used to be one ~2,000-query request
 * that the edge killed with a bare 503 and a half-applied sheet).
 */
export async function importChunk(kind: ImportKind, text: string, cursor: number): Promise<ImportReport> {
  const res = await fetch(`/api/debtors-tracker/import/${kind}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, cursor }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Import failed (${res.status})`);
  return (body?.report ?? {}) as ImportReport;
}

/** Full live dashboard payload (same endpoint the screen uses).
 *  `asOf`/`from` request a point-in-time snapshot (read-only historical view);
 *  `perfFrom`/`perfTo` pick the inclusive collection-performance period. */
export async function getDebtorsTrackerData(opts: {
  asOf?: string | null;
  from?: string | null;
  perfFrom?: string | null;
  perfTo?: string | null;
} = {}): Promise<DebtorsTrackerPayload> {
  const query = new URLSearchParams();
  if (opts.asOf) query.set("asOf", opts.asOf);
  if (opts.from) query.set("from", opts.from);
  if (opts.perfFrom) query.set("perfFrom", opts.perfFrom);
  if (opts.perfTo) query.set("perfTo", opts.perfTo);
  const qs = query.toString();
  const res = await fetch(`/api/debtors-tracker/data${qs ? `?${qs}` : ""}`, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<DebtorsTrackerPayload>;
}

export async function patchInvoice(id: string, patch: InvoicePatch): Promise<void> {
  await request(`/api/debtors-tracker/invoices/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export async function deleteInvoice(id: string): Promise<void> {
  await request(`/api/debtors-tracker/invoices/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function deleteCollection(id: string): Promise<void> {
  await request(`/api/debtors-tracker/collections/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

/** Invoice PDF attachment (manual): single PDF per invoice row. */
export interface InvoicePdf {
  id: string;
  fileName: string;
  url: string;
  source: string;
  uploadedBy: string;
  createdAt: string;
}

export async function uploadInvoicePdf(invoiceId: string, file: File): Promise<InvoicePdf> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`/api/debtors-tracker/invoices/${encodeURIComponent(invoiceId)}/attachment`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Upload failed (${res.status})`);
  }
  const body = (await res.json().catch(() => ({}))) as { attachment?: InvoicePdf };
  if (!body?.attachment?.id) throw new Error("Upload response was invalid");
  return body.attachment;
}

export async function deleteInvoiceAttachment(attachmentId: string): Promise<void> {
  await request(`/api/debtors-tracker/attachments/${encodeURIComponent(attachmentId)}`, {
    method: "DELETE",
  });
}

export interface ZipPlan {
  matched: { invoiceId: string; invoiceNo: string; customerName: string; fileName: string }[];
  ambiguous: { fileName: string; trailing: string; fileFy: string; candidates: { invoiceId: string; invoiceNo: string; invoiceFy: string; customerName: string }[] }[];
  unmapped: { fileName: string; trailing: string; fileFy: string; note: string }[];
  skippedAlreadyAttached: number;
}

/** Bulk-zip step 1: send unzipped PDF filenames, get the match plan. */
export async function planZipFiles(fileNames: string[]): Promise<ZipPlan> {
  const res = await fetch(`/api/debtors-tracker/invoices/plan-zip`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files: fileNames }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Plan failed (${res.status})`);
  }
  return res.json() as Promise<ZipPlan>;
}

/** Fresh start: wipes both ledgers (invoices + collections) + reminders. */
export async function resetDebtorsTracker(): Promise<void> {
  await request(`/api/debtors-tracker/data`, { method: "DELETE" });
}

/** Any tracker viewer may set phone/email/notes/region; accounts also set opt-in. */
export async function saveCustomerContact(customerKey: string, patch: CustomerContactPatch): Promise<void> {
  await request(`/api/debtors-tracker/customers/contact`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerKey, ...patch }),
  });
}

export type CustomerSituationPatch = {
  situation?: string;
  situationRemarks?: string;
  /** Required when situation = PROMISED_TO_PAY (0 = today, max 365). */
  promisedDays?: number | null;
  /** Alternative to promisedDays; must be today or later. */
  promisedDate?: string | null;
};

/** Sales or accounts: set the customer's situation + promised-to-pay date. */
export async function saveCustomerSituation(customerKey: string, patch: CustomerSituationPatch): Promise<void> {
  await request(`/api/debtors-tracker/customers/situation`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerKey, ...patch }),
  });
}

/** Dated CRM remark history, newest first. */
export async function listCustomerRemarks(customerKey: string): Promise<CustomerRemark[]> {
  const res = await fetch(`/api/debtors-tracker/customers/${encodeURIComponent(customerKey)}/remarks`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  const body = (await res.json().catch(() => ({}))) as { remarks?: CustomerRemark[] };
  return Array.isArray(body?.remarks) ? body.remarks : [];
}

/** Append one dated remark; mirrors the latest onto the customer preview. */
export async function addCustomerRemark(
  customerKey: string,
  remark: string,
  customerName = "",
): Promise<CustomerRemark> {
  const res = await fetch(`/api/debtors-tracker/customers/${encodeURIComponent(customerKey)}/remarks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ remark, customerName }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  const body = (await res.json().catch(() => ({}))) as { remark?: CustomerRemark };
  if (!body?.remark?.id) throw new Error("Remark response was invalid");
  return body.remark;
}

/** Accounts only: soft-delete a wrong history entry. */
export async function deleteCustomerRemark(customerKey: string, remarkId: string): Promise<void> {
  await request(
    `/api/debtors-tracker/customers/${encodeURIComponent(customerKey)}/remarks/${encodeURIComponent(remarkId)}`,
    { method: "DELETE" },
  );
}

/** TEMPORARY (2026-11-13): accounts-only Top pin. Drop with migration 0140. */
export async function addTopPick(customerKey: string): Promise<void> {
  await request(`/api/debtors-tracker/top-picks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerKey }),
  });
}

/** TEMPORARY (2026-11-13): accounts-only Top unpin. Drop with migration 0140. */
export async function removeTopPick(customerKey: string): Promise<void> {
  await request(`/api/debtors-tracker/top-picks/${encodeURIComponent(customerKey)}`, {
    method: "DELETE",
  });
}

/** TEMPORARY (2026-11-13): accounts-only shared Top-N size. Drop with migration 0140. */
export async function saveTopN(topN: number): Promise<number> {
  const res = await fetch(`/api/debtors-tracker/top-config`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topN }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  const body = (await res.json().catch(() => ({}))) as { topN?: unknown };
  const n = Number(body?.topN);
  if (!Number.isFinite(n)) throw new Error("Top-N response was invalid");
  return n;
}

/** Accounts only: log today's reminder dry-run previews. */
export async function runReminderDryRun(): Promise<void> {
  await request(`/api/debtors-tracker/reminders/run`, { method: "POST" });
}

/** Complete statement for one customer (sales or accounts).
 *  `asOf` rebuilds the statement at that date (same rules as the payload). */
export async function getCustomerLedger(
  customerKey: string,
  opts: { asOf?: string | null } = {},
): Promise<CustomerLedger> {
  const qs = opts.asOf ? `?asOf=${encodeURIComponent(opts.asOf)}` : "";
  const res = await fetch(`/api/debtors-tracker/customers/${encodeURIComponent(customerKey)}/ledger${qs}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<CustomerLedger>;
}

/**
 * Log one receivables CSV download (the dashboard's Download as CSV button).
 * Returns the new GLOBAL export count, which is stamped into the CSV "Count"
 * column — inclusive of this download, so the first ever file shows 1.
 * INSERT-only server-side (DebtorsExportEvent), so concurrent clicks cannot
 * lose an increment.
 */
export async function recordReceivablesExport(rowCount: number): Promise<{ count: number }> {
  const res = await fetch(`/api/debtors-tracker/exports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rowCount }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  const body = (await res.json().catch(() => ({}))) as { count?: unknown };
  const count = Number(body?.count);
  if (!Number.isFinite(count)) throw new Error("Export counter response was invalid");
  return { count };
}

/** ── Region map (Sales Customer Master → R1–R4) ────────────────────────── */

export type RegionMatchKind =
  | "exact" | "stripped" | "compact" | "phone" | "email" | "fuzzy"
  | "suggested" | "ambiguous" | "unmatched" | "international";

export interface RegionCandidate {
  id: string;
  name: string;
  region: string;
  zone: string;
  score: number;
}

export interface RegionReviewRow {
  customerKey: string;
  customerName: string;
  phone: string;
  email: string;
  region: string;
  regionSource: "" | "master" | "sheet" | "manual";
  regionMatchKind: RegionMatchKind | "";
  regionScore: number;
  masterCustomerId: string;
  masterName: string;
  candidates: RegionCandidate[];
}

export interface RegionMapCounts {
  total: number;
  mapped: number;
  suggested: number;
  ambiguous: number;
  unmatched: number;
  international: number;
  manual: number;
  sheet: number;
  blank: number;
  byRegion: Record<string, number>;
}

export interface RemapChange {
  customerKey: string;
  customerName: string;
  before: string;
  after: string;
  kind: RegionMatchKind;
  score: number;
  masterName: string;
}

export interface RemapReport {
  dryRun: boolean;
  total: number;
  scanned: number;
  skippedManual: number;
  confident: number;
  suggested: number;
  ambiguous: number;
  unmatched: number;
  international: number;
  regionChanged: number;
  provenanceUpdated: number;
  byRegion: Record<string, number>;
  changes: RemapChange[];
}

export interface RegionMapPage {
  rows: RegionReviewRow[];
  total: number;
  totalPages: number;
  page: number;
  limit: number;
  counts: RegionMapCounts;
}

/** Any tracker viewer: one page of the region review list + the counters. */
export async function getRegionMap(opts: {
  page?: number; limit?: number; q?: string; status?: string;
} = {}): Promise<RegionMapPage> {
  const params = new URLSearchParams();
  if (opts.page) params.set("page", String(opts.page));
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.q) params.set("q", opts.q);
  if (opts.status) params.set("status", opts.status);
  const qs = params.toString();
  const res = await fetch(`/api/debtors-tracker/customers/regions${qs ? `?${qs}` : ""}`, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<RegionMapPage>;
}

/** Any tracker viewer: dry-run (default) or apply the master → region remap. */
export async function remapDebtorRegions(opts: { dryRun?: boolean; includeManual?: boolean } = {}): Promise<RemapReport> {
  const res = await fetch(`/api/debtors-tracker/customers/regions/remap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dryRun: opts.dryRun !== false, includeManual: !!opts.includeManual }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  const body = (await res.json().catch(() => ({}))) as { report?: RemapReport };
  if (!body?.report) throw new Error("Remap response was invalid");
  return body.report;
}

