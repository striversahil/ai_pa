// api.ts — Worker field-reporting calls. Reads and writes emit live events
// through the Worker; the inbox refetches from the event bus.
import type {
  CustomerChoice, FieldReportCapabilities, FieldReportDraft, FieldReportOptions,
  FieldReportSource, FieldMapping, PromotionPreview,
} from "./types";

async function req(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(path, { ...init, cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String((body as any)?.error ?? `request failed (${res.status})`));
  return body;
}

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export interface DraftList {
  drafts: FieldReportDraft[]; total: number; page: number; limit: number;
  capabilities: FieldReportCapabilities;
}

export async function fetchDraftList(params: {
  status?: string; staffId?: string; sourceId?: string; q?: string;
  from?: string; to?: string; page?: number; limit?: number;
} = {}): Promise<DraftList> {
  const q = new URLSearchParams();
  if (params.status) q.set("status", params.status);
  if (params.staffId) q.set("staffId", params.staffId);
  if (params.sourceId) q.set("sourceId", params.sourceId);
  if (params.q) q.set("q", params.q);
  if (params.from) q.set("from", params.from);
  if (params.to) q.set("to", params.to);
  if (params.page) q.set("page", String(params.page));
  if (params.limit) q.set("limit", String(params.limit));
  return req(`/api/field-reporting/drafts?${q.toString()}`);
}

export async function fetchDraft(id: string): Promise<{ draft: FieldReportDraft; capabilities: FieldReportCapabilities }> {
  return req(`/api/field-reporting/drafts/${encodeURIComponent(id)}`);
}

export async function reviewDraft(id: string, body: Record<string, unknown>): Promise<{ draft: FieldReportDraft; capabilities: FieldReportCapabilities }> {
  return req(`/api/field-reporting/drafts/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function previewDraft(id: string, body: Record<string, unknown>): Promise<{ preview: PromotionPreview; capabilities: FieldReportCapabilities }> {
  return req(`/api/field-reporting/drafts/${encodeURIComponent(id)}/preview`, json(body));
}

export async function confirmDraft(id: string, body: Record<string, unknown>): Promise<{
  ok: boolean; draft: FieldReportDraft; customerId: string; preview: PromotionPreview;
}> {
  return req(`/api/field-reporting/drafts/${encodeURIComponent(id)}/confirm`, json(body));
}

export async function discardDraft(id: string, reason: string): Promise<void> {
  await req(`/api/field-reporting/drafts/${encodeURIComponent(id)}/discard`, json({ reason }));
}

export async function searchCustomerChoices(q: string): Promise<CustomerChoice[]> {
  const body = await req(`/api/field-reporting/customers/search?q=${encodeURIComponent(q)}`);
  return body.results ?? [];
}

export async function fetchCustomerReports(customerId: string): Promise<{
  customer: CustomerChoice | null; drafts: FieldReportDraft[];
}> {
  return req(`/api/field-reporting/customers/${encodeURIComponent(customerId)}/reports`);
}

export async function fetchStaff(): Promise<Array<{ id: string; name: string; region: string }>> {
  const body = await req("/api/field-reporting/staff");
  return body.staff ?? [];
}

export async function fetchOptions(): Promise<FieldReportOptions> {
  return req("/api/field-reporting/options");
}

export async function fetchSources(): Promise<{ sources: FieldReportSource[] }> {
  return req("/api/field-reporting/sources");
}

export interface SourceBody {
  label: string; provider: string; instanceKey: string; formId: string;
  formName: string; clientType: string; active: boolean;
  mapping: FieldMapping[]; regionOwners: Record<string, string>;
}

export async function createSource(body: SourceBody): Promise<{ source: FieldReportSource }> {
  return req("/api/field-reporting/sources", json(body));
}

export async function updateSource(id: string, body: SourceBody): Promise<{ source: FieldReportSource }> {
  return req(`/api/field-reporting/sources/${encodeURIComponent(id)}`, {
    ...json(body), method: "PUT",
  });
}

export async function pauseSource(id: string): Promise<{ source: FieldReportSource }> {
  return req(`/api/field-reporting/sources/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function providerLabel(provider: string): string {
  return provider === "tally" ? "Tally" : provider === "custom" ? "Custom webhook" : provider;
}
