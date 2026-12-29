"use client";

// SalesProductDetail.tsx — one product in Sales → Products (read-only encyclopedia).
// One type-value table: required specs as type-coloured chips carrying their
// choices/range inside the chip, optional specs as a separate plain-text column
// (no chips), and type-wise attachments with shared minimised thumbnails +
// maximised viewer. Enabled products open the Order Sheet.
import React, { useMemo, useState } from "react";
import { File, FileText, Image as ImageIcon, Lock, Paperclip, Video } from "lucide-react";
import Modal from "@/components/Modal";
import { label, panel } from "@/components/ui/tokens";
import { AttachmentViewer } from "@/components/attachments/AttachmentViewer";
import { OrderSheetViewer } from "@/components/order-sheet/OrderSheetViewer";
import { useProductAttachments } from "@/product-line/hooks";
import type { ProductAttachment } from "@/product-line/types";
import { attachmentDispositionLabel } from "@/product-line/attachment-roles";
import type { SalesEncyclopediaProduct, SalesProductSpec } from "@/sales-products/types";

const choiceLabel = (v: string) => String(v ?? "").replace(/_/g, " ");

const TYPE_TONE: Record<string, { chip: string; dot: string; label: string }> = {
  string: { chip: "border-sky-500/70 bg-sky-500/5 text-sky-700 dark:text-sky-300", dot: "border-sky-500 bg-sky-500/15", label: "Text" },
  number: { chip: "border-violet-500/70 bg-violet-500/5 text-violet-700 dark:text-violet-300", dot: "border-violet-500 bg-violet-500/15", label: "Number" },
  integer: { chip: "border-emerald-500/70 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300", dot: "border-emerald-500 bg-emerald-500/15", label: "Whole number" },
  boolean: { chip: "border-rose-500/70 bg-rose-500/5 text-rose-700 dark:text-rose-300", dot: "border-rose-500 bg-rose-500/15", label: "Yes / No" },
  array: { chip: "border-amber-500/70 bg-amber-500/5 text-amber-800 dark:text-amber-300", dot: "border-amber-500 bg-amber-500/15", label: "Choice" },
};
const toneOf = (t: string) => TYPE_TONE[t] ?? TYPE_TONE.string;

function specRange(spec: SalesProductSpec): string {
  if (spec.choices.length) return `Choices: ${spec.choices.map(choiceLabel).join(" · ")}`;
  const hasMin = spec.min !== null;
  const hasMax = spec.max !== null;
  if (hasMin || hasMax) return `Range: ${hasMin ? `min ${spec.min}` : ""}${hasMin && hasMax ? " · " : ""}${hasMax ? `max ${spec.max}` : ""}`;
  return "Free text";
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2">
      <span className={`${label} mr-1`}>Spec type legend</span>
      {Object.entries(TYPE_TONE).map(([type, tone]) => (
        <span key={type} className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold ${tone.chip}`}>
          <span className={`h-2 w-2 rounded-full border ${tone.dot}`} />
          {tone.label}
        </span>
      ))}
      <span className="ml-auto text-[10px] text-[var(--text-tertiary)]">Required spec chip outline = spec type · description = choices / range · optional specs listed plain</span>
    </div>
  );
}

function SpecChip({ spec }: { spec: SalesProductSpec }) {
  const tone = toneOf(spec.type);
  return (
    <span
      className={`inline-flex max-w-full flex-col items-start gap-0.5 rounded-md border px-2 py-1 text-left text-[10px] font-bold ${tone.chip}`}
      title={`${spec.label} — ${specRange(spec)}`}
    >
      <span className="break-words">{spec.label}</span>
      <span className="break-words text-[9px] font-medium leading-snug opacity-85">{specRange(spec)}</span>
    </span>
  );
}

function OptionalSpecItem({ spec }: { spec: SalesProductSpec }) {
  return (
    <li className="min-w-0 text-[10.5px] leading-snug">
      <span className="font-bold text-[var(--text-primary)]">{spec.label}</span>
      <span className="text-[var(--text-tertiary)]"> · {toneOf(spec.type).label}</span>
      <span className="block break-words text-[10px] text-[var(--text-secondary)]">{specRange(spec)}</span>
    </li>
  );
}

function AttachmentThumb({ att, onOpen }: { att: ProductAttachment; onOpen: (att: ProductAttachment) => void }) {
  const thumb = att.previewUrl;
  const roleLabel = att.role && att.role !== "other"
    ? attachmentDispositionLabel(att.role, att.roleLabel)
    : (att.roleLabel ?? "");
  return (
    <button
      type="button"
      onClick={() => onOpen(att)}
      className="group w-full overflow-hidden rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] text-left transition-colors hover:border-[var(--color-brand-indigo)]/50"
      title={`Open ${att.title}`}
    >
      <span className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-[var(--bg-input)] p-1 text-[var(--text-tertiary)]">
        {thumb ? (
          <img src={thumb} alt={att.title} className="h-full w-full object-contain" loading="lazy" decoding="async" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
        ) : att.kind === "video" ? <Video size={20} /> : att.kind === "pdf" ? <FileText size={20} /> : att.kind === "image" ? <ImageIcon size={20} /> : <File size={20} />}
      </span>
      <span className="block space-y-0.5 p-1.5">
        <span className="block truncate text-[10px] font-bold text-[var(--text-primary)]">{att.title}</span>
        {roleLabel ? <span className="inline-block rounded bg-[var(--bg-input)] px-1 py-px text-[9px] font-bold text-[var(--text-secondary)]">{roleLabel}</span> : null}
      </span>
    </button>
  );
}

interface TypeRow {
  key: string;
  typeLabel: string;
  valueLabel: string;
  required: SalesProductSpec[];
  optional: SalesProductSpec[];
  attachments: ProductAttachment[];
  isAttachmentType: boolean;
}

function buildRows(product: SalesEncyclopediaProduct, attachments: ProductAttachment[]): TypeRow[] {
  const byKey = new Map(product.specs.map((s) => [s.key, s]));
  const allSpecs = product.specs.filter((s) => s.key !== product.typeSpecKey && !s.isTypeSpec);
  const rows: TypeRow[] = [];
  const general = attachments.filter((a) => !a.specKey && !a.specValue);
  const baselineRequired = allSpecs.filter((s) => product.alwaysRequired.includes(s.label));

  for (const group of product.requiredByType) {
    for (const choice of group.choices) {
      const requiredKeys = new Set(
        (choice.requiredKeys ?? []).filter((k) => k !== group.specKey && k !== product.typeSpecKey),
      );
      const required = allSpecs.filter((s) => requiredKeys.has(s.key));
      const optional = allSpecs.filter((s) => s.key !== group.specKey && !requiredKeys.has(s.key));
      const isAttachmentType = group.specKey === product.typeSpecKey;
      rows.push({
        key: `${group.specKey}:${choice.value}`,
        typeLabel: group.specLabel,
        valueLabel: choiceLabel(choice.value),
        required,
        optional,
        attachments: isAttachmentType ? attachments.filter((a) => a.specKey === group.specKey && a.specValue === choice.value) : [],
        isAttachmentType,
      });
    }
  }
  if (!rows.length || (product.typeSpecKey && general.length)) {
    rows.unshift({
      key: "general",
      typeLabel: product.typeSpecKey ? "General" : "General specification",
      valueLabel: "All types",
      required: baselineRequired,
      optional: allSpecs.filter((s) => !baselineRequired.includes(s)),
      attachments: general,
      isAttachmentType: !product.typeSpecKey,
    });
  }
  return rows;
}

export function SalesProductDetail({ product }: { product: SalesEncyclopediaProduct }) {
  const { attachments, loading } = useProductAttachments(product.id);
  const [viewer, setViewer] = useState<ProductAttachment | null>(null);
  const [orderOpen, setOrderOpen] = useState(false);
  const rows = useMemo(() => buildRows(product, attachments), [product, attachments]);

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
        <div className="flex flex-wrap items-center gap-1.5">
          {product.orderSheetEnabled ? (
            <button
              type="button"
              onClick={() => setOrderOpen(true)}
              className="rounded-lg bg-[var(--color-brand-indigo)] px-2.5 py-1.5 text-[11px] font-bold text-white hover:opacity-90"
            >
              Order sheet
            </button>
          ) : null}
          {product.concluded ? (
            <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
              <Lock size={11} /> Concluded
            </span>
          ) : null}
        </div>
      </div>

      {product.aliases.length ? (
        <div>
          <span className={label}>Aliases</span>
          <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">{product.aliases.join(" · ")}</p>
        </div>
      ) : null}

      {product.typeSpecKey ? (
        <p className="text-[11px] text-[var(--text-secondary)]">
          Type spec: <span className="font-bold text-[var(--text-primary)]">{product.typeSpecLabel || product.typeSpecKey}</span>
          <span className="text-[var(--text-tertiary)]"> · {product.typeChoices.length} value{product.typeChoices.length === 1 ? "" : "s"}</span>
        </p>
      ) : null}

      <Legend />

      {loading && !attachments.length ? (
        <div className="rounded-xl border border-dashed border-[var(--border-card)] p-4 text-center text-xs text-[var(--text-tertiary)]">Loading attachments…</div>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-[var(--border-card)]">
        <div className="hidden grid-cols-[minmax(0,170px)_minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,200px)] gap-3 border-b border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)] lg:grid">
          <span>Spec / type</span>
          <span>Required specs</span>
          <span>Optional specs</span>
          <span>Attachments</span>
        </div>
        <div className="divide-y divide-[var(--border-card)]/60">
          {rows.map((row) => (
            <div key={row.key} className="grid grid-cols-1 gap-3 px-3 py-3 lg:grid-cols-[minmax(0,170px)_minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,200px)] lg:items-start">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{row.typeLabel}</p>
                <p className="mt-0.5 break-words text-xs font-extrabold text-[var(--text-primary)]">{row.valueLabel}</p>
              </div>

              <div className="min-w-0 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)] lg:hidden">Required specs</p>
                <div className="flex flex-wrap items-start gap-1.5">
                  {row.required.length ? row.required.map((s) => <SpecChip key={s.key} spec={s} />) : (
                    <span className="text-[11px] text-[var(--text-tertiary)]">None</span>
                  )}
                </div>
              </div>

              <div className="min-w-0 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)] lg:hidden">Optional specs</p>
                {row.optional.length ? (
                  <ul className="space-y-1.5">
                    {row.optional.map((s) => <OptionalSpecItem key={s.key} spec={s} />)}
                  </ul>
                ) : (
                  <span className="text-[11px] text-[var(--text-tertiary)]">None</span>
                )}
              </div>

              <div className="min-w-0">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)] lg:hidden">Attachments</p>
                {row.attachments.length ? (
                  <div className="grid grid-cols-2 gap-1.5">
                    {row.attachments.map((att) => <AttachmentThumb key={att.id} att={att} onOpen={setViewer} />)}
                  </div>
                ) : (
                  <span className="text-[11px] text-[var(--text-tertiary)]">{row.isAttachmentType ? "No attachments for this type." : "—"}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {!product.typeSpecKey && product.requiredByType.length ? (
        <p className="text-[10px] text-[var(--text-tertiary)]">
          No attachment type spec is set in Product Line; type-specific media appears once a type spec is chosen in Management → Product Line.
        </p>
      ) : null}

      {viewer ? <AttachmentViewer att={viewer} onClose={() => setViewer(null)} /> : null}
      {orderOpen ? (
        <Modal wide title={`${product.label} — Order sheet`} subtitle="Fill any spec values, then Print / PDF. Preview only — nothing is submitted or saved." onClose={() => setOrderOpen(false)}>
          <OrderSheetViewer productId={product.id} initialType={product.typeChoices[0] ?? ""} />
        </Modal>
      ) : null}
    </div>
  );
}
