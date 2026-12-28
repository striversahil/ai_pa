"use client";

// QuoteFilterExtras — quote-only controls rendered inside the shared
// FilterPopover (custom value range + created-date window). Presentation
// only: state lives in QuotationBoard.
import React from "react";
import { ArrowUpDown } from "lucide-react";
import type { QuoteValueFilterState, QuoteValueOp } from "@/core-quote/filters";

const INPUT = "w-full rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-700 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200";
const OPS: Array<{ key: QuoteValueOp; label: string }> = [
  { key: "above", label: "Above" },
  { key: "below", label: "Below" },
  { key: "between", label: "Between" },
];

export default function QuoteFilterExtras({
  value, onValueChange, from, to, onFromChange, onToChange,
}: {
  value: QuoteValueFilterState;
  onValueChange: (next: QuoteValueFilterState) => void;
  from: string;
  to: string;
  onFromChange: (next: string) => void;
  onToChange: (next: string) => void;
}) {
  const reverse = () => {
    if (value.op === "between") onValueChange({ ...value, a: value.b, b: value.a });
    else onValueChange({ ...value, op: value.op === "above" ? "below" : "above" });
  };
  return (
    <>
      <section className="rounded-lg border border-zinc-100 p-2 dark:border-zinc-800/80">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Quote value (₹)</span>
          <button
            type="button"
            onClick={reverse}
            title="Reverse above / below"
            aria-label="Reverse value filter direction"
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-1.5 py-0.5 text-[9px] font-bold text-zinc-500 hover:border-indigo-300 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-300"
          >
            <ArrowUpDown className="h-2.5 w-2.5" />
            Reverse
          </button>
        </div>
        <div className="flex flex-wrap gap-1">
          {OPS.map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => onValueChange({ ...value, op: o.key })}
              className={`rounded-md border px-2 py-1 text-[11px] font-semibold leading-none transition-colors ${
                value.op === o.key
                  ? "border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-500/50 dark:bg-indigo-950/40 dark:text-indigo-300"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-300"
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className={`mt-1.5 grid gap-1.5 ${value.op === "between" ? "grid-cols-2" : "grid-cols-1"}`}>
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={value.a}
            onChange={(e) => onValueChange({ ...value, a: e.target.value })}
            placeholder={value.op === "between" ? "Min amount" : `Amount (${value.op})`}
            aria-label="Quote value amount"
            className={INPUT}
          />
          {value.op === "between" ? (
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={value.b}
              onChange={(e) => onValueChange({ ...value, b: e.target.value })}
              placeholder="Max amount"
              aria-label="Quote value max amount"
              className={INPUT}
            />
          ) : null}
        </div>
      </section>

      <section className="rounded-lg border border-zinc-100 p-2 dark:border-zinc-800/80">
        <div className="mb-1.5 text-[9px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Created date</div>
        <div className="grid grid-cols-2 gap-1.5">
          <label className="block">
            <span className="text-[9px] text-zinc-400">From</span>
            <input type="date" value={from} onChange={(e) => onFromChange(e.target.value)} className={INPUT} aria-label="Created from date" />
          </label>
          <label className="block">
            <span className="text-[9px] text-zinc-400">To</span>
            <input type="date" value={to} onChange={(e) => onToChange(e.target.value)} className={INPUT} aria-label="Created to date" />
          </label>
        </div>
      </section>
    </>
  );
}
