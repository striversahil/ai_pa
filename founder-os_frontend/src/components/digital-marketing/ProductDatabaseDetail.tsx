"use client";

// ProductDatabaseDetail.tsx — one product in Digital Marketing's Product
// Database tab: read-only catalogue summary + the shared attachment library
// (General + type-wise collaterals, uploads, pasted links, previews).
import React, { useEffect, useState } from "react";
import { FileText, Lock, Paperclip } from "lucide-react";
import { label, panel } from "@/components/ui/tokens";
import { AttachmentLibrary } from "@/components/attachments/AttachmentLibrary";
import { OrderSheetViewer } from "@/components/order-sheet/OrderSheetViewer";
import { setDmProductOrderSheet } from "@/digital-marketing/api";
import { productLineApi } from "@/product-line/api";
import { useProductAttachments } from "@/product-line/hooks";
import type { DmProductDatabaseProduct } from "@/digital-marketing/types";
import type { ProductAttachment } from "@/product-line/types";

const errMsg = (e: unknown) => String((e as any)?.message ?? "save failed");

export function ProductDatabaseDetail({
  product,
  onChanged,
}: {
  product: DmProductDatabaseProduct;
  onChanged: () => void;
}) {
  const { attachments, loading, refresh } = useProductAttachments(product.id);
  const [orderSheet, setOrderSheet] = useState(!!product.orderSheetEnabled);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetErr, setSheetErr] = useState("");
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    setOrderSheet(!!product.orderSheetEnabled);
  }, [product.id, product.orderSheetEnabled]);

  const toggleOrderSheet = async () => {
    if (sheetBusy) return;
    const next = !orderSheet;
    setSheetBusy(true);
    setSheetErr("");
    try {
      await setDmProductOrderSheet(product.id, next);
      setOrderSheet(next);
      onChanged();
    } catch (e) {
      setSheetErr(errMsg(e));
    } finally {
      setSheetBusy(false);
    }
  };

  return (
    <div className={`${panel} space-y-3 p-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-extrabold text-[var(--text-primary)]">{product.label}</h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-secondary)]">
            <span className="font-mono text-[10px] text-[var(--text-tertiary)]">{product.key}</span>
            <span>· {product.category}</span>
            <span>· <Paperclip size={10} className="inline" /> {product.attachmentCount}</span>
          </div>
        </div>
        {product.concluded ? (
          <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
            <Lock size={11} /> Concluded
          </span>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] p-2.5 text-[11px] sm:grid-cols-2">
        <div>
          <span className={label}>Type spec</span>
          <p className="mt-0.5 font-semibold text-[var(--text-secondary)]">
            {product.typeSpecKey
              ? `${product.typeSpecLabel || product.typeSpecKey} (${product.typeChoices.length} choice${product.typeChoices.length === 1 ? "" : "s"})`
              : "None — General attachments only"}
          </p>
        </div>
        <div>
          <span className={label}>Aliases</span>
          <p className="mt-0.5 truncate text-[var(--text-tertiary)]" title={product.aliases.join(", ")}>
            {product.aliases.length ? product.aliases.slice(0, 4).join(" · ") : "No aliases"}
          </p>
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className={label}>Order sheet approval</span>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              {orderSheet
                ? "Approved — this product's order sheet is available in Sales → Products and Product Line → Order sheets."
                : "Not approved — approve to publish this product's printable order sheet to Sales."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {orderSheet ? (
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-input)]"
              >
                <FileText size={12} className="mr-1 inline" /> {showPreview ? "Hide preview" : "Preview order sheet"}
              </button>
            ) : null}
            <button
              type="button"
              disabled={sheetBusy}
              onClick={() => void toggleOrderSheet()}
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-50 ${
                orderSheet
                  ? "border-[var(--color-brand-indigo)] bg-[color-mix(in_srgb,var(--color-brand-indigo)_12%,transparent)] text-[var(--color-brand-indigo)]"
                  : "border-[var(--border-card)] bg-[var(--color-brand-indigo)] text-white hover:opacity-90"
              }`}
            >
              {sheetBusy ? "Saving…" : orderSheet ? "Order sheet On — turn off" : "Approve order sheet"}
            </button>
          </div>
        </div>
        {sheetErr ? <div className="rounded-lg bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-danger)]">{sheetErr}</div> : null}
        {orderSheet && showPreview ? <OrderSheetViewer productId={product.id} /> : null}
      </div>

      <AttachmentLibrary
        attachments={attachments}
        loading={loading}
        typeSpecKey={product.typeSpecKey}
        typeChoices={product.typeChoices}
        canEdit
        heading="Attachments & collaterals"
        onUpload={async (files, scope) => {
          try {
            for (const file of files) {
              const form = new FormData();
              form.append("file", file);
              if (scope.specKey) {
                form.append("specKey", scope.specKey);
                form.append("specValue", scope.specValue);
              }
              if (scope.role) form.append("role", scope.role);
              if (scope.roleLabel) form.append("roleLabel", scope.roleLabel);
              await productLineApi.uploadAttachment(product.id, form);
            }
            refresh();
            onChanged();
          } catch (e) { throw new Error(errMsg(e)); }
        }}
        onAddLink={async (input) => {
          try {
            await productLineApi.addAttachmentLink(product.id, {
              url: input.url,
              title: input.title,
              ...(input.specKey ? { specKey: input.specKey, specValue: input.specValue ?? "" } : {}),
              ...(input.role ? { role: input.role } : {}),
              ...(input.roleLabel ? { roleLabel: input.roleLabel } : {}),
            });
            refresh();
            onChanged();
          } catch (e) { throw new Error(errMsg(e)); }
        }}
        onDelete={async (att: ProductAttachment) => {
          try {
            await productLineApi.deleteAttachment(att.id);
            refresh();
            onChanged();
          } catch (e) { throw new Error(errMsg(e)); }
        }}
        onRoleChange={async (att, role, roleLabel) => {
          try {
            await productLineApi.updateAttachmentRole(att.id, role, roleLabel);
            refresh();
            onChanged();
          } catch (e) { throw new Error(errMsg(e)); }
        }}
      />
    </div>
  );
}
