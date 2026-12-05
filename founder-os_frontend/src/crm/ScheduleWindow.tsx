"use client";

// ScheduleWindow — the dispatch floor's floating schedule calendar.
//
// Mounted ONLY from "Today's Dispatches" (CrmDashboard) and only while open.
// Non-modal by design: no backdrop, nothing else closes, and only one overlay
// can be open at a time (opening the order panel closes this first). It rides
// the shared ui/MonthCalendar (never a second calendar component) and reads
// GET /api/crm/schedule through useCrmSchedule — the window always renders the
// WHOLE window the server grouped, so it can never show a partial month.
//
// Drag is session-only: the header moves the card, position is clamped to the
// viewport, and nothing is persisted. Esc / × close and focus returns to the
// trigger, like every overlay.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, X } from "lucide-react";
import MonthCalendar, { type CalendarDayMark, type CalendarLegendItem } from "@/components/ui/MonthCalendar";
import { Skeleton } from "@/components/ui";
import { addDays, istToday, useCrmSchedule } from "@/crm/hooks";
import { fmtDayLong, monthGrid, monthLabel, monthOf } from "@/lib/calendar";
import type { CrmOrder, ScheduleEntry } from "@/crm/types";

const cls = (parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

/** Group the flat server entries by IST day (stable order preserved). */
function groupByDay(entries: ScheduleEntry[]): Map<string, ScheduleEntry[]> {
  const out = new Map<string, ScheduleEntry[]>();
  for (const e of entries) {
    const rows = out.get(e.date);
    if (rows) rows.push(e);
    else out.set(e.date, [e]);
  }
  return out;
}

export default function ScheduleWindow({ onClose, onOpen }: {
  onClose: () => void;
  onOpen: (order: CrmOrder) => void;
}) {
  const today = useMemo(() => istToday(), []);
  const [month, setMonth] = useState<string>(() => monthOf(istToday()));
  const [selDay, setSelDay] = useState<string | null>(() => istToday());
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const dragRef = useRef<{ id: number; dx: number; dy: number; w: number; h: number } | null>(null);

  const grid = useMemo(() => monthGrid(month), [month]);
  const cells = useMemo(() => grid.flat(), [grid]);
  const firstCell = cells[0];
  const lastCell = cells[cells.length - 1];
  const from = firstCell && firstCell.date > today ? firstCell.date : today;
  const to = lastCell?.date ?? today;
  const { data, loading, refreshing, error, refresh } = useCrmSchedule(from, to);

  const entries = useMemo(() => data?.entries ?? [], [data]);
  const byDay = useMemo(() => groupByDay(entries), [entries]);
  const ordersById = useMemo(() => {
    const m = new Map<string, CrmOrder>();
    for (const o of data?.orders ?? []) m.set(o.id, o);
    return m;
  }, [data]);

  const weekEnd = useMemo(() => addDays(today, 7), [today]);
  const days = useMemo(() => {
    const out = new Map<string, CalendarDayMark>();
    for (const [date, rows] of byDay) {
      out.set(date, { count: rows.length, tone: date <= weekEnd ? "week" : "later" });
    }
    return out;
  }, [byDay, weekEnd]);

  const monthStat = useMemo(() => {
    let lines = 0;
    const orders = new Set<string>();
    for (const [date, rows] of byDay) {
      if (!date.startsWith(month)) continue;
      lines += rows.length;
      for (const r of rows) orders.add(r.orderId);
    }
    return { lines, orders: orders.size };
  }, [byDay, month]);

  const monthNote = loading && !data
    ? "loading…"
    : monthStat.lines === 0
      ? "nothing scheduled this month"
      : monthStat.lines + " line" + (monthStat.lines === 1 ? "" : "s") + " · " + monthStat.orders + " SO" + (monthStat.orders === 1 ? "" : "s");

  const legend: CalendarLegendItem[] = [
    { label: "This week", swatch: "week" },
    { label: "Later", swatch: "later" },
  ];

  const describeDay = (date: string) => {
    const rows = byDay.get(date) ?? [];
    if (!rows.length) return fmtDayLong(date) + " — no scheduled dispatches";
    const orders = new Set(rows.map((r) => r.orderId)).size;
    return fmtDayLong(date) + " — " + rows.length + " scheduled line" + (rows.length === 1 ? "" : "s") + " · " + orders + " SO" + (orders === 1 ? "" : "s");
  };

  // Esc closes; focus lands on ×; the trigger gets focus back on unmount.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      try { prev?.focus?.(); } catch { /* trigger gone (tab switch) */ }
    };
  }, []);

  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    dragRef.current = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height };
    setPos({ x: r.left, y: r.top });
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    const maxX = Math.max(8, window.innerWidth - d.w - 8);
    const maxY = Math.max(8, window.innerHeight - Math.min(d.h, 160) - 8);
    setPos({
      x: Math.min(Math.max(8, e.clientX - d.dx), maxX),
      y: Math.min(Math.max(8, e.clientY - d.dy), maxY),
    });
  };
  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(d.id); } catch { /* already released */ }
  };

  const goMonth = (next: string) => { setMonth(next); setSelDay(null); };

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-modal="false"
      aria-label="Schedule calendar"
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      className={cls([
        "fixed z-40 flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] shadow-2xl",
        pos
          ? "w-[min(380px,calc(100vw-1rem))]"
          : "inset-x-4 bottom-4 w-auto sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[380px]",
      ])}
    >
      <header
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="flex shrink-0 cursor-grab touch-none select-none items-center gap-2 border-b border-zinc-100 px-3 py-2.5 active:cursor-grabbing dark:border-zinc-800"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
          <CalendarDays className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-bold text-zinc-900 dark:text-white">Schedule calendar</p>
          <p className="truncate text-[10px] text-zinc-500">
            Scheduled dispatches · next days{refreshing ? " · refreshing…" : ""}
          </p>
        </div>
        <div className="flex-1" />
        <button
          ref={closeRef}
          onClick={onClose}
          aria-label="Close the schedule calendar"
          title="Close (Esc)"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {error ? (
          <div className="space-y-2 px-3 py-6 text-center">
            <p className="text-xs font-bold text-[var(--color-danger)]">Could not load the schedule</p>
            <p className="text-[11px] text-zinc-500">{error instanceof Error ? error.message : String(error)}</p>
            <button
              onClick={refresh}
              className="rounded-lg border border-zinc-300 px-3 py-1.5 text-[11px] font-bold text-zinc-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-300 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : (
          <MonthCalendar
            month={month}
            onMonth={goMonth}
            today={today}
            minMonth={monthOf(today)}
            selectedDay={selDay}
            onSelectDay={setSelDay}
            days={days}
            monthNote={monthNote}
            legend={legend}
            describeDay={describeDay}
            emptyHint="Hover or tap a day to see what is scheduled."
            outerClass="flex flex-col rounded-xl border-0 bg-transparent shadow-none"
            panelClass="h-[168px] shrink-0 overflow-y-auto border-t border-zinc-100 px-3 py-2 dark:border-zinc-800"
            renderDayPanel={(day) => {
              if (loading && !data) {
                return (
                  <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-1/2" />
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                  </div>
                );
              }
              const rows = byDay.get(day) ?? [];
              return (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-bold text-zinc-900 dark:text-white">{fmtDayLong(day)}</p>
                    <span className="text-[11px] text-zinc-500">
                      {rows.length ? rows.length + " line" + (rows.length === 1 ? "" : "s") : "nothing scheduled"}
                    </span>
                    {selDay === day && (
                      <button
                        onClick={() => setSelDay(null)}
                        className="rounded-full border border-zinc-300 px-2 py-0.5 text-[10px] font-bold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300 cursor-pointer"
                        title="Clear the day selection"
                      >
                        Clear ×
                      </button>
                    )}
                  </div>
                  {rows.map((e) => {
                    const order = ordersById.get(e.orderId);
                    return (
                      <div
                        key={e.orderId + "-" + e.itemId}
                        className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-zinc-50 px-2 py-1.5 dark:bg-zinc-900"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                            <span className="font-mono">{e.soNumber}</span>
                            {e.customerName && <span className="ml-1 font-normal text-zinc-500">· {e.customerName}</span>}
                          </p>
                          <p className="truncate text-[11px] text-zinc-600 dark:text-zinc-300">
                            {e.name} · {e.qty}{e.unit ? " " + e.unit : ""}
                          </p>
                        </div>
                        <button
                          onClick={() => { if (order) onOpen(order); }}
                          disabled={!order}
                          className="rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2 py-1 text-[10px] font-bold text-indigo-700 hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-40 dark:text-indigo-300 cursor-pointer"
                          title={order ? "Open " + e.soNumber : "Order not in this window"}
                        >
                          Open
                        </button>
                      </div>
                    );
                  })}
                  {!rows.length && <p className="text-[11px] text-zinc-500">No scheduled dispatches on this day.</p>}
                </div>
              );
            }}
          />
        )}
      </div>
    </div>
  );
}

