"use client";

// shared.tsx — tiny presentational pieces for the Stock workspace.
import React from "react";
import type { CatalogProduct } from "@/stock/types";
import { fmtQty } from "@/stock/format";

export function Pill({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "danger" | "warning" | "success" | "info" }) {
  const cls = {
    neutral: "bg-[var(--bg-input)] text-[var(--text-secondary)]",
    danger: "bg-[color-mix(in_srgb,var(--color-danger)_14%,transparent)] text-[var(--color-danger)]",
    warning: "bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] text-[var(--color-warning)]",
    success: "bg-[color-mix(in_srgb,var(--color-success)_13%,transparent)] text-[var(--color-success)]",
    info: "bg-[color-mix(in_srgb,var(--color-info)_13%,transparent)] text-[var(--color-info)]",
  }[tone];
  return <span className={`inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-bold ${cls}`}>{children}</span>;
}

/** Compact `key: value` chips for a variant's answered specs. */
export function SpecChips({
  values, product, max = 4, empty = "—",
}: { values: Record<string, unknown>; product?: CatalogProduct | null; max?: number; empty?: string }) {
  const entries = Object.entries(values ?? {}).filter(([, v]) => v != null && String(v).trim() !== "");
  if (!entries.length) return <span className="text-xs text-[var(--text-tertiary)]">{empty}</span>;
  const shown = entries.slice(0, max);
  const rest = entries.length - shown.length;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {shown.map(([k, v]) => (
        <span key={k} className="inline-flex max-w-[220px] items-center gap-1 rounded-md bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]" title={`${product?.props?.[k]?.label ?? k}: ${String(v)}`}>
          <span className="truncate opacity-70">{product?.props?.[k]?.label ?? k}</span>
          <span className="truncate font-semibold text-[var(--text-primary)]">{Array.isArray(v) ? v.join(", ") : String(v)}</span>
        </span>
      ))}
      {rest > 0 ? <span className="text-[10px] text-[var(--text-tertiary)]">+{rest}</span> : null}
    </span>
  );
}

export function Qty({ n, unit }: { n: number; unit?: string }) {
  return <span className="tabular-nums">{fmtQty(n)}{unit ? <span className="ml-0.5 text-[10px] text-[var(--text-tertiary)]">{unit}</span> : null}</span>;
}

export function ErrorLine({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <div className="rounded-xl border border-[color-mix(in_srgb,var(--color-danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_10%,transparent)] px-3 py-2 text-xs font-semibold text-[var(--color-danger)]">{children}</div>;
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="py-14 text-center">
      <div className="text-sm font-bold text-[var(--text-secondary)]">{title}</div>
      {hint ? <div className="mt-1 text-xs text-[var(--text-tertiary)]">{hint}</div> : null}
    </div>
  );
}
