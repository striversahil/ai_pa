// follow-up/api.ts — Sales → Follow up worker calls (Worker-only).
//
// The board reads the SAME cached payload the Analyzer reads (/api/estimates:
// every open estimate with region, AI classification and its full comment
// thread) and keeps the `sent` rows. Comments are written in-app — Zoho
// comments are no longer synced (2026-12-07) — and the write broadcasts
// `estimates`, so the Analyzer and every open board refresh live.
import type { Comment, Estimate } from "@/components/zoho/types";

async function req(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(path, { ...init, cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String((body as any)?.error ?? `request failed (${res.status})`));
  return body;
}

export async function fetchFollowUp(): Promise<{ estimates: Estimate[]; lastCompleteSyncAt: string | null }> {
  const data = await req("/api/estimates");
  return { estimates: Array.isArray(data?.estimates) ? data.estimates : [], lastCompleteSyncAt: data?.lastCompleteSyncAt ?? null };
}

export async function addFollowUpComment(estimateId: string, text: string): Promise<{ comment: Comment }> {
  return req(`/api/estimates/${encodeURIComponent(estimateId)}/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
}
