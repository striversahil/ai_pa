"use client";

// SpecFieldGrid.tsx — typed spec inputs for ONE catalogue product.
//
// ONE component for every place a quote or a stock item answers specs (the
// Product Line rate drawer and the stock item form). Every field is always
// rendered, so no two surfaces can disagree about what exists: a conditional
// rule only turns a field INACTIVE (greyed, not editable, not required) or
// REQUIRED (red *, counted in "missing"). Values in an inactive field are kept
// and ignored. The catalogue owns keys/types/enums; this only renders.
import React, { useMemo } from "react";
import { field, label } from "@/components/ui/tokens";
import { activeKeys, requiredKeys } from "@/product-line/spec-conditions";
import type { KypSpec, SpecCondition, SpecType } from "@/product-line/types";

export type SpecDraft = Record<string, string>;

export interface SpecProduct {
  props: Record<string, KypSpec>;
  required?: string[];
  conditions?: SpecCondition[];
}

/** Defaults the catalogue declares, as input strings (arrays comma-joined). */
export function seedSpecValues(product: SpecProduct | null | undefined): SpecDraft {
  const out: SpecDraft = {};
  for (const [key, p] of Object.entries(product?.props ?? {})) {
    if (p?.default === undefined || p.default === null) continue;
    out[key] = Array.isArray(p.default) ? p.default.join(", ") : String(p.default);
  }
  return out;
}

/** Form strings → the JSON object the API stores (blank answers dropped). */
export function specDocFrom(product: SpecProduct | null | undefined, draft: SpecDraft): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, raw] of Object.entries(draft)) {
    const v = String(raw ?? "").trim();
    if (!v) continue;
    const type = product?.props?.[k]?.type;
    if (type === "array") out[k] = v.split(",").map((s) => s.trim()).filter(Boolean);
    else if (type === "boolean") out[k] = v === "true";
    else out[k] = v;
  }
  return out;
}

interface Props {
  product: SpecProduct | null;
  values: SpecDraft;
  onChange: (key: string, value: string) => void;
  disabled?: boolean;
  /** Header label; pass null to render the grid with no heading. */
  title?: string | null;
}

export function SpecFieldGrid({ product, values, onChange, disabled = false, title = "Specs" }: Props) {
  const props = product?.props ?? {};
  const keys = useMemo(() => Object.keys(props), [props]);
  const doc = useMemo(() => specDocFrom(product, values), [product, values]);

  if (!product) {
    return <div className="rounded-xl border border-dashed border-[var(--border-card)] px-3 py-4 text-xs text-[var(--text-tertiary)]">Pick a Product Line product to load its specification.</div>;
  }
  if (!keys.length) {
    return <div className="rounded-xl border border-dashed border-[var(--border-card)] px-3 py-4 text-xs text-[var(--text-tertiary)]">This product declares no specs — the variant is the product itself.</div>;
  }

  const contract = { props, required: product.required ?? [], conditions: product.conditions };
  const hasConditions = (product.conditions?.length ?? 0) > 0;
  const active = activeKeys(contract, doc);
  const required = new Set(
    hasConditions ? requiredKeys(contract, doc) : (product.required ?? []).filter((k) => active.has(k)),
  );
  const answered = [...required].filter((k) => String(values[k] ?? "").trim() !== "").length;
  const inactive = keys.filter((k) => !active.has(k));

  return (
    <div className="space-y-2">
      {title ? (
        <div className="flex items-center gap-2">
          <span className={label}>{title}</span>
          {required.size ? (
            <span className="text-[10px] text-[var(--text-tertiary)]">
              {answered}/{required.size} required answered
            </span>
          ) : null}
        </div>
      ) : null}
      {keys.map((key) => {
        const p = props[key];
        const type = (String(p?.type ?? "string") as SpecType) || "string";
        const value = values[key] ?? "";
        const isActive = active.has(key);
        const isReq = required.has(key);
        return (
          <div key={key} className="grid grid-cols-1 items-center gap-1.5 md:grid-cols-[minmax(0,180px)_1fr] md:gap-2">
            <span
              className={`truncate text-[11px] font-semibold ${isActive ? "text-[var(--text-secondary)]" : "text-[var(--text-tertiary)]"}`}
              title={isActive ? key : `${key} — not applicable right now`}
            >
              {p?.label ?? key}
              {isReq ? <span className="text-[var(--color-danger)]"> *</span> : null}
            </span>
            {p?.enum?.length ? (
              <select className={field} value={value} onChange={(e) => onChange(key, e.target.value)} disabled={disabled || !isActive}>
                <option value="">—</option>
                {p.enum.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            ) : type === "boolean" ? (
              <select className={field} value={value} onChange={(e) => onChange(key, e.target.value)} disabled={disabled || !isActive}>
                <option value="">—</option>
                <option value="true">true</option>
                <option value="false">false</option>
              </select>
            ) : (
              <input
                className={field}
                inputMode={type === "number" || type === "integer" ? "decimal" : "text"}
                placeholder={type === "array" ? "comma separated" : ""}
                value={value}
                onChange={(e) => onChange(key, e.target.value)}
                disabled={disabled || !isActive}
              />
            )}
          </div>
        );
      })}
      {hasConditions && inactive.length ? (
        <div className="text-[10px] text-[var(--text-tertiary)]">
          {inactive.length} field{inactive.length === 1 ? "" : "s"} not applicable right now
          {inactive.length <= 4 ? `: ${inactive.join(", ")}` : ""} — kept, not required.
        </div>
      ) : null}
    </div>
  );
}