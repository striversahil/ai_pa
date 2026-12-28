// lead-engine/api.ts — Lead Engine capture pipeline HTTP surface (the ONLY
// place that spells /api/leads/capture; components use hooks below).
import type { CaptureCounts, CaptureFollowup, CaptureFollowupAttachment, CaptureLead, CaptureStage } from "./types";

export const LEAD_EVENTS = ["leads"];

async function req<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String((body as any)?.error ?? `request failed (${res.status})`)), { status: res.status, body });
  return body as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });

export interface CapturePage {
  leads: CaptureLead[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  scope: string;
}

export const fetchCaptureLeads = (opts: { stage?: string; q?: string; page?: number; limit?: number } = {}) => {
  const p = new URLSearchParams();
  if (opts.stage) p.set("stage", opts.stage);
  if (opts.q) p.set("q", opts.q);
  p.set("page", String(opts.page ?? 1));
  p.set("limit", String(opts.limit ?? 50));
  return req<CapturePage>(`/api/leads/capture?${p}`);
};

export const fetchCaptureCounts = () => req<CaptureCounts>("/api/leads/capture/counts");

export interface NewLeadInput {
  sourceName?: string;
  sourceRaw?: string;
  /** The exact unstructured language the lead came in. */
  rawText?: string;
  clientCompany?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  location?: string;
  productText?: string;
  qtyText?: string;
  specText?: string;
  expectedRateAmount?: number | null;
  note?: string;
}

export const createCaptureLead = (input: NewLeadInput) =>
  req<{ ok: boolean; id: string }>("/api/leads/capture", json("POST", input));

export const updateCaptureLead = (id: string, patch: Partial<NewLeadInput>) =>
  req<{ ok: boolean }>(`/api/leads/capture/${encodeURIComponent(id)}`, json("PATCH", patch));

export const unqualifyCaptureLead = (id: string, remark: string) =>
  req<{ ok: boolean }>(`/api/leads/capture/${encodeURIComponent(id)}/unqualify`, json("POST", { remark }));

export const linkCaptureLead = (id: string, enquiryId: string) =>
  req<{ ok: boolean }>(`/api/leads/capture/${encodeURIComponent(id)}/link`, json("POST", { enquiryId }));

export const fetchLeadFollowups = (leadId: string) =>
  req<{ followups: CaptureFollowup[] }>(`/api/leads/capture/${encodeURIComponent(leadId)}/followups`);

export interface AddFollowupInput {
  text: string;
  nextFollowUpAt?: string;
  attachments?: CaptureFollowupAttachment[];
}

export const addLeadFollowup = (leadId: string, input: AddFollowupInput) =>
  req<{ ok: boolean; followup: CaptureFollowup; mirrored?: number }>(
    `/api/leads/capture/${encodeURIComponent(leadId)}/followups`,
    json("POST", input),
  );

export interface CaptureByEnquiry {
  id: string;
  leadNo: string;
  stage: CaptureStage | "";
  rawText: string;
}

export const fetchCaptureByEnquiry = (enquiryId: string) =>
  req<{ lead: CaptureByEnquiry | null }>(`/api/leads/capture/by-enquiry/${encodeURIComponent(enquiryId)}`);

export interface EnquiryHit {
  id: string;
  label: string;
  sub: string;
}

export async function searchEnquiries(q: string): Promise<EnquiryHit[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const body = await req<any>(`/api/enquiries?${new URLSearchParams({ q: term, limit: "20" })}`);
  const rows: any[] = Array.isArray(body?.enquiries) ? body.enquiries : Array.isArray(body?.rows) ? body.rows : [];
  return rows.slice(0, 20).map((e: any) => ({
    id: String(e?.id ?? ""),
    label: String(e?.enquiryNumber ?? e?.dailyNo ?? e?.id ?? "").trim() || "Enquiry",
    sub: [e?.clientCompany, e?.title].filter(Boolean).join(" · "),
  })).filter((h) => h.id);
}
