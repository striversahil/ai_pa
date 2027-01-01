// crm/api.ts — dispatch-floor + Sales → Dispatch API surface.
//
// Every call is a thin wrapper: the server owns all transitions and returns
// the refreshed order, so the UI never has to guess the resulting lifecycle.
// The viewer (region + write flags) is resolved SERVER-side from the session;
// the client only echoes it back for rendering.
import { api } from "@/api/client";
import type { Paged } from "@/lib/paging";
import type { QuoteTemplate } from "@/core-quote/types";
import type { CashEntry, CashImportResult, CashSummary, CrmOrder, CrmSummary, CrmViewerMeta, ScheduleWindow, View } from "./types";

/** Paged tab list (usePagedQuery base URL) — founder paging standard
 *  2026-11-21. "dispatch-floor" always returns every row on page 1. */
export const ORDERS_URL = "/crm/orders";

export interface ListResponse extends Paged<CrmOrder> {
  view: View;
  /** The region filter the server actually applied ('all' when none). */
  region?: string;
  /** The business-unit filter the server actually applied ('all' when none). */
  org?: string;
  viewer?: CrmViewerMeta;
}

export interface SummaryResponse {
  counts: CrmSummary;
  region?: string;
  org?: string;
  view?: View;
  bucket?: string;
  viewer?: CrmViewerMeta;
}

export interface CashResponse {
  entries: CashEntry[];
  summary: CashSummary;
}

/** The "Edit Details" write payload — the whole sales-order document in one
 *  save. Absent arrays mean "nothing changed there"; an absent header keys
 *  keeps the stored value. */
export interface SaveDetailsPayload {
  qtyChanges?: Array<{ itemId: string; qty: number }>;
  nameChanges?: Array<{ itemId: string; name: string }>;
  descriptionChanges?: Array<{ itemId: string; description: string }>;
  unitChanges?: Array<{ itemId: string; unit: string }>;
  rateChanges?: Array<{ itemId: string; rate: number }>;
  gstChanges?: Array<{ itemId: string; gstPct: number }>;
  removals?: Array<{ itemId: string }>;
  additions?: Array<{
    name: string;
    qty: number;
    unit?: string | null;
    rate?: number | null;
    description?: string | null;
    gstPct?: number | null;
    kind?: "item" | "section";
  }>;
  header?: {
    txDiscountMode?: string;
    txDiscountKind?: string;
    txDiscountValue?: number;
    shippingCharge?: number;
    shippingGstPct?: number;
    roundOff?: number;
    notes?: string;
    terms?: string;
  };
  reason: string;
}

export interface ScheduleItemInput {
  itemId: string;
  date?: string | null;
  reason?: string | null;
}

const qs = (params: Record<string, string | undefined>) => {
  const out = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return out ? `?${out}` : "";
};

export const crmApi = {
  summary: (region = "", org = "", view = "", bucket = "") =>
    api.get<SummaryResponse>(`/crm/summary${qs({ region, org, view, bucket })}`),

  /** Scheduled lines in an inclusive IST day window (YYYY-MM-DD) — the
   *  floor's floating calendar. Server-clamped to today and capped at 93 days;
   *  the window is always complete (never paged). */
  scheduleWindow: (from: string, to: string) =>
    api.get<ScheduleWindow>("/crm/schedule" + qs({ from, to })),

  /** Dispatch cash ledger — the floor's own in/out book (floor + accounts). */
  cash: () => api.get<CashResponse>("/crm/cash"),

  /** Type one entry; the ledger (running balances) comes back refreshed. */
  addCash: (body: Record<string, unknown>) =>
    api.post<CashResponse>("/crm/cash", body),

  /** Void one entry (the floor must be able to correct what it typed). */
  voidCash: (id: string) =>
    api.del<CashResponse>(`/crm/cash/${encodeURIComponent(id)}`),

  /** Book a pasted Excel expense sheet (one out/expense row per SUB TOTAL). */
  importCash: (text: string, day: string) =>
    api.post<CashImportResult>("/crm/cash/import", { text, day }),

  order: (id: string, surface?: "sales") =>
    api.get<{ order: CrmOrder; viewer?: CrmViewerMeta }>(`/crm/orders/${encodeURIComponent(id)}${qs({ surface })}`),

  /** The quote template, so the floor prints the same sheet the quote used —
   *  the ORDER's business-unit template (falls back to the shared default). */
  soTemplate: (org = "") => api.get<{ template: QuoteTemplate }>(`/crm/so-template${qs({ org })}`),

  schedule: (id: string, items: ScheduleItemInput[], soReason?: string | null) =>
    api.post<{ ok: true; lifecycle: string; order: CrmOrder }>(
      `/crm/orders/${encodeURIComponent(id)}/schedule`,
      { items, soReason: soReason ?? null },
    ),

  /** Sales agents (own region) + floor: tentative dates + delay reasons. */
  promise: (id: string, items: ScheduleItemInput[], soReason?: string | null) =>
    api.patch<{ ok: true; lifecycle: string; order: CrmOrder }>(
      `/crm/orders/${encodeURIComponent(id)}/promise`,
      { items, soReason: soReason ?? null },
    ),

  reschedule: (id: string, items: Array<{ itemId: string; date: string }>, reason: string) =>
    api.post<{ ok: true; lifecycle: string; order: CrmOrder }>(
      `/crm/orders/${encodeURIComponent(id)}/reschedule`,
      { items, reason },
    ),

  dispatch: (
    id: string,
    items: Array<{ itemId: string; qty?: number | null }>,
    proof?: { invoiceId: string | null; beforeId: string | null; afterId: string | null; transportId: string | null; courierId: string | null; packingListId: string | null } | null,
  ) =>
    api.post<{ ok: true; lifecycle: string; credited: boolean; order: CrmOrder }>(
      `/crm/orders/${encodeURIComponent(id)}/dispatch`,
      { items, proof: proof ?? null },
    ),

  /** Attach documents to a consumed dispatch proof — before/after packing
   *  photos (images) plus the transport receipt, courier receipt and packing
   *  list (photo or PDF). First write wins per slot on the server. */
  attachProofDocs: (
    id: string,
    proofId: string,
    docs: {
      beforeId?: string | null;
      afterId?: string | null;
      transportId?: string | null;
      courierId?: string | null;
      packingListId?: string | null;
    },
  ) =>
    api.post<{ ok: true; order: CrmOrder }>(
      `/crm/orders/${encodeURIComponent(id)}/proofs/${encodeURIComponent(proofId)}/documents`,
      docs,
    ),

  /** Verified GST QR details for one dispatch proof (authorised roles only). */
  proofInvoice: (id: string, proofId: string) =>
    api.get<{ invoice: import("./types").CrmInvoiceQr; file: { name: string; url: string } }>(
      `/crm/orders/${encodeURIComponent(id)}/proofs/${encodeURIComponent(proofId)}/invoice`,
    ),

  confirmSourceDeletion: (id: string) =>
    api.post<{ ok: true; soNumber: string; removed: boolean }>(
      `/crm/orders/${encodeURIComponent(id)}/confirm-source-deletion`,
    ),

  updateAddresses: (id: string, addresses: { billingAddress?: string; shippingAddress?: string }) =>
    api.put<{ ok: true; order: CrmOrder }>(
      `/crm/orders/${encodeURIComponent(id)}/addresses`,
      addresses,
    ),

  /** Edit Details: item/charge/notes changes + the mandatory reason. */
  amendItems: (id: string, payload: SaveDetailsPayload) =>
    api.put<{ ok: true; lifecycle: string; order: CrmOrder }>(
      `/crm/orders/${encodeURIComponent(id)}/details`,
      payload,
    ),

  /** Cancel the whole SO on the floor (client-confirmed). */
  cancelLocal: (id: string, reason: string) =>
    api.post<{ ok: true; lifecycle: string; order: CrmOrder }>(
      `/crm/orders/${encodeURIComponent(id)}/cancel-local`,
      { reason },
    ),

  /** Cancel pending quantities (partial SO cancel — unavailable stock). */
  cancelItems: (id: string, entries: Array<{ itemId: string; qty?: number | null }>, reason: string) =>
    api.post<{ ok: true; lifecycle: string; order: CrmOrder }>(
      `/crm/orders/${encodeURIComponent(id)}/cancel-items`,
      { entries, reason },
    ),

  /** Reverse a floor cancel (root only). */
  reopen: (id: string) =>
    api.post<{ ok: true; lifecycle: string; order: CrmOrder }>(
      `/crm/orders/${encodeURIComponent(id)}/reopen`,
      {},
    ),
};
