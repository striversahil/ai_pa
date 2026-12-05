"use client";

// PaymentCalendar — the Payments adapter over the shared ui/MonthCalendar.
//
// The month grid, hover preview and tone pills live in @/components/ui/
// MonthCalendar (extracted 2026-12-04 for the CRM dispatch floor). This file
// keeps ONLY the payments facts: which days carry a due count, the backdated
// strip, the statement-day dot, the per-day bill list and Mark paid. The DOM is
// identical to the pre-extraction calendar.
import React, { useMemo, useState } from "react";
import type { PaymentDueRow } from "./PaymentDues";
import MonthCalendar, { type CalendarDayMark, type CalendarLegendItem } from "@/components/ui/MonthCalendar";
import {
  awaitingStatement,
  carriedOverdue,
  countdownText,
  dayLabel,
  daySeverity,
  duesByDay,
  fmtDay,
  fmtDayLong,
  inr,
  istToday,
  monthLabel,
  monthOf,
  statementsByDay,
  sumAmount,
} from "./payment-calendar";

const BADGE: Record<string, string> = {
  week: "bg-amber-500 text-amber-950",
  overdue: "bg-rose-600 text-white",
  later: "bg-zinc-500 text-white",
};

const DOT: Record<string, string> = {
  overdue: "bg-rose-500",
  week: "bg-amber-500",
  later: "bg-zinc-400",
};

export default function PaymentCalendar({ dues, selectedDay, onSelectDay, onPay }: {
  dues: PaymentDueRow[];
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
  onPay: (row: PaymentDueRow) => void;
}) {
  const today = useMemo(() => istToday(), []);
  const [month, setMonth] = useState<string>(() => monthOf(istToday()));

  const byDay = useMemo(() => duesByDay(dues), [dues]);
  const statements = useMemo(() => statementsByDay(dues), [dues]);
  const backdated = useMemo(() => carriedOverdue(dues, month + "-01"), [dues, month]);

  const marks = useMemo(() => {
    const out = new Map<string, CalendarDayMark>();
    for (const [date, rows] of byDay) {
      out.set(date, { count: rows.length, tone: daySeverity(rows, today, date) });
    }
    for (const [date] of statements) {
      const prev = out.get(date);
      out.set(date, { count: prev?.count ?? 0, tone: prev?.tone ?? "none", dot: true });
    }
    return out;
  }, [byDay, statements, today]);

  const monthTotals = useMemo(() => {
    let count = 0, total = 0, overdue = 0;
    for (const [date, rows] of byDay) {
      if (!date.startsWith(month)) continue;
      count += rows.length;
      total += sumAmount(rows);
      overdue += rows.filter((r) => r.bucket === "overdue").length;
    }
    return { count, total, overdue };
  }, [byDay, month]);

  const legend: CalendarLegendItem[] = [
    { label: "Overdue", swatch: "overdue" },
    { label: "This week", swatch: "week" },
    { label: "Later", swatch: "later" },
    { label: "Statement", swatch: "statement" },
  ];

  const monthNote =
    monthTotals.count === 0
      ? "nothing due this month"
      : monthTotals.count + " due" +
        (monthTotals.total > 0 ? " · " + inr(monthTotals.total) : "") +
        (monthTotals.overdue ? " · " + monthTotals.overdue + " overdue" : "");

  const describeDay = (date: string) => dayLabel(date, byDay.get(date) ?? [], statements.get(date) ?? [], today);

  return (
    <MonthCalendar
      month={month}
      onMonth={setMonth}
      today={today}
      selectedDay={selectedDay}
      onSelectDay={onSelectDay}
      days={marks}
      monthNote={monthNote}
      legend={legend}
      describeDay={describeDay}
      emptyHint="Hover or tap a day to see what is due."
      aboveGrid={backdated.length > 0 ? (
        <div className="shrink-0 space-y-1 border-b border-zinc-100 bg-rose-500/5 px-3 py-2 dark:border-zinc-800">
          <p className="text-[10px] font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400">
            ⚠ Still unpaid from earlier
          </p>
          {/* A narrow rail can't fit chips side by side without cutting one off,
              so these are full-width rows that truncate cleanly. */}
          {backdated.slice(0, 3).map((r) => (
            <button
              key={r.templateId + "-" + r.dueDate + "-" + (r.logId ?? "proj")}
              onClick={() => setMonth(monthOf(r.dueDate))}
              title={r.title + (r.biller ? " · " + r.biller : "") + " · " + (r.amount === null ? "amount TBD" : inr(r.amount)) + " · was due " + fmtDayLong(r.dueDate) + " (" + r.daysOverdue + "d ago) — click to open that month"}
              className="flex w-full items-center gap-1.5 rounded-lg border border-rose-500/30 bg-white px-2 py-1 text-left text-[10px] font-bold text-rose-700 hover:bg-rose-500/10 dark:bg-zinc-900 dark:text-rose-300 cursor-pointer"
            >
              <span className="shrink-0 font-mono">{fmtDay(r.dueDate)}</span>
              <span className="min-w-0 flex-1 truncate">{r.title}</span>
              <span className="shrink-0 font-mono text-rose-600/80 dark:text-rose-400/80">
                {r.amount === null ? "TBD" : inr(r.amount)}
              </span>
            </button>
          ))}
          {backdated.length > 3 && (
            <button
              onClick={() => setMonth(monthOf(backdated[3].dueDate))}
              className="text-[10px] font-semibold text-rose-600/80 hover:underline dark:text-rose-400/80 cursor-pointer"
              title={"Jump to " + monthLabel(monthOf(backdated[3].dueDate))}
            >
              +{backdated.length - 3} more from earlier months
            </button>
          )}
        </div>
      ) : undefined}
      renderDayPanel={(panelDay) => {
        const panelRows = byDay.get(panelDay) ?? [];
        const panelStatements = statements.get(panelDay) ?? [];
        return (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-bold text-zinc-900 dark:text-white">{fmtDayLong(panelDay)}</p>
              <span className="text-[11px] text-zinc-500">
                {panelRows.length
                  ? panelRows.length + " payment" + (panelRows.length === 1 ? "" : "s") + (sumAmount(panelRows) > 0 ? " · " + inr(sumAmount(panelRows)) : "")
                  : "no payments due"}
              </span>
              {selectedDay === panelDay && (
                <button
                  onClick={() => onSelectDay(null)}
                  className="rounded-full border border-zinc-300 px-2 py-0.5 text-[10px] font-bold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300 cursor-pointer"
                  title="Clear the day filter"
                >
                  Clear filter ×
                </button>
              )}
            </div>
            {panelRows.map((r) => (
              <div
                key={r.templateId + "-" + r.dueDate + "-" + (r.logId ?? "proj")}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-zinc-50 px-2 py-1.5 dark:bg-zinc-900"
              >
                <span className={"h-2 w-2 shrink-0 rounded-full " + (DOT[r.bucket] ?? DOT.later)} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                  {r.title}
                  {r.biller && r.biller !== r.title && (
                    <span className="ml-1 font-normal text-zinc-500">· {r.biller}</span>
                  )}
                </span>
                <span className={"text-[10px] font-bold " + (r.bucket === "overdue" ? "text-rose-600 dark:text-rose-400" : r.bucket === "week" ? "text-amber-700 dark:text-amber-300" : "text-zinc-500")}>
                  {countdownText(r)}
                </span>
                <span className="font-mono text-xs font-bold text-zinc-900 dark:text-white">
                  {r.amount === null || awaitingStatement(r, today) ? "Amount TBD" : inr(r.amount)}
                </span>
                <button
                  onClick={() => onPay(r)}
                  className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-500 cursor-pointer"
                >
                  Mark paid
                </button>
              </div>
            ))}
            {panelStatements.map((s) => (
              <div
                key={"stmt-" + s.templateId + "-" + s.dueDate}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/5 px-2 py-1.5"
                title={"Statement date — the card amount is known from " + fmtDayLong(s.statementDate ?? s.dueDate) + "; bill due " + fmtDayLong(s.dueDate)}
              >
                <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-300">💳 Statement date</span>
                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
                  {s.title}
                  {s.biller && s.biller !== s.title && <span className="ml-1 font-normal text-zinc-500">· {s.biller}</span>}
                </span>
              </div>
            ))}
            {!panelRows.length && !panelStatements.length && (
              <p className="text-[11px] text-zinc-500">Nothing scheduled on this day.</p>
            )}
          </div>
        );
      }}
    />
  );
}
