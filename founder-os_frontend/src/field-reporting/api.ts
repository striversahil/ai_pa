// api.ts — Worker field-reporting calls. Reads and writes emit live events
// through the Worker; the inbox refetches from the event bus.
//
// Phone-native intake only: the Field Logger phone files visits straight
// into drafts, so there is no source-configuration surface here (it was
// removed with the external form-source path). Review/confirm/discard,
// attachments and region-scoped CSV export are all the inbox needs.
import type {
  CustomerChoice, FieldReportCapabilities, FieldReportDraft, FieldVisitAttachment,
  PromotionPreview,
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
  region?: string; from?: string; to?: string; page?: number; limit?: number;
} = {}): Promise<DraftList> {
  const q = new URLSearchParams();
  if (params.status) q.set("status", params.status);
  if (params.staffId) q.set("staffId", params.staffId);
  if (params.sourceId) q.set("sourceId", params.sourceId);
  if (params.q) q.set("q", params.q);
  if (params.region) q.set("region", params.region);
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

export async function fetchDraftAttachments(draftId: string): Promise<FieldVisitAttachment[]> {
  const body = await req(`/api/field-reporting/drafts/${encodeURIComponent(draftId)}/attachments`);
  return body.attachments ?? [];
}

export function attachmentUrl(draftId: string, attachmentId: string, download = false): string {
  const base = `/api/field-reporting/drafts/${encodeURIComponent(draftId)}/attachments/${encodeURIComponent(attachmentId)}`;
  return download ? `${base}?download=1` : base;
}

export async function downloadFieldReportCsv(params: {
  region?: string; status?: string; staffId?: string; from?: string; to?: string;
}): Promise<{ count: number; filename: string }> {
  const q = new URLSearchParams();
  if (params.region) q.set("region", params.region);
  if (params.status) q.set("status", params.status);
  if (params.staffId) q.set("staffId", params.staffId);
  if (params.from) q.set("from", params.from);
  if (params.to) q.set("to", params.to);
  const res = await fetch(`/api/field-reporting/export.csv?${q.toString()}`, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(String((body as any)?.error ?? `Export failed (${res.status})`));
  }
  const blob = await res.blob();
  const disposition = res.headers.get("content-disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match?.[1] || `field-reports-${params.region || "all"}.csv`;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { count: Number(res.headers.get("x-report-count") || 0), filename };
}
