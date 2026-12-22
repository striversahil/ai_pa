"use client";

// RateImportPreviewList — row resolution preview for an AI rate paste.
// Mobile cards + desktop grid driven by the same preview rows.
import { CheckCircle2 } from "lucide-react";
import { fmtINR, panel } from "../product-line-dashboard/helpers";
import type { ImportPreview } from "@/product-line/types";

export function RateImportPreviewList({ rows }: { rows: ImportPreview["rows"] }) {
  return (
    <div className={`${panel} overflow-hidden`}>
      <div className="max-h-64 divide-y divide-[var(--border-card)]/50 overflow-y-auto md:hidden">
        {rows.map((r) => (
          <div key={r.index} className="space-y-1 p-2.5 text-[10px]">
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="block text-[11px] font-bold text-[var(--text-primary)]">{r.productLabel ?? r.productKey ?? "—"}</span>
                {r.productKey ? <span className="block font-mono text-[9px] text-[var(--text-tertiary)]">{r.productKey}</span> : null}
              </span>
              <span className="shrink-0 font-bold tabular-nums text-[var(--text-primary)]">{fmtINR(r.price)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-secondary)]">
              <span>#{r.index} · {r.vendor || "—"}</span>
              {r.isNewVendor ? <span className="font-bold text-amber-600">new</span> : null}
              {r.ok ? (
                <span className="inline-flex items-center gap-1 font-bold text-emerald-600"><CheckCircle2 size={10} /> ready</span>
              ) : (
                <span className="font-semibold text-[var(--color-danger)]">{r.error}</span>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="hidden md:block">
        <div className="grid grid-cols-[36px_minmax(0,1.3fr)_minmax(0,1fr)_90px_1fr] gap-2 border-b border-[var(--border-card)] px-3 py-1.5 text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">
          <span>#</span><span>Product</span><span>Vendor</span><span className="text-right">Price</span><span>Status</span>
        </div>
        <div className="max-h-64 divide-y divide-[var(--border-card)]/50 overflow-y-auto">
          {rows.map((r) => (
            <div key={r.index} className="grid grid-cols-[36px_minmax(0,1.3fr)_minmax(0,1fr)_90px_1fr] items-center gap-2 px-3 py-1">
              <span className="text-[10px] tabular-nums text-[var(--text-tertiary)]">{r.index}</span>
              <span className="min-w-0">
                <span className="block truncate text-[11px] font-bold text-[var(--text-primary)]">{r.productLabel ?? r.productKey ?? "—"}</span>
                {r.productKey ? <span className="block truncate font-mono text-[9px] text-[var(--text-tertiary)]">{r.productKey}</span> : null}
              </span>
              <span className="min-w-0 truncate text-[10.5px] text-[var(--text-secondary)]">
                {r.vendor || "—"}
                {r.isNewVendor ? <span className="ml-1 text-[9px] font-bold text-amber-600">new</span> : null}
              </span>
              <span className="text-right text-[10.5px] tabular-nums text-[var(--text-primary)]">{fmtINR(r.price)}</span>
              <span className="min-w-0 text-[10px]">
                {r.ok ? (
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-600"><CheckCircle2 size={10} /> ready</span>
                ) : (
                  <span className="block truncate font-semibold text-[var(--color-danger)]" title={r.error}>{r.error}</span>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
