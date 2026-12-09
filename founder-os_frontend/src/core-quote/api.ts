// core-quote/api.ts — Sales → Quotation worker calls (the only fetches for
// this domain; components never fetch). Routes: worker/routes/core-quotes*.ts.
import type { CoreQuote, CoreQuoteItem, QuoteComment, QuoteDetail, QuoteTemplate, ReadyEnquiry, ZohoEstimateLine } from "./types";

export const QUOTE_EVENTS = ["core-quotes", "estimates", "enquiries"];

async function req<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String((body as any)?.error ?? `request failed (${res.status})`)), { status: res.status, body });
  return body as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });

export interface QuotePage { rows: CoreQuote[]; total: number; page: number; limit: number; totalPages: number }

export function fetchQuotes(opts: { status?: string[]; q?: string; page?: number; limit?: number } = {}): Promise<QuotePage> {
  const p = new URLSearchParams();
  if (opts.status?.length) p.set("status", opts.status.join(","));
  if (opts.q) p.set("q", opts.q);
  p.set("page", String(opts.page ?? 1));
  p.set("limit", String(opts.limit ?? 100));
  return req(`/api/core-quotes?${p}`);
}

export const fetchQuote = (id: string) => req<QuoteDetail>(`/api/core-quotes/${encodeURIComponent(id)}`);
export const fetchReady = () => req<{ enquiries: ReadyEnquiry[] }>("/api/core-quotes/ready");
export const fetchPrefill = (enquiryId: string) =>
  req<{ enquiry: ReadyEnquiry; ready: boolean; live: { id: string; quoteNo: string; status: string } | null; items: CoreQuoteItem[]; template: QuoteTemplate }>(
    `/api/core-quotes/prefill/${encodeURIComponent(enquiryId)}`,
  );
export const createQuote = (enquiryId: string, items?: CoreQuoteItem[]) => req<{ quote: CoreQuote }>("/api/core-quotes", json("POST", { enquiryId, items }));
export const saveQuote = (id: string, patch: Partial<Pick<CoreQuote, "clientName" | "contactName" | "contactEmail" | "contactPhone" | "shipAddress">> & { items?: CoreQuoteItem[] }) =>
  req<QuoteDetail>(`/api/core-quotes/${encodeURIComponent(id)}`, json("PATCH", patch));
export const addQuoteNote = (id: string, text: string) => req<{ comment: QuoteComment; mirrored: boolean }>(`/api/core-quotes/${encodeURIComponent(id)}/comments`, json("POST", { text }));
export const quoteAction = (id: string, action: "issue" | "send" | "accept" | "decline", reason = "") =>
  req<{ quote: CoreQuote; so?: { soId: string; soNumber: string; replay: boolean } }>(`/api/core-quotes/${encodeURIComponent(id)}/${action}`, json("POST", { reason }));

export const fetchTemplate = () => req<{ template: QuoteTemplate }>("/api/core-quotes/template");
export const saveTemplate = (template: QuoteTemplate) => req<{ template: QuoteTemplate }>("/api/core-quotes/template", json("PUT", { template }));

export interface TemplateAsset { url: string; name: string; size: number; type: string }
export async function uploadTemplateAsset(file: File): Promise<TemplateAsset> {
  const body = new FormData();
  body.append("file", file);
  return req<TemplateAsset>("/api/core-quotes/template/assets", { method: "POST", body });
}

export interface QuoteNumberingDay { day: string; counter: number; next: number; today: Array<{ id: string; quoteNo: string; serial: number }> }
export const fetchQuoteNumbering = () => req<QuoteNumberingDay>("/api/core-quotes/numbering");
export const setNextQuoteNumber = (next: number) => req<{ next: number }>("/api/core-quotes/numbering", json("PUT", { next }));
export const rebaseQuoteNumbers = (start: number) => req<{ next: number; renumbered: number }>("/api/core-quotes/numbering/rebase", json("POST", { start }));

export const fetchZohoLines = (estimateId: string) =>
  req<{ detail: { items: ZohoEstimateLine[]; subTotal: number; total: number; currency: string; fetchedAt: string } | null }>(`/api/core-quotes/zoho/${encodeURIComponent(estimateId)}`);
