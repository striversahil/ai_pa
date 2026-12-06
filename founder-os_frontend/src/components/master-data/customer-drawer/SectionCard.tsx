"use client";

import type { ComponentType, ReactNode } from "react";

const TONES = {
  indigo: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  sky: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  zinc: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400",
  rose: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
} as const;

export type SectionTone = keyof typeof TONES;

/** One visual shell for every Customer Master record section: a quiet icon
 * tile, a readable title, and a hairline rule between heading and content. */
export default function SectionCard({
  icon: Icon, title, hint, tone = "zinc", action, children, className = "", bodyClassName = "",
}: {
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: ReactNode;
  hint?: ReactNode;
  tone?: SectionTone;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] dark:border-zinc-800 dark:bg-zinc-900/50 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-zinc-100 px-4 py-3 dark:border-zinc-800/80 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${TONES[tone]}`}>
            <Icon className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">{title}</h3>
            {hint && <p className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">{hint}</p>}
          </div>
        </div>
        {action}
      </div>
      <div className={`px-4 py-3.5 sm:px-5 ${bodyClassName}`}>{children}</div>
    </section>
  );
}
