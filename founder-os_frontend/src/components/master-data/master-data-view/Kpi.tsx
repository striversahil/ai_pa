"use client";

// One KPI tile: label, icon, number and a compact coverage bar. The bar turns
// the phone/email/GSTIN counts into a proportion the sales head can scan.
import type { LucideIcon } from "lucide-react";

export function Kpi({ label, value, accent, icon: Icon, sub, progress, barClass = "bg-indigo-500" }: {
  label: string;
  value: number | string;
  accent: string;
  icon: LucideIcon;
  sub: string;
  progress?: number;
  barClass?: string;
}) {
  const filled = Math.max(0, Math.min(100, Number.isFinite(progress) ? Number(progress) : 0));
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-zinc-200/90 bg-gradient-to-br from-white to-zinc-50/80 p-4 shadow-sm transition hover:border-zinc-300 dark:border-zinc-800 dark:from-zinc-900/70 dark:to-zinc-950">
      <div className="flex items-start justify-between gap-2">
        <span className="pt-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">{label}</span>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-zinc-200/80 bg-white shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
          <Icon className={"h-4 w-4 " + accent} />
        </span>
      </div>
      <div className={"mt-2.5 text-[26px] font-semibold leading-none tracking-tight tabular-nums " + accent}>
        {typeof value === "number" ? value.toLocaleString("en-IN") : value}
      </div>
      <div className="mt-2 truncate text-[11px] text-zinc-500 dark:text-zinc-400" title={sub}>{sub}</div>
      {progress !== undefined && (
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
          <div className={"h-full rounded-full transition-all duration-500 " + barClass} style={{ width: filled + "%" }} />
        </div>
      )}
    </div>
  );
}
