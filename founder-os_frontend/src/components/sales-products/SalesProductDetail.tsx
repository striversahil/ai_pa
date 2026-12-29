"use client";

// SalesProductDetail.tsx — one product in Sales → Products (read-only encyclopedia).
// Shows every Product Line spec, the resolved required specs per type (never
// the management condition formula), and every attachment preview/download via
// the shared attachment library in read-only mode.
import React from "react";
import { Lock, Paperclip } from "lucide-react";
import { label, panel } from "@/components/ui/tokens";
import { AttachmentLibrary } from "@/components/attachments/AttachmentLibrary";
import { useProductAttachments } from "@/product-line/hooks";
import { typeLabel } from "@/product-line/spec-format";
import type { SalesEncyclopediaProduct, SalesProductSpec } from "@/sales-products/types";

const choiceLabel = (v: string) => v.replace(/_/g, " ");
const fmtDefault = (v: SalesProductSpec["defaultValue"]) => {
  if (v === null || v === undefined || v === "") return "";
  return Array.isArray(v) ? v.join(", ") : String(v);
};

function RequiredChips({ labels }: { labels: string[] }) {
  if (!labels.length) return <span className="text-[11px] text-[var(--text-tertiary)]">None</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {labels.map((l) => (
        <span key={l} className="rounded-md bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-primary)]">
          {l}
        </span>
      ))}
    </span>
  );
}

function SpecBadge({ spec, conditional }: { spec: SalesProductSpec; conditional: string[] }) {
  if (spec.required) {
    return <span className="rounded bg-[color-mix(in_srgb,var(--color-danger)_14%,transparent)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--color-danger)]">Required</span>;
  }
  if (conditional.includes(spec.label)) {
    return <span className="rounded bg-[color-mix(in_srgb,var(--color-brand-indigo)_12%,transparent)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--color-brand-indigo)]">Required for some types</span>;
  }
  return <span className="rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--text-tertiary)]">Optional</span>;
}

export function SalesProductDetail({ product }: { product: SalesEncyclopediaProduct }) {
  const { attachments, loading } = useProductAttachments(product.id);
  const conditional = product.conditionallyRequired ?? [];
  const unresolved = product.unresolvedConditional ?? [];

  return (
    <div className={`${panel} space-y-4 p-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-extrabold text-[var(--text-primary)]">{product.label}</h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-secondary)]">
            <span className="font-mono text-[10px] text-[var(--text-tertiary)]">{product.key}</span>
            <span>· {product.category}</span>
            <span>· <Paperclip size={10} className="inline" /> {product.attachmentCount}</span>
            <span>· {product.specs.length} spec{product.specs.length === 1 ? "" : "s"}</span>
          </div>
        </div>
        {product.concluded ? (
          <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
            <Lock size={11} /> Concluded
          </span>
        ) : null}
      </div>

      {product.aliases.length ? (
        <div>
          <span className={label}>Aliases</span>
          <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">{product.aliases.join(" · ")}</p>
        </div>
      ) : null}

      <div className="space-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={label}>Required specs by type</span>
          {product.typeSpecKey ? (
            <span className="text-[10px] font-semibold text-[var(--text-tertiary)]">
              Attachment type: {product.typeSpecLabel || product.typeSpecKey}
            </span>
          ) : null}
        </div>

        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">Always required</p>
          <div className="mt-1"><RequiredChips labels={product.alwaysRequired} /></div>
        </div>

        {product.requiredByType.map((group) => (
          <div key={group.specKey} className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] p-2">
            <p className="text-xs font-bold text-[var(--text-primary)]">{group.specLabel}</p>
            <p className="mb-1.5 text-[10px] text-[var(--text-tertiary)]">Required specs for each value</p>
            <div className="divide-y divide-[var(--border-card)]/60">
              {group.choices.map((choice) => (
                <div key={choice.value} className="grid grid-cols-1 gap-1 py-1.5 sm:grid-cols-[minmax(0,150px)_minmax(0,1fr)] sm:gap-2">
                  <span className="break-words text-[11px] font-semibold text-[var(--text-secondary)]" title={choice.value}>
                    {choiceLabel(choice.value)}
                  </span>
                  <RequiredChips labels={choice.required} />
                </div>
              ))}
            </div>
          </div>
        ))}

        {!product.requiredByType.length ? (
          <p className="text-[11px] text-[var(--text-tertiary)]">No type-specific required specs for this product.</p>
        ) : null}

        {unresolved.length ? (
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
              Also required for some selections
            </p>
            <div className="mt-1"><RequiredChips labels={unresolved} /></div>
          </div>
        ) : null}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={label}>All specs ({product.specs.length})</span>
          <span className="text-[10px] text-[var(--text-tertiary)]">Every Product Line spec, in catalogue order</span>
        </div>
        <div className="overflow-hidden rounded-xl border border-[var(--border-card)]">
          <div className="hidden grid-cols-[minmax(0,1.5fr)_90px_minmax(0,1.4fr)_minmax(0,1fr)] gap-2 border-b border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)] sm:grid">
            <span>Spec</span><span>Type</span><span>Choices / range</span><span>Requirement</span>
          </div>
          <div className="divide-y divide-[var(--border-card)]/60">
            {product.specs.map((spec) => {
              const dflt = fmtDefault(spec.defaultValue);
              const hasRange = spec.min !== null || spec.max !== null;
              return (
                <div key={spec.key} className="grid grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-[minmax(0,1.5fr)_90px_minmax(0,1.4fr)_minmax(0,1fr)] sm:items-start sm:gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-xs font-bold text-[var(--text-primary)]">{spec.label}</p>
                    <p className="font-mono text-[10px] text-[var(--text-tertiary)]">
                      {spec.key}{spec.isTypeSpec ? " · type spec" : ""}{dflt ? ` · default ${dflt}` : ""}
                    </p>
                  </div>
                  <span className="text-[11px] text-[var(--text-secondary)]">{typeLabel(spec.type)}</span>
                  <div className="flex flex-wrap gap-1">
                    {spec.choices.length ? spec.choices.map((c) => (
                      <span key={c} className="rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]" title={c}>{choiceLabel(c)}</span>
                    )) : hasRange ? (
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        {spec.min !== null ? `min ${spec.min}` : ""}{(spec.min !== null && spec.max !== null) ? " · " : ""}{spec.max !== null ? `max ${spec.max}` : ""}
                      </span>
                    ) : <span className="text-[11px] text-[var(--text-tertiary)]">Free entry</span>}
                  </div>
                  <div><SpecBadge spec={spec} conditional={conditional} /></div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <AttachmentLibrary
        attachments={attachments}
        loading={loading}
        typeSpecKey={product.typeSpecKey}
        typeChoices={product.typeChoices}
        canEdit={false}
        heading="Attachments & collaterals"
      />
    </div>
  );
}
