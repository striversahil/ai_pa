// Extracted verbatim from ProductLineDashboard.tsx by scripts/refactor/split-module.mjs.
// ProductLineDashboard.tsx re-exports everything public here, so existing imports keep working.
import type { GuideRow, RateRow } from "./types";

/* ── Design tokens live in components/ui/tokens.ts (shared with Stock). ── */
export { panel, field, label, primaryBtn, ghostBtn, dangerBtn, iconBtn } from "@/components/ui/tokens";

export async function api(path: string, method: string, body?: unknown): Promise<void> {
  const res = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { msg = String((await res.json())?.error ?? msg); } catch { /* keep */ }
    throw new Error(msg);
  }
}

export const fmtINR = (n: number | null | undefined): string =>
  n == null ? "—" : `₹${Number(n).toLocaleString("en-IN")}`;

/* ── Client-side form validation (backend re-validates; the UI must never
 *  send what it can already tell is wrong, and never surface raw DB errors) ── */
export const isHttpUrl = (s: string): boolean => /^https?:\/\/.+/i.test(s.trim());

/** Photo values the backend accepts: uploaded KV path or https URL. */
export const isPhotoValue = (s: string): boolean => {
  const t = s.trim();
  return t !== "" && (isHttpUrl(t) || t.startsWith("/api/chat/files/"));
};

export const isNum = (s: string): boolean => s.trim() !== "" && Number.isFinite(Number(s));

export const shortDate = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

/* Stable muted hue per category (dot accents, not gradients). */
export const HUES = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#a855f7", "#14b8a6", "#f97316"];

export function hueFor(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return HUES[h % HUES.length];
}

export function attrLabel(key: string, guide: GuideRow[]): string {
  const hit = guide.find((g) => g.attrKey === key);
  if (hit) return hit.question.length > 64 ? hit.question.slice(0, 64) + "…" : hit.question;
  return key.replace(/_/g, " ");
}

export function specSummary(r: RateRow): string {
  const vals = Object.values(r.attrValues ?? {});
  if (!vals.length) return r.unit || "standard spec";
  return vals.slice(0, 2).join(" · ");
}
