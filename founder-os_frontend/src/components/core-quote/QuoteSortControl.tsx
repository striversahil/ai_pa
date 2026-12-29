"use client";

// QuoteSortControl — the Quotes board's standalone sort control (outside the
// Filter popover, next to the Filters button). One select + one-click Reverse.
import React from "react";
import { ArrowUpDown } from "lucide-react";
import { QUOTE_SORT_OPTIONS } from "@/core-quote/filters";

export default function QuoteSortControl({
  value, onChange, onReverse,
}: {
  value: string;
  onChange: (key: string) => void;
  onReverse: () => void;
}) {
  const canReverse = value !== "due" && value !== "priority";
  return (
    <div className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
      <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden />
      <label className="sr-only" htmlFor="quote-sort-select">Sort quotes</label>
      <select
        id="quote-sort-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Sort quotes"
        className="bg-transparent text-xs font-semibold text-zinc-700 outline-none dark:text-zinc-200"
      >
        {QUOTE_SORT_OPTIONS.map((o) => (
          <option key={o.key} value={o.key}>{o.label}</option>
        ))}
      </select>
      <button
        type="button"
        onClick={onReverse}
        disabled={!canReverse}
        title="Reverse sort direction"
        aria-label="Reverse sort direction"
        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-[10px] font-bold text-zinc-500 hover:border-indigo-300 hover:text-indigo-600 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300"
      >
        Reverse
      </button>
    </div>
  );
}
