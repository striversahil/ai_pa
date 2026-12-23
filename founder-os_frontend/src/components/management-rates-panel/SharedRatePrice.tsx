"use client";

// Per-alternate sales price (founder ask 2026-12-17): management may forward
// several rates for one item, each priced individually. The old single shared
// margin % was the only option and locked out Final ₹.
import { rowFinalFromDraft, fmtINR, type RowPriceDraft } from "@/enquiry/pricing";
import type { EnquiryItemRate } from "@/types";

export default function SharedRatePrice({ rate, discount, fallbackPct, draft, onChange }: {
  rate: EnquiryItemRate;
  discount: number;
  fallbackPct: number | null;
  draft: RowPriceDraft | undefined;
  onChange: (next: RowPriceDraft) => void;
}) {
  const current: RowPriceDraft = draft ?? { mode: "percent", pct: "", final: "" };
  const forceFinal = discount > 0;
  const mode: RowPriceDraft["mode"] = forceFinal ? "final" : current.mode;
  const preview = rowFinalFromDraft(Number(rate.rate), discount, current, fallbackPct);
  const modeBtn = (target: RowPriceDraft["mode"], label: string) => {
    const disabled = forceFinal && target === "percent";
    return (
      <button type="button"
        onClick={() => { if (!disabled) onChange({ ...current, mode: target }); }}
        disabled={disabled}
        title={disabled ? "Remove the customer discount to use % margin" : undefined}
        className={`px-2 py-1 text-[10px] font-bold border-0 ${disabled ? "cursor-not-allowed opacity-40" : "cursor-pointer"} ${mode === target ? "bg-sky-600 text-white" : "bg-transparent text-[var(--text-tertiary)]"}`}>
        {label}
      </button>
    );
  };
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5 rounded-lg border border-sky-500/25 bg-sky-500/[0.04] px-2 py-1.5" onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <span className="text-[10px] font-extrabold uppercase tracking-wide text-sky-600 dark:text-sky-400">This rate for sales</span>
      <span className="inline-flex overflow-hidden rounded-md border border-[var(--border-card)]">
        {modeBtn("percent", "% Margin")}
        {modeBtn("final", "Final ₹")}
      </span>
      {mode === "percent" ? (
        <>
          <input value={current.pct} onChange={(e) => onChange({ ...current, mode: "percent", pct: e.target.value })}
            placeholder={fallbackPct !== null ? String(Math.round(fallbackPct * 100) / 100) : "30"}
            inputMode="decimal"
            className="w-16 px-1.5 py-1 rounded-md border border-[var(--border-card)] bg-[var(--bg-card)] text-[11px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-sky-500/40" />
          <span className="text-[10px] font-bold text-[var(--text-tertiary)]">%</span>
        </>
      ) : (
        <input value={current.final} onChange={(e) => onChange({ ...current, mode: "final", final: e.target.value })}
          placeholder={forceFinal ? "Final ₹ (required)" : "Final ₹"} inputMode="decimal"
          className="w-20 px-1.5 py-1 rounded-md border border-[var(--border-card)] bg-[var(--bg-card)] text-[11px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-sky-500/40" />
      )}
      <span className={`text-[10px] font-extrabold ${preview !== null ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--text-tertiary)]"}`}>
        {preview !== null ? `→ ${fmtINR(preview)}` : forceFinal ? "Final ₹ required" : "Enter price"}
      </span>
    </span>
  );
}