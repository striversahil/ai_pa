"use client";

// ProductAttachments.tsx — the Product Line media library: General media plus
// one tab per choice of the product's optional type-selection spec. Uploads
// and pasted links both land here; previews/downloads are derived from the
// attachment row by the shared link parser.
import React, { useMemo, useRef, useState } from "react";
import { Link2, Paperclip, Upload } from "lucide-react";
import { ConfirmDialog } from "@/components/ui";
import { field, ghostBtn, label, primaryBtn } from "../product-line-dashboard/helpers";
import { productLineApi } from "@/product-line/api";
import { parseAttachmentLink } from "@/product-line/attachment-links";
import { useProductAttachments } from "@/product-line/hooks";
import { enumList } from "@/product-line/spec-format";
import type { ProductMutations } from "@/product-line/hooks";
import type { GuideRow, KypProduct, ProductAttachment } from "@/product-line/types";
import { AttachmentCard } from "./AttachmentCard";
import { AttachmentViewer } from "./AttachmentViewer";

const errMsg = (e: unknown) => String((e as any)?.message ?? "save failed");
const choiceLabel = (v: string) => v.replace(/_/g, " ");

interface Props {
  product: KypProduct;
  guide: GuideRow[];
  /** Catalogue writers may manage media even on a concluded product. */
  canEdit: boolean;
  /** The type-spec setting is part of the product definition (concluded lock). */
  canEditDefinition: boolean;
  mut: ProductMutations;
  onChanged: () => void;
}

export function ProductAttachments({ product, guide, canEdit, canEditDefinition, mut, onChanged }: Props) {
  const { attachments, loading, refresh } = useProductAttachments(product.id);
  const [tab, setTab] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkTitle, setLinkTitle] = useState("");
  const [viewer, setViewer] = useState<ProductAttachment | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ProductAttachment | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const choiceSpecs = useMemo(
    () => guide.filter((g) => enumList(g.enumJson).length > 0 || (product.props[g.attrKey]?.enum?.length ?? 0) > 0)
      .sort((a, b) => a.sortOrder - b.sortOrder),
    [guide, product.props],
  );
  const typeGuide = useMemo(
    () => guide.find((g) => g.attrKey === product.typeSpecKey) ?? null,
    [guide, product.typeSpecKey],
  );
  const typeChoices = useMemo(() => {
    if (!typeGuide) return [];
    const stored = enumList(typeGuide.enumJson);
    return stored.length ? stored : (product.props[typeGuide.attrKey]?.enum ?? []);
  }, [typeGuide, product.props]);
  const activeTab = tab === "" || typeChoices.includes(tab) ? tab : "";
  const scopeKey = activeTab ? (product.typeSpecKey ?? "") : "";
  const visible = useMemo(
    () => attachments.filter((a) => activeTab
      ? a.specKey === product.typeSpecKey && a.specValue === activeTab
      : !a.specKey && !a.specValue),
    [attachments, activeTab, product.typeSpecKey],
  );
  const linkPreview = useMemo(() => {
    if (!linkUrl.trim()) return null;
    try { return parseAttachmentLink(linkUrl); } catch { return null; }
  }, [linkUrl]);

  const changeTypeSpec = async (value: string) => {
    setErr(null);
    try {
      await mut.saveProduct(product.id, { typeSpecKey: value });
      setTab("");
      onChanged();
    } catch (e) { setErr(errMsg(e)); }
  };

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length || busy || !canEdit) return;
    setBusy(true);
    setErr(null);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.append("file", file);
        if (scopeKey) {
          form.append("specKey", scopeKey);
          form.append("specValue", activeTab);
        }
        await productLineApi.uploadAttachment(product.id, form);
      }
      if (fileRef.current) fileRef.current.value = "";
      refresh();
      onChanged();
    } catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  };

  const addLink = async () => {
    if (!linkUrl.trim() || busy || !canEdit) return;
    setBusy(true);
    setErr(null);
    try {
      await productLineApi.addAttachmentLink(product.id, {
        url: linkUrl.trim(),
        title: linkTitle.trim() || undefined,
        ...(scopeKey ? { specKey: scopeKey, specValue: activeTab } : {}),
      });
      setLinkUrl("");
      setLinkTitle("");
      refresh();
      onChanged();
    } catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    const att = confirmDelete;
    setConfirmDelete(null);
    if (!att) return;
    setBusy(true);
    setErr(null);
    try {
      await productLineApi.deleteAttachment(att.id);
      refresh();
      onChanged();
    } catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 border-t border-[var(--border-card)] pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={label}>Attachments ({attachments.length})</span>
        <span className="text-[10px] text-[var(--text-tertiary)]">images, PDFs, videos, files and pasted links</span>
      </div>

      <div>
        <span className={label}>Type spec for attachments — optional</span>
        <select
          className={field}
          value={product.typeSpecKey ?? ""}
          disabled={!canEditDefinition || busy}
          onChange={(e) => void changeTypeSpec(e.target.value)}
        >
          <option value="">None — General attachments only</option>
          {choiceSpecs.map((g) => (
            <option key={g.attrKey} value={g.attrKey}>
              {g.question} ({g.attrKey})
            </option>
          ))}
        </select>
        <p className="mt-1 text-[10px] text-[var(--text-tertiary)]">
          Pick a choice spec (for example Coupling Type) to keep separate media per type value.
        </p>
      </div>

      {typeChoices.length ? (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab("")}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${activeTab === "" ? "bg-brand-indigo text-white" : "bg-[var(--bg-input)] text-[var(--text-secondary)]"}`}
          >
            General
          </button>
          {typeChoices.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setTab(v)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${activeTab === v ? "bg-brand-indigo text-white" : "bg-[var(--bg-input)] text-[var(--text-secondary)]"}`}
              title={v}
            >
              {choiceLabel(v)}
            </button>
          ))}
        </div>
      ) : null}

      {canEdit ? (
        <div className="space-y-2 rounded-xl border border-dashed border-[var(--border-card)] p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => void uploadFiles(e.target.files)}
            />
            <button type="button" className={ghostBtn} disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload size={13} /> {busy ? "Working…" : "Upload files"}
            </button>
            <span className="text-[10px] text-[var(--text-tertiary)]">Any file type · max 25 MB each</span>
          </div>
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <span className={label}>Paste image / Drive / YouTube / file link</span>
              <input
                className={field}
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void addLink(); } }}
                placeholder="https://drive.google.com/… or https://youtu.be/…"
              />
            </div>
            <div className="w-full sm:w-48">
              <span className={label}>Title (optional)</span>
              <input className={field} value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} />
            </div>
            <button type="button" className={`${primaryBtn} w-full sm:w-auto`} disabled={busy || !linkUrl.trim()} onClick={() => void addLink()}>
              <Link2 size={13} /> Add link
            </button>
          </div>
          {linkPreview ? (
            <div className="flex items-center gap-2 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2 text-[11px] text-[var(--text-secondary)]">
              {linkPreview.previewUrl ? (
                <img src={linkPreview.previewUrl} alt="" className="h-12 w-16 rounded object-cover" />
              ) : (
                <span className="flex h-12 w-16 items-center justify-center rounded bg-[var(--bg-card)] text-[var(--text-tertiary)]"><Paperclip size={15} /></span>
              )}
              <span className="min-w-0">
                <span className="block truncate font-bold text-[var(--text-primary)]">{linkTitle.trim() || linkPreview.title}</span>
                <span className="block truncate text-[10px] text-[var(--text-tertiary)]">
                  {linkPreview.provider === "youtube" ? "YouTube video" : linkPreview.provider === "drive" ? "Google Drive file" : `${linkPreview.kind} link`}
                </span>
              </span>
            </div>
          ) : linkUrl.trim() ? (
            <div className="text-[10px] font-semibold text-[var(--color-danger)]">Enter a valid http(s) link.</div>
          ) : null}
        </div>
      ) : null}

      {err ? <div className="rounded-xl bg-[var(--bg-input)] px-3 py-2 text-xs font-semibold text-[var(--color-danger)]">{err}</div> : null}

      {loading && !attachments.length ? (
        <div className="rounded-xl border border-dashed border-[var(--border-card)] px-3 py-4 text-xs text-[var(--text-tertiary)]">Loading attachments…</div>
      ) : visible.length ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {visible.map((att) => (
            <AttachmentCard key={att.id} att={att} canEdit={canEdit} onPreview={setViewer} onDelete={setConfirmDelete} />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--border-card)] px-3 py-4 text-xs text-[var(--text-tertiary)]">
          No attachments for {activeTab ? choiceLabel(activeTab) : "General"} yet.
        </div>
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete this attachment?"
        message={<>Remove <b>{confirmDelete?.title}</b> from this product? This cannot be undone.</>}
        confirmLabel="Delete attachment"
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(null)}
      />
      {viewer ? <AttachmentViewer att={viewer} onClose={() => setViewer(null)} /> : null}
    </div>
  );
}
