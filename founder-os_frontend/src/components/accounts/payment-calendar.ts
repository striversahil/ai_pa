// Pure logic behind the Payment Dues calendar + bucket pills.
//
// No React, no fetching: every helper here is a pure function of the payload the
// accounts dashboard already returns (`payments` = unresolved cycles), so the
// calendar can never disagree with the bill list about what is due when.
//
// Mirror note: the backend derives `bucket` / `daysOverdue` in
// `automations/accounts/service.ts` (toPaymentRow). This module only *reads*
// those values and groups by `dueDate` — it never re-implements the boundary.
import type { PaymentDueRow } from "./PaymentDues";
import { daysBetween, fmtDayLong } from "@/lib/calendar";
import type { DayCell } from "@/lib/calendar";
import { inr } from "@/lib/format";

// The generic month grid moved to @/lib/calendar (2026-12-04) so the CRM
// dispatch floor's schedule window mounts the SAME calendar. Re-exported here
// verbatim so every existing PaymentCalendar import keeps working.
export { istToday, fmtDayLong, daysBetween, monthOf, shiftMonth, monthLabel, monthGrid } from "@/lib/calendar";
export type { DayCell } from "@/lib/calendar";
export { inr, inrShort, fmtDay } from "@/lib/format";

/** Dues grouped by due date (YYYY-MM-DD). */
export function duesByDay(dues: PaymentDueRow[]): Map<string, PaymentDueRow[]> {
  const out = new Map<string, PaymentDueRow[]>();
  for (const d of dues) {
    if (d.bucket === "paid") continue;
    const k = d.dueDate.slice(0, 10);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(d);
  }
  for (const rows of out.values()) rows.sort((a, b) => a.title.localeCompare(b.title));
  return out;
}

/**
 * Credit-card statement dates grouped by day. The statement is when the amount
 * becomes known, so it is tracked separately from the payment due date.
 */
export function statementsByDay(dues: PaymentDueRow[]): Map<string, PaymentDueRow[]> {
  const out = new Map<string, PaymentDueRow[]>();
  for (const d of dues) {
    if (d.bucket === "paid" || !d.statementDate) continue;
    const k = d.statementDate.slice(0, 10);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(d);
  }
  return out;
}

export type DaySeverity = "none" | "later" | "week" | "overdue";

/** Worst bucket on a day — drives the pill colour (red beats amber beats grey). */
export function daySeverity(rows: PaymentDueRow[] | undefined, today: string, date?: string): DaySeverity {
  if (!rows || !rows.length) return "none";
  if (rows.some((r) => r.bucket === "overdue")) return "overdue";
  if (rows.some((r) => r.bucket === "week")) return "week";
  if (date && date < today) return "overdue";
  return "later";
}

/** Total rupee value due on a day (unknown amounts count as 0). */
export const sumAmount = (rows: PaymentDueRow[]) => rows.reduce((t, r) => t + (r.amount ?? 0), 0);

/** One-line "what this day means" — the native title / aria-label text. */
export function dayLabel(date: string, rows: PaymentDueRow[], statements: PaymentDueRow[], today: string): string {
  const bits: string[] = [];
  if (rows.length) {
    const overdue = rows.filter((r) => r.bucket === "overdue").length;
    bits.push(
      `${rows.length} payment${rows.length === 1 ? "" : "s"} due (${inr(sumAmount(rows))})` +
        (overdue ? ` · ${overdue} overdue` : ""),
    );
  } else {
    bits.push("No payments due");
  }
  if (statements.length) {
    bits.push(`statement date for ${statements.map((s) => s.title).join(", ")}`);
  }
  const delta = daysBetween(today, date);
  if (delta === 0) bits.push("today");
  else if (delta === 1) bits.push("tomorrow");
  return `${fmtDayLong(date)} — ${bits.join(" · ")}`;
}

/** Human countdown used on the day panel and in list chips. */
export function countdownText(row: PaymentDueRow): string {
  if (row.bucket === "overdue") return `Overdue ${row.daysOverdue}d`;
  if (row.daysUntil <= 0) return "Due today";
  if (row.daysUntil === 1) return "Due tomorrow";
  // Not in the 7-day reminder window yet — plain countdown, no second "Due <date>".
  return `in ${row.daysUntil}d`;
}

/**
 * Backdate log: everything still unpaid whose due date falls BEFORE the month
 * on screen. Those bills keep their original date (they are never re-dated), so
 * without this strip they would silently fall out of view once the month turns.
 */
export function carriedOverdue(dues: PaymentDueRow[], monthStart: string): PaymentDueRow[] {
  return dues
    .filter((d) => d.bucket === "overdue" && d.dueDate.slice(0, 10) < monthStart)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title));
}

/** Amount is only known once the statement lands — true while it is still ahead. */
export const awaitingStatement = (row: PaymentDueRow, today: string): boolean =>
  !!row.statementDate && row.statementDate.slice(0, 10) > today;
