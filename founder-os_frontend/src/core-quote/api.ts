// core-quote/api.ts — Sales → Quotation worker calls (the only fetches for
// this domain; components never fetch). Routes: worker/routes/core-quotes*.ts.
import type { CrmOrder } from "@/crm/types";
import type { ClientSearchHit } from "@/client-link/api";
import type { EligibleDelegate, QuoteDelegationView } from "./delegation-types";
import type { CoreQuote, CoreQuoteItem, QuoteAttachment, QuoteComment, QuoteDetail, QuoteTemplate, ReadyEnquiry } from "./types";

export const QUOTE_EVENTS = ["core-quotes", "enquiries"];

async function req<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String((body as any)?.error ?? `request failed (${res.status})`)), { status: res.status, body });
  return body as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });

export interface QuoteKpis {
  open: number;
  draft: number;
  sent: number;
  accepted: number;
  declined: number;
  openValue: number;
  stale: number;
}
export interface QuoteFacets {
  statusCounts: Record<string, number>;
  regionCounts: Record<string, number>;
  orgCounts: Record<string, number>;
  segmentCounts: Record<string, number>;
  analysisCounts: Record<string, { yes: number; no: number }>;
  sentValue: number;
  kpis: QuoteKpis;
  openCount: number;
  openValue: number;
  stale: number;
}
export interface QuotePage {
  rows: CoreQuote[]; total: number; page: number; limit: number; totalPages: number;
  facets: QuoteFacets;
  delegatedToMeCount?: number;
}

/** Shared list/neighbour query params (strings match the Worker route). */
export interface QuoteQueryParams {
  status?: string | string[];
  q?: string;
  region?: string;
  org?: string;
  segment?: string;
  /** Inclusive IST day window on the quote's created day. */
  from?: string;
  to?: string;
  /** Inclusive quote-total range (₹). */
  valueMin?: number | string;
  valueMax?: number | string;
  /** Only open quotes with no note for 3+ days. */
  followUpDue?: boolean | string;
  /** 'yes' | 'no' — Sales Order linked or not. */
  hasSo?: string;
  /** 1 = current viewer's open escalated-to-me queue (server uses the session). */
  delegatedToMe?: boolean | string;
  /** Follow-up analyzer tokens: field:1 positive, field:0 reversed. */
  analysis?: string;
  /** newest | oldest | value_desc | value_asc | activity_desc | activity_asc | due */
  sort?: string;
  page?: number;
  limit?: number;
}

function quoteQuery(opts: QuoteQueryParams): URLSearchParams {
  const p = new URLSearchParams();
  if (Array.isArray(opts.status)) {
    if (opts.status.length) p.set("status", opts.status.join(","));
  } else if (opts.status) p.set("status", opts.status);
  if (opts.q) p.set("q", opts.q);
  if (opts.region) p.set("region", opts.region);
  if (opts.org) p.set("org", opts.org);
  if (opts.segment) p.set("segment", opts.segment);
  if (opts.from) p.set("from", opts.from);
  if (opts.to) p.set("to", opts.to);
  if (opts.valueMin !== undefined && opts.valueMin !== "") p.set("valueMin", String(opts.valueMin));
  if (opts.valueMax !== undefined && opts.valueMax !== "") p.set("valueMax", String(opts.valueMax));
  if (opts.followUpDue === true || opts.followUpDue === "1" || opts.followUpDue === "true") p.set("followUpDue", "1");
  if (opts.hasSo) p.set("hasSo", opts.hasSo);
  if (opts.delegatedToMe === true || opts.delegatedToMe === "1" || opts.delegatedToMe === "true") p.set("delegatedToMe", "1");
  if (opts.analysis) p.set("analysis", opts.analysis);
  if (opts.sort) p.set("sort", opts.sort);
  return p;
}

export function fetchQuotes(opts: QuoteQueryParams = {}): Promise<QuotePage> {
  const p = quoteQuery(opts);
  p.set("page", String(opts.page ?? 1));
  p.set("limit", String(opts.limit ?? 100));
  return req(`/api/core-quotes?${p}`);
}

export interface QuoteNeighbors {
  prevId: string;
  nextId: string;
  index: number;
  total: number;
}

/** Every quote matching the current filters/sort across all pages (Copy actions). */
export function fetchQuoteExport(opts: QuoteQueryParams = {}): Promise<{ rows: CoreQuote[]; total: number }> {
  const p = quoteQuery(opts);
  return req(`/api/core-quotes/export${p.toString() ? `?${p}` : ""}`);
}

/** Previous/next quote inside the same filtered + sorted list (all pages). */
export function fetchQuoteNeighbors(id: string, opts: QuoteQueryParams = {}): Promise<QuoteNeighbors> {
  const p = quoteQuery(opts);
  return req(`/api/core-quotes/${encodeURIComponent(id)}/neighbors${p.toString() ? `?${p}` : ""}`);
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
export const fetchEligibleDelegates = () =>
  req<{ delegates: EligibleDelegate[] }>("/api/core-quotes/delegates");
export const fetchDelegatedToMeCount = () =>
  req<{ count: number }>("/api/core-quotes/delegated-to-me/count");
export const fetchQuoteDelegation = (id: string) =>
  req<QuoteDelegationView>(`/api/core-quotes/${encodeURIComponent(id)}/delegation`);
export const escalateQuote = (
  id: string, body: { userId: string; remark: string; expectedVersion: number },
) => req<{ ok: true; delegation: QuoteDelegationView }>(
  `/api/core-quotes/${encodeURIComponent(id)}/escalate`, json("POST", body),
);
export const fetchQuoteAudit = (id: string) =>
  req<{ rows: QuoteAuditRow[] }>(`/api/core-quotes/${encodeURIComponent(id)}/audit`);
export const fetchReady = () => req<{ enquiries: ReadyEnquiry[] }>("/api/core-quotes/ready");
export interface QuotePrefillResponse {
  enquiry: ReadyEnquiry;
  ready: boolean;
  live: { id: string; quoteNo: string; status: string } | null;
  client: ClientSearchHit | null;
  draft: {
    customerId: string; customerUnitId?: string; customerUnitName?: string;
    region: string; clientName: string; contactName: string;
    contactEmail: string; contactPhone: string; billingAddress: string; shipAddress: string;
    notes: string; terms: string;
  };
  items: CoreQuoteItem[];
  template: QuoteTemplate;
}
export const fetchPrefill = (enquiryId: string) =>
  req<QuotePrefillResponse>(`/api/core-quotes/prefill/${encodeURIComponent(enquiryId)}`);
export const fetchQuoteClient = (customerId: string, unitId = "") =>
  req<{
    client: ClientSearchHit; clientName: string; contactName: string; contactEmail: string;
    contactPhone: string; billingAddress: string; shippingAddress: string; region: string;
    customerUnitId?: string; customerUnitName?: string;
    units?: Array<{ id: string; name: string; district: string; state: string; region: string }>;
  }>(`/api/core-quotes/client-defaults/${encodeURIComponent(customerId)}${unitId ? `?unitId=${encodeURIComponent(unitId)}` : ""}`);

/** Pick a quote client with its unit when the customer has units. Customers
 *  with units require an explicit unit choice (no company fallback region). */
export async function fetchQuoteClientChoice(customerId: string): Promise<{
  defaults: Awaited<ReturnType<typeof fetchQuoteClient>>; unitId: string;
}> {
  const first = await fetchQuoteClient(customerId);
  const units = first.units ?? [];
  if (units.length === 0) return { defaults: first, unitId: "" };
  if (units.length === 1) {
    const defaults = await fetchQuoteClient(customerId, units[0].id);
    return { defaults, unitId: units[0].id };
  }
  const labels = units.map((u, i) => `${i + 1}. ${u.name}${u.district ? ` — ${u.district}` : ""}`).join("\n");
  const answer = typeof window !== "undefined"
    ? window.prompt(`Choose the unit / location for this quotation:\n${labels}`, "1")
    : "1";
  const idx = Math.max(1, Math.min(units.length, Number(answer) || 1)) - 1;
  const chosen = units[idx];
  const defaults = await fetchQuoteClient(customerId, chosen.id);
  return { defaults, unitId: chosen.id };
}
export type QuoteDraftPatch = QuoteHeaderPatch & { items?: CoreQuoteItem[] };
export const createQuote = (enquiryId: string, draft?: QuoteDraftPatch) =>
  req<{ quote: CoreQuote }>("/api/core-quotes", json("POST", { enquiryId, ...(draft ?? {}) }));
/** Clone an existing quote as a NEW draft (client + lines prefilled, prices editable). */
export const cloneQuote = (id: string) => req<{ quote: CoreQuote }>(`/api/core-quotes/${encodeURIComponent(id)}/clone`, json("POST", {}));
export type QuoteHeaderPatch = Partial<Pick<CoreQuote,
  "clientName" | "contactName" | "contactEmail" | "contactPhone" | "shipAddress" | "billingAddress" |
  "customerId" | "customerUnitId" | "notes" | "terms" | "txDiscountMode" | "txDiscountKind" | "txDiscountValue" |
  "shippingCharge" | "shippingGstPct" | "roundOff"
>>;
export const saveQuote = (id: string, patch: QuoteDraftPatch) =>
  req<QuoteDetail>(`/api/core-quotes/${encodeURIComponent(id)}`, json("PATCH", patch));
/** Save the reviewed quotation and only then clear its open revision. */
export const returnQuoteToStage = (id: string, patch: QuoteDraftPatch) =>
  req<QuoteDetail & { enquiry: unknown }>(`/api/core-quotes/${encodeURIComponent(id)}/return-to-quote`, json("POST", patch));
export const addQuoteNote = (id: string, text: string, nextFollowUpAt = "") =>
  req<{ comment: QuoteComment }>(`/api/core-quotes/${encodeURIComponent(id)}/comments`, json("POST", { text, nextFollowUpAt }));
/** Trigger an immediate call on the agent's paired Auto Dialer phone. */
export const requestQuoteCall = (id: string) =>
  req<{ ok: true; command: { id: string; phone: string; quoteId: string }; device: string }>(
    "/api/dialer/call-now", json("POST", { quoteId: id }),
  );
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

