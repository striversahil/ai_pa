// core-quote/analyzer.ts — the Analyzer tab's model (local quotes only).
//
// Pure: no React, no fetching. The tab reads the same `/api/core-quotes` list
// the board does and answers three questions the sales desk actually asks:
//   · how much is live right now (KPI tiles)
//   · what moved in this range (created / accepted / declined)
//   · who to call next (open quotes with the oldest last note, biggest first)
import { daysBetween, istDayOf, istToday, shiftDay } from "@/lib/calendar";
import { isOpenQuote, isStaleQuote, quoteStatusLabel } from "./queue";
import type { CoreQuote } from "./types";

export type RangePreset = "today" | "week" | "days30" | "month" | "custom";

export const PRESETS: Array<{ id: Exclude<RangePreset, "custom">; label: string }> = [
  { id: "today", label: "Today" },
  { id: "week", label: "7 days" },
  { id: "days30", label: "30 days" },
  { id: "month", label: "This month" },
];

export interface DayRange {
  from: string;
  to: string;
}

/** Inclusive IST day window for a preset (`custom` keeps the reader's dates). */
export function presetRange(preset: RangePreset, from: string, to: string, today = istToday()): DayRange {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "week":
      return { from: shiftDay(today, -6), to: today };
    case "days30":
      return { from: shiftDay(today, -29), to: today };
    case "month":
      return { from: `${today.slice(0, 8)}01`, to: today };
    default:
      return { from: from || today, to: to || today };
  }
}

const inRange = (instant: string, range: DayRange): boolean => {
  const day = istDayOf(instant);
  return !!day && day >= range.from && day <= range.to;
};

// ── KPI tiles ──────────────────────────────────────────────────────────────
export interface QuoteKpis {
  open: number;
  sent: number;
  followUpDue: number;
  accepted: number;
  declined: number;
  openValue: number;
  acceptedValue: number;
  /** accepted / (accepted + declined) in the current IST month, 0–100. */
  winRate: number;
  thisMonth: string;
}

export function quoteKpis(quotes: CoreQuote[], now = Date.now()): QuoteKpis {
  const month = istDayOf(now).slice(0, 7);
  const inMonth = (iso: string) => !!iso && istDayOf(iso).slice(0, 7) === month;
  const out: QuoteKpis = {
    open: 0, sent: 0, followUpDue: 0, accepted: 0, declined: 0,
    openValue: 0, acceptedValue: 0, winRate: 0, thisMonth: month,
  };
  for (const q of quotes) {
    const value = Number(q.total) || 0;
    if (isOpenQuote(q.status)) {
      out.open += 1;
      out.openValue += value;
      if (q.status === "sent") out.sent += 1;
      if (isStaleQuote(q.lastNoteAt, q.createdAt, now)) out.followUpDue += 1;
    }
    if (q.status === "accepted" && inMonth(q.acceptedAt || q.updatedAt)) {
      out.accepted += 1;
      out.acceptedValue += value;
    }
    if (q.status === "declined" && inMonth(q.declinedAt || q.updatedAt)) out.declined += 1;
  }
  const decided = out.accepted + out.declined;
  out.winRate = decided ? Math.round((out.accepted / decided) * 100) : 0;
  return out;
}

// ── Daily movement ─────────────────────────────────────────────────────────
export type MovementKind = "created" | "accepted" | "declined";

export interface MovementRow {
  kind: MovementKind;
  key: string;
  quoteNo: string;
  client: string;
  agent: string;
  value: number;
  day: string;
  status: string;
}

export interface QuoteMovement {
  buckets: Record<MovementKind, { count: number; value: number }>;
  rows: MovementRow[];
}

const LABEL: Record<MovementKind, string> = { created: "Created", accepted: "Accepted", declined: "Declined" };
export const movementLabel = (k: MovementKind): string => LABEL[k];

/** Newest first inside one window; a quote can appear once per event (it was
 *  created in range AND accepted in range — two different things happened). */
export function quoteMovement(quotes: CoreQuote[], range: DayRange): QuoteMovement {
  const out: QuoteMovement = {
    buckets: { created: { count: 0, value: 0 }, accepted: { count: 0, value: 0 }, declined: { count: 0, value: 0 } },
    rows: [],
  };
  const push = (kind: MovementKind, q: CoreQuote, instant: string) => {
    if (!inRange(instant, range)) return;
    const value = Number(q.total) || 0;
    out.buckets[kind].count += 1;
    out.buckets[kind].value += value;
    out.rows.push({
      kind, key: `${kind}:${q.id}`, quoteNo: q.quoteNo, client: q.clientName || "—",
      agent: q.createdBy || "—", value, day: istDayOf(instant), status: quoteStatusLabel(q),
    });
  };
  for (const q of quotes) {
    push("created", q, q.createdAt);
    if (q.status === "accepted") push("accepted", q, q.acceptedAt || q.updatedAt);
    if (q.status === "declined") push("declined", q, q.declinedAt || q.updatedAt);
  }
  out.rows.sort((a, b) => b.day.localeCompare(a.day) || b.value - a.value);
  return out;
}

// ── Calling priority ───────────────────────────────────────────────────────
export interface PriorityRow {
  quote: CoreQuote;
  value: number;
  /** Whole days since the newest note (falls back to creation). */
  daysSinceNote: number;
  stale: boolean;
  /** Sort key: staleness first, then money. */
  score: number;
}

/** Open quotes, most overdue follow-up first. Deterministic — no AI score. */
export function priorityQuotes(quotes: CoreQuote[], now = Date.now()): PriorityRow[] {
  const today = istDayOf(now);
  const rows: PriorityRow[] = [];
  for (const quote of quotes) {
    if (!isOpenQuote(quote.status)) continue;
    const note = quote.lastNoteAt || quote.createdAt;
    const day = istDayOf(note);
    const daysSinceNote = day ? Math.max(0, daysBetween(day, today)) : 0;
    const stale = isStaleQuote(quote.lastNoteAt, quote.createdAt, now);
    const value = Number(quote.total) || 0;
    rows.push({ quote, value, daysSinceNote, stale, score: (stale ? 1000 : 0) + daysSinceNote * 10 + Math.min(999, value / 1000) });
  }
  return rows.sort((a, b) => b.score - a.score || a.quote.quoteNo.localeCompare(b.quote.quoteNo));
}
