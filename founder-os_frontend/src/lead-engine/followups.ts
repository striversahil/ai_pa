// lead-engine/followups.ts — pure follow-up helpers (thread summary + overdue).
import type { CaptureFollowup } from "./types";

/** Newest follow-up that carries a next-follow-up date drives the lead. */
export function nextFollowUpOf(followups: Array<Pick<CaptureFollowup, "nextFollowUpAt">>): string {
  for (let i = followups.length - 1; i >= 0; i -= 1) {
    const at = String(followups[i]?.nextFollowUpAt ?? "").trim();
    if (at) return at;
  }
  return "";
}

export function isFollowUpOverdue(nextFollowUpAt: string | null | undefined, now = Date.now()): boolean {
  const t = Date.parse(String(nextFollowUpAt ?? ""));
  return Number.isFinite(t) && t < now;
}

/** Latest follow-up comment preview for list rows (optional). */
export function lastFollowUpOf(followups: Array<Pick<CaptureFollowup, "createdAt">>): string {
  let best = "";
  for (const f of followups) if (String(f?.createdAt ?? "") > best) best = String(f.createdAt);
  return best;
}
