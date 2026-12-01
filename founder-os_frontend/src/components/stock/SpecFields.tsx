"use client";

// SpecFields.tsx — typed spec inputs for ONE Product Line product.
// The catalogue owns the keys/types/enums; this only renders and collects.
import React from "react";
import { field, label } from "@/components/ui/tokens";
import type { CatalogProduct } from "@/stock/types";

export type SpecDraft = Record<string, string>;

/** Defaults the catalogue declares, as input strings (arrays comma-joined). */
export function seedSpecs(product: CatalogProduct | null | undefined): SpecDraft {
  const out: SpecDraft = {};
  for (const [key, p] of Object.entries(product?.props ?? {})) {
    if (p?.default === undefined || p.default === null) continue;
    out[key] = Array.isArray(p.default) ? p.default.join(", ") : String(p.default);
  }
  return out;
}

/** Form strings → the JSON object the API stores (blank answers dropped). */
export function specsToValues(product: CatalogProduct | null | undefined, draft: SpecDraft): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, raw] of Object.entries(draft)) {
    const v = String(raw ?? "").trim();
    if (!v) continue;
    if (product?.props?.[k]?.type === "array") {
      out[k] = v.split(",").map((s) => s.trim()).filter(Boolean);
    } else if (product?.props?.[k]?.type === "boolean") {
      out[k] = v === "true";
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function SpecFields({
  product, values, onChange, disabled = false,
}: {
  product: CatalogProduct | null;
  values: SpecDraft;
  onChange: (next: SpecDraft) => void;
  disabled?: boolean;
}) {
  const required = product?.required ?? [];
  const props = product?.props ?? {};
  const keys = Object.keys(props);
  const set = (k: string, v: string) => onChange({ ...values, [k]: v });

  if (!product) {
    return <div className="rounded-xl border border-dashed border-[var(--border-card)] px-3 py-4 text-xs text-[var(--text-tertiary)]">Pick a Product Line product to load its specification.</div>;
  }
  if (!keys.length) {
    return <div className="rounded-xl border border-dashed border-[var(--border-card)] px-3 py-4 text-xs text-[var(--text-tertiary)]">This product declares no specs — the variant is the product itself.</div>;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className={label}>Specs</span>
        {required.length ? <span className="text-[10px] text-[var(--text-tertiary)]">{required.length} required to create</span> : null}
      </div>
      {keys.map((key) => {
        const p = props[key];
        const value = values[key] ?? "";
        const isReq = required.includes(key);
        return (
          <div key={key} className="grid grid-cols-[minmax(0,180px)_1fr] items-center gap-2">
            <span className="truncate text-[11px] font-semibold text-[var(--text-secondary)]" title={key}>
              {p?.label ?? key}
              {isReq ? <span className="text-[var(--color-danger)]"> *</span> : null}
            </span>
            {p?.enum?.length ? (
              <select className={field} value={value} onChange={(e) => set(key, e.target.value)} disabled={disabled}>
                <option value="">—</option>
                {p.enum.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            ) : p?.type === "boolean" ? (
              <select className={field} value={value} onChange={(e) => set(key, e.target.value)} disabled={disabled}>
                <option value="">—</option>
                <option value="true">true</option>
                <option value="false">false</option>
              </select>
            ) : (
              <input
                className={field}
                inputMode={p?.type === "number" || p?.type === "integer" ? "decimal" : "text"}
                placeholder={p?.type === "array" ? "comma separated" : ""}
                value={value}
                onChange={(e) => set(key, e.target.value)}
                disabled={disabled}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
