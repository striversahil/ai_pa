"use client";

import type { AdsDailyPoint } from "@/lib/ads-types";

export function AdsDaily({ points }: { points: AdsDailyPoint[] }) {
  const max = Math.max(1, ...points.map((point) => Math.max(point.responses, point.visits)));
  return (
    <section className="app-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-5 py-3.5">
        <div>
          <h2 className="text-[12.5px] font-semibold text-[var(--ink)]">Last 14 days</h2>
          <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">Ad responses and tracked landing activity per day</p>
        </div>
        <div className="flex items-center gap-3 text-[10px] text-slate-500">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-[var(--brand)]" /> Responses
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-slate-300" /> Visits &amp; events
          </span>
        </div>
      </div>
      <div className="flex items-end gap-1.5 px-5 py-4 sm:gap-2">
        {points.map((point) => (
          <div key={point.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <div className="flex h-24 w-full items-end justify-center gap-0.5">
              <div
                className="w-1/3 max-w-[7px] rounded-t bg-[var(--brand)] transition-all"
                style={{ height: Math.max(2, Math.round((point.responses / max) * 96)) + "px" }}
                title={point.label + ": " + point.responses + " responses"}
              />
              <div
                className="w-1/3 max-w-[7px] rounded-t bg-slate-300 transition-all"
                style={{ height: Math.max(2, Math.round((point.visits / max) * 96)) + "px" }}
                title={point.label + ": " + point.visits + " visits"}
              />
            </div>
            <span className="w-full truncate text-center text-[8.5px] text-slate-400">{point.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
