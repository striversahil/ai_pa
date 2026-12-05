"use client";

// MonthCalendar — the ONE month grid behind every calendar view.
//
// Extracted from components/accounts/PaymentCalendar.tsx (2026-12-04) for the
// CRM dispatch floor's schedule window. Controlled: the caller owns `month` and
// `selectedDay`; this component owns the weekday header, the Monday-first month
// grid, hover/touch preview, tone pills, the optional legend and the stable
// day-detail slot. Domain data (which days carry a mark, what the panel says) is
// received through `days`, `monthNote`, `legend`, `describeDay`, `aboveGrid` and
// `renderDayPanel`, so a view never re-implements the calendar and never fetches.
import React, { useEffect, useMemo, useState } from "react";
import { monthGrid, monthLabel, monthOf, shiftMonth, type DayCell } from "@/lib/calendar";

/** Visual weight of one day: overdue = red, this week = amber, later = grey. */
export type CalendarTone = "none" | "later" | "week" | "overdue";

/** One marked day: how many things it carries plus its coldest tone. */
export interface CalendarDayMark {
  count: number;
  tone: CalendarTone;
  /** A second, colour-coded marker (e.g. a credit-card statement day). */
  dot?: boolean;
}

/** One legend row — the swatch names the colour, never the domain meaning. */
export interface CalendarLegendItem {
  label: string;
  swatch: "overdue" | "week" | "later" | "statement";
}

const PILL: Record<CalendarTone, string> = {
  none: "border border-zinc-200/70 text-zinc-400 dark:border-zinc-800 dark:text-zinc-600",
  later:
    "border border-zinc-300/80 bg-zinc-100/70 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800/50 dark:text-zinc-300",
  week: "border border-amber-500/60 bg-amber-500/15 text-amber-800 font-bold dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-200",
  overdue:
    "border border-rose-500/60 bg-rose-500/15 text-rose-700 font-bold dark:border-rose-400/50 dark:bg-rose-500/20 dark:text-rose-200",
};

const BADGE: Record<Exclude<CalendarTone, "none">, string> = {
  week: "bg-amber-500 text-amber-950",
  overdue: "bg-rose-600 text-white",
  later: "bg-zinc-500 text-white",
};

const SWATCH: Record<CalendarLegendItem["swatch"], string> = {
  overdue: "bg-rose-500",
  week: "bg-amber-500",
  later: "bg-zinc-400",
  statement: "bg-indigo-500",
};

const DEFAULT_OUTER =
  "flex flex-col rounded-xl border border-zinc-200/80 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/40 lg:max-h-[72vh] lg:overflow-hidden";
const DEFAULT_PANEL =
  "min-h-[92px] border-t border-zinc-100 px-3 py-2 dark:border-zinc-800 lg:h-40 lg:min-h-0 lg:overflow-y-auto";
const NAV =
  "rounded-lg border border-zinc-300 px-2 py-1 text-xs font-bold text-zinc-600 hover:border-indigo-400 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 cursor-pointer";

const cls = (parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

export interface MonthCalendarProps {
  /** Visible month key (YYYY-MM) — controlled by the caller. */
  month: string;
  onMonth: (month: string) => void;
  /** IST today (YYYY-MM-DD). */
  today: string;
  /** Earliest selectable month; the back arrow disables at it. */
  minMonth?: string;
  /** Latest selectable month; the forward arrow disables at it. */
  maxMonth?: string;
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
  /** Marked days only — an absent date renders as a plain pill. */
  days: ReadonlyMap<string, CalendarDayMark>;
  /** Sub-line under the month title (counts, totals); null hides it. */
  monthNote?: React.ReactNode;
  legend?: CalendarLegendItem[];
  /** Screen-reader / tooltip text for one day. */
  describeDay: (date: string) => string;
  /** The day-detail slot — only called with a non-null day. */
  renderDayPanel: (day: string) => React.ReactNode;
  /** Optional block between the header and the grid (e.g. a backlog strip). */
  aboveGrid?: React.ReactNode;
  emptyHint?: string;
  /** Styling overrides so a host (rail vs floating window) fits without a fork. */
  outerClass?: string;
  panelClass?: string;
}

export default function MonthCalendar({
  month,
  onMonth,
  today,
  minMonth,
  maxMonth,
  selectedDay,
  onSelectDay,
  days,
  monthNote,
  legend,
  describeDay,
  renderDayPanel,
  aboveGrid,
  emptyHint,
  outerClass,
  panelClass,
}: MonthCalendarProps) {
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  // Hover-preview is a pointer-device affordance only. On touch, selecting a
  // day re-flows the page and the synthetic mouseenter that follows the tap
  // would preview whichever pill happens to land under the lifted finger —
  // so the panel would describe a different day than the one selected.
  const canHover = useMemo(
    () => typeof window !== "undefined" && !!window.matchMedia?.("(hover: hover)").matches,
    [],
  );
  const weeks = useMemo(() => monthGrid(month), [month]);
  const preview = (day: string) => { if (canHover) setHoverDay(day); };

  // A hover preview belongs to the month it was seen in — never leak it into
  // the next month after an arrow click.
  useEffect(() => { setHoverDay(null); }, [month]);

  const panelDay = hoverDay ?? selectedDay;
  const atMin = !!minMonth && month <= minMonth;
  const atMax = !!maxMonth && month >= maxMonth;

  return (
    <section className={outerClass ?? DEFAULT_OUTER}>
      {/* ── header ─────────────────────────────────────────────────────── */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-zinc-100 px-3 py-2.5 dark:border-zinc-800">
        <div className="flex items-center gap-1">
          <button
            onClick={() => onMonth(shiftMonth(month, -1))}
            disabled={atMin}
            className={NAV}
            aria-label="Previous month"
            title={atMin ? "No earlier months" : "Previous month"}
          >
            ‹
          </button>
          <button
            onClick={() => onMonth(shiftMonth(month, 1))}
            disabled={atMax}
            className={NAV}
            aria-label="Next month"
            title={atMax ? "No later months" : "Next month"}
          >
            ›
          </button>
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold text-zinc-900 dark:text-white">{monthLabel(month)}</p>
          {monthNote != null && <div className="text-[11px] text-zinc-500">{monthNote}</div>}
        </div>
        <div className="flex-1" />
        <button
          onClick={() => onMonth(monthOf(today))}
          className="rounded-lg border border-zinc-300 px-2 py-1 text-[11px] font-bold text-zinc-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-300 cursor-pointer"
          title="Jump to the current month"
        >
          Today
        </button>
        {legend && legend.length > 0 && (
          <ul className="flex w-full flex-wrap items-center gap-2 text-[10px] font-semibold text-zinc-500">
            {legend.map((item) => (
              <li key={item.label} className="flex items-center gap-1">
                <span className={cls(["h-2 w-2 rounded-full", SWATCH[item.swatch]])} aria-hidden="true" />
                {item.label}
              </li>
            ))}
          </ul>
        )}
      </div>

      {aboveGrid}

      {/* ── grid ───────────────────────────────────────────────────────── */}
      <div className="shrink-0 px-2 pb-1 pt-2" onMouseLeave={() => setHoverDay(null)}>
        <div className="grid grid-cols-7 gap-x-1">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="pb-1 text-center text-[10px] font-bold uppercase tracking-wide text-zinc-400">
              {d.slice(0, 1)}
              <span className="sr-only">{d}</span>
            </div>
          ))}
          {weeks.flat().map((cell: DayCell) => {
            const mark = days.get(cell.date);
            const count = mark?.count ?? 0;
            const tone: CalendarTone = count > 0 ? (mark?.tone ?? "none") : "none";
            const isToday = cell.date === today;
            const isSelected = cell.date === selectedDay;
            const label = describeDay(cell.date);
            return (
              <div key={cell.date} className="flex items-center justify-center p-1">
                <button
                  onClick={() => onSelectDay(isSelected ? null : cell.date)}
                  onMouseEnter={() => preview(cell.date)}
                  onFocus={() => preview(cell.date)}
                  aria-pressed={isSelected}
                  aria-label={label}
                  title={label}
                  className={cls([
                    "relative flex h-10 w-10 items-center justify-center rounded-full text-xs transition-colors sm:h-9 sm:w-9 cursor-pointer",
                    cell.inMonth ? PILL[tone] : "text-zinc-300 dark:text-zinc-700",
                    // Both markers are INSET rings: they paint inside the pill,
                    // so nothing is ever clipped by the tight grid rows and
                    // "today" always shows as a whole circle. Mutually
                    // exclusive so the two ring colours can never fight.
                    isSelected
                      ? "ring-2 ring-inset ring-indigo-600 dark:ring-indigo-400"
                      : isToday
                        ? "ring-2 ring-inset ring-zinc-400 dark:ring-zinc-500"
                        : "",
                    count > 0 ? "hover:brightness-105" : "hover:bg-zinc-100 dark:hover:bg-zinc-800/60",
                  ])}
                >
                  {cell.day}
                  {count > 0 && tone !== "none" && (
                    <span
                      className={cls([
                        "absolute -right-1 -top-1 min-w-[15px] rounded-full px-1 text-[9px] font-extrabold leading-[15px]",
                        BADGE[tone],
                      ])}
                      aria-hidden="true"
                    >
                      {count}
                    </span>
                  )}
                  {mark?.dot && (
                    <span
                      className="absolute -bottom-0.5 h-1.5 w-1.5 rounded-full bg-indigo-500 ring-1 ring-white dark:ring-zinc-900"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── day detail: hover on desktop, tap on touch ─────────────────── */}
      {/* Stable height: if the panel grew/shrank with its content, the grid
          above would shift under the pointer and hover would land on a
          different day right after a click. Fixed on desktop + inner scroll. */}
      <div className={panelClass ?? DEFAULT_PANEL}>
        {!panelDay ? (
          <p className="text-[11px] text-zinc-500">{emptyHint ?? "Hover or tap a day to see what is due."}</p>
        ) : (
          renderDayPanel(panelDay)
        )}
      </div>
    </section>
  );
}
