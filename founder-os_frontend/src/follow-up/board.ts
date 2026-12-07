// follow-up/board.ts — pure board model for Sales → Follow up (no I/O).
//
// Columns = the four sales regions + Unmapped, holding every `sent` estimate.
// Inside a column the stalest follow-up comes first (never commented, then the
// longest since the last note), so the column reads as a to-do list.
import type { Comment, Estimate } from "@/components/zoho/types";
import { REGIONS } from "@/telecalling/regions";

export const MAX_COMMENT_CHARS = 2000; // mirror: backend modules/estimates/follow-up-pure.ts

export interface FollowUpColumn {
  id: string;
  label: string;
  name: string;
  items: Estimate[];
  total: number;
  stale: number;
}

/** Comment time in ms. mirror: founder-os_backend/src/shared/sync-core/zoho-comments.js#commentTsMs
 *  (dateFormatted "DD/MM/YYYY hh:mm AM" IST, else `date`). */
export function commentTime(c: Comment): number | null {
  const m = String(c.dateFormatted ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (m) {
    let h = parseInt(m[4], 10);
    if (m[6].toUpperCase() === "PM" && h !== 12) h += 12;
    if (m[6].toUpperCase() === "AM" && h === 12) h = 0;
    const t = Date.parse(`${m[3]}-${m[2]}-${m[1]}T${String(h).padStart(2, "0")}:${m[5]}:00+05:30`);
    if (!Number.isNaN(t)) return t;
  }
  const t = c.date ? Date.parse(String(c.date)) : NaN;
  return Number.isNaN(t) ? null : t;
}

/** Thread newest-first (id breaks ties, like the backend). */
export function sortedThread(e: Estimate): Comment[] {
  return [...(e.comments ?? [])].sort((a, b) => {
    const ta = commentTime(a) ?? -1;
    const tb = commentTime(b) ?? -1;
    if (ta !== tb) return tb - ta;
    return String(b.commentId).localeCompare(String(a.commentId));
  });
}

export function lastCommentAt(e: Estimate): number | null {
  const first = sortedThread(e)[0];
  return first ? commentTime(first) : null;
}

/** Whole days since the last note (null = never commented). */
export function daysSinceNote(e: Estimate, now = Date.now()): number | null {
  const t = lastCommentAt(e);
  return t === null ? null : Math.max(0, Math.floor((now - t) / 86_400_000));
}

/** Overdue for a follow-up: never noted, or quiet for 3+ days. */
export const STALE_AFTER_DAYS = 3;
export function isStale(e: Estimate, now = Date.now()): boolean {
  const d = daysSinceNote(e, now);
  return d === null || d >= STALE_AFTER_DAYS;
}

function matches(e: Estimate, q: string): boolean {
  if (!q) return true;
  const hay = [e.estimateNumber, e.customerName, e.contactName, e.location, e.leadOf, e.classification?.salesAgent]
    .map((v) => String(v ?? "").toLowerCase()).join(" ");
  return hay.includes(q);
}

export function buildColumns(estimates: Estimate[], query = "", now = Date.now()): FollowUpColumn[] {
  const q = query.trim().toLowerCase();
  const sent = estimates.filter((e) => String(e.status).toLowerCase() === "sent" && matches(e, q));
  const defs = [...REGIONS.map((r) => ({ id: r.id as string, label: r.id as string, name: r.name })), { id: "", label: "Unmapped", name: "No region yet" }];
  const known = new Set(REGIONS.map((r) => r.id as string));
  return defs.map((d) => {
    const items = sent
      .filter((e) => {
        const region = String((e as any).region ?? "");
        return d.id ? region === d.id : !known.has(region);
      })
      .sort((a, b) => (lastCommentAt(a) ?? -1) - (lastCommentAt(b) ?? -1));
    return {
      ...d,
      items,
      total: items.reduce((s, e) => s + (Number(e.total) || 0), 0),
      stale: items.filter((e) => isStale(e, now)).length,
    };
  });
}

/** Optimistic echo of a just-typed note (swapped for server truth on refresh). */
export function tempComment(estimateId: string, text: string, author: string, now = new Date()): Comment {
  const ist = new Date(now.getTime() + 5.5 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  const h = ist.getUTCHours();
  return {
    commentId: `tmp-${now.getTime()}`,
    estimateId,
    description: text,
    commentedBy: author,
    date: ist.toISOString().slice(0, 10),
    dateDescription: "follow-up",
    dateFormatted: `${p(ist.getUTCDate())}/${p(ist.getUTCMonth() + 1)}/${ist.getUTCFullYear()} ${p(h % 12 || 12)}:${p(ist.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`,
  };
}
