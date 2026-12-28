// core-quote/api.ts — Sales → Quotation worker calls (the only fetches for
// this domain; components never fetch). Routes: worker/routes/core-quotes*.ts.
import type { CrmOrder } from "@/crm/types";
import type { CoreQuote, CoreQuoteItem, QuoteAttachment, QuoteComment, QuoteDetail, QuoteTemplate, ReadyEnquiry } from "./types";

export const QUOTE_EVENTS = ["core-quotes", "enquiries"];

async function req<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String((body as any)?.error ?? `request failed (${res.status})`)), { status: res.status, body });
  return body as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });

export interface QuoteFacets {
  statusCounts: Record<string, number>;
  regionCounts: Record<string, number>;
  orgCounts: Record<string, number>;
  segmentCounts: Record<string, number>;
  openCount: number;
  openValue: number;
  stale: number;
}
export interface QuotePage {
  rows: CoreQuote[]; total: number; page: number; limit: number; totalPages: number;
  facets: QuoteFacets;
}

export function fetchQuotes(opts: {
  status?: string[]; q?: string; page?: number; limit?: number;
  region?: string; org?: string; segment?: string;
  /** Inclusive IST day window on the quote's created day. */
  from?: string; to?: string;
} = {}): Promise<QuotePage> {
  const p = new URLSearchParams();
  if (opts.status?.length) p.set("status", opts.status.join(","));
  if (opts.q) p.set("q", opts.q);
  if (opts.region) p.set("region", opts.region);
  if (opts.org) p.set("org", opts.org);
  if (opts.segment) p.set("segment", opts.segment);
  if (opts.from) p.set("from", opts.from);
  if (opts.to) p.set("to", opts.to);
  p.set("page", String(opts.page ?? 1));
  p.set("limit", String(opts.limit ?? 100));
  return req(`/api/core-quotes?${p}`);
}

/** The sales order a quote owns, exactly as the dispatch floor holds it (the
 *  same rows the floor prints), so a legacy quote renders the real document. */
export const fetchQuoteOrder = (soId: string) =>
  req<{ order: CrmOrder }>(`/api/crm/orders/${encodeURIComponent(soId)}`);

export interface QuoteAuditRow {
  id: string;
  eventType: string;
  action: string;
  actorName: string;
  note: string | null;
  fromValue: string | null;
  toValue: string | null;
  createdAt: string;
  day: string;
}

export const fetchQuote = (id: string) => req<QuoteDetail>(`/api/core-quotes/${encodeURIComponent(id)}`);
export const fetchQuoteAudit = (id: string) =>
  req<{ rows: QuoteAuditRow[] }>(`/api/core-quotes/${encodeURIComponent(id)}/audit`);
export const fetchReady = () => req<{ enquiries: ReadyEnquiry[] }>("/api/core-quotes/ready");
export const fetchPrefill = (enquiryId: string) =>
  req<{ enquiry: ReadyEnquiry; ready: boolean; live: { id: string; quoteNo: string; status: string } | null; items: CoreQuoteItem[]; template: QuoteTemplate }>(
    `/api/core-quotes/prefill/${encodeURIComponent(enquiryId)}`,
  );
export const createQuote = (enquiryId: string, items?: CoreQuoteItem[]) => req<{ quote: CoreQuote }>("/api/core-quotes", json("POST", { enquiryId, items }));
/** Clone an existing quote as a NEW draft (client + lines prefilled, prices editable). */
export const cloneQuote = (id: string) => req<{ quote: CoreQuote }>(`/api/core-quotes/${encodeURIComponent(id)}/clone`, json("POST", {}));
export type QuoteHeaderPatch = Partial<Pick<CoreQuote,
  "clientName" | "contactName" | "contactEmail" | "contactPhone" | "shipAddress" | "billingAddress" |
  "customerId" | "notes" | "terms" | "txDiscountMode" | "txDiscountKind" | "txDiscountValue" |
  "shippingCharge" | "shippingGstPct" | "roundOff"
>>;
export const saveQuote = (id: string, patch: QuoteHeaderPatch & { items?: CoreQuoteItem[] }) =>
  req<QuoteDetail>(`/api/core-quotes/${encodeURIComponent(id)}`, json("PATCH", patch));
export const addQuoteNote = (id: string, text: string) => req<{ comment: QuoteComment }>(`/api/core-quotes/${encodeURIComponent(id)}/comments`, json("POST", { text }));
/** Accept carries the mandatory sales → dispatch context: note + reference and
 *  the nested Transport & Delivery category + method (remarks optional). */
export interface DispatchContext {
  note?: string;
  refNo?: string;
  category?: string;
  method?: string;
  remarks?: string;
}
export const quoteAction = (id: string, action: "issue" | "send" | "accept" | "decline", reason = "", dispatch?: DispatchContext) =>
  req<{ quote: CoreQuote; so?: { soId: string; soNumber: string; replay: boolean } }>(
    `/api/core-quotes/${encodeURIComponent(id)}/${action}`,
    json("POST", {
      reason,
      ...(dispatch ? {
        dispatchNote: dispatch.note ?? "",
        dispatchRefNo: dispatch.refNo ?? "",
        dispatchCategory: dispatch.category ?? "",
        dispatchMethod: dispatch.method ?? "",
        dispatchRemarks: dispatch.remarks ?? "",
      } : {}),
    }),
  );

export interface QuoteAttachmentUpload { key: string; name: string; mime: string; size: number }
export async function uploadQuoteAttachment(quoteId: string, file: File, kind = "other"): Promise<{ attachment: QuoteAttachment }> {
  const form = new FormData();
  form.append("file", file);
  form.append("kind", kind);
  return req<{ attachment: QuoteAttachment }>(`/api/core-quotes/${encodeURIComponent(quoteId)}/attachments`, { method: "POST", body: form });
}
export async function deleteQuoteAttachment(quoteId: string, attachmentId: string): Promise<{ attachments: QuoteAttachment[] }> {
  return req<{ attachments: QuoteAttachment[] }>(`/api/core-quotes/attachments/${encodeURIComponent(attachmentId)}`, { method: "DELETE" });
}

export const fetchTemplate = (org = "") =>
  req<{ template: QuoteTemplate }>(`/api/core-quotes/template${org ? `?org=${encodeURIComponent(org)}` : ""}`);
export const saveTemplate = (template: QuoteTemplate, org = "") =>
  req<{ template: QuoteTemplate }>(`/api/core-quotes/template${org ? `?org=${encodeURIComponent(org)}` : ""}`, json("PUT", { template }));

export interface TemplateAsset { url: string; name: string; size: number; type: string }
export async function uploadTemplateAsset(file: File): Promise<TemplateAsset> {
  const body = new FormData();
  body.append("file", file);
  return req<TemplateAsset>("/api/core-quotes/template/assets", { method: "POST", body });
}

