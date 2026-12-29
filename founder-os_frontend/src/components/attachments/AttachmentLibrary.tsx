"use client";

// AttachmentLibrary.tsx — shared Product media gallery used by Product Line
// and Digital Marketing's Product Database tab. Presentational: callers pass
// attachments + mutation callbacks; General media and type-wise tabs share one
// implementation (no per-department fork).
import React, { useMemo, useRef, useState } from "react";
import { Link2, Paperclip, Upload } from "lucide-react";
import { ConfirmDialog } from "@/components/ui";
import { field, ghostBtn, label, primaryBtn } from "@/components/ui/tokens";
import { parseAttachmentLink } from "@/product-line/attachment-links";
import type { AttachmentRole, ProductAttachment } from "@/product-line/types";
import { AttachmentCard } from "./AttachmentCard";
import { AttachmentViewer } from "./AttachmentViewer";

const errMsg = (e: unknown) => String((e as any)?.message ?? "save failed");
const choiceLabel = (v: string) => v.replace(/_/g, " ");

export interface AttachmentScope {
  specKey: string;
  specValue: string;
  role?: AttachmentRole;
}

export interface AttachmentLinkInput {
  url: string;
  title?: string;
  specKey?: string;
  specValue?: string;
  role?: AttachmentRole;
}

interface Props {
  attachments: ProductAttachment[];
  loading: boolean;
  typeSpecKey: string;
  typeChoices: string[];
  canEdit: boolean;
  /** Optional so a read-only caller (Sales → Products) can omit mutations. */
  onUpload?: (files: File[], scope: AttachmentScope) => Promise<void>;
  onAddLink?: (input: AttachmentLinkInput) => Promise<void>;
  onDelete?: (att: ProductAttachment) => Promise<void>;
  /** Manage the per-attachment order-sheet media role (diagram/photo/other). */
  onRoleChange?: (att: ProductAttachment, role: AttachmentRole) => Promise<void>;
  heading?: string;
  className?: string;
}

export function AttachmentLibrary({
  attachments, loading, typeSpecKey, typeChoices, canEdit,
  onUpload, onAddLink, onDelete, onRoleChange, heading = "Attachments", className = "space-y-3",
}: Props) {
  const [tab, setTab] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkTitle, setLinkTitle] = useState("");
  const [role, setRole] = useState<AttachmentRole>("other");
  const [viewer, setViewer] = useState<ProductAttachment | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ProductAttachment | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const activeTab = tab === "" || typeChoices.includes(tab) ? tab : "";
  const scopeKey = activeTab ? typeSpecKey : "";
  const visible = useMemo(
    () => attachments.filter((a) => activeTab
      ? a.specKey === typeSpecKey && a.specValue === activeTab
      : !a.specKey && !a.specValue),
    [attachments, activeTab, typeSpecKey],
  );
  const linkPreview = useMemo(() => {
    if (!linkUrl.trim()) return null;
    try { return parseAttachmentLink(linkUrl); } catch { return null; }
  }, [linkUrl]);

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length || busy || !canEdit || !onUpload) return;
    setBusy(true);
    setErr(null);
    try {
      await onUpload(Array.from(files), { specKey: scopeKey, specValue: activeTab, role });
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  };

  const addLink = async () => {
    if (!linkUrl.trim() || busy || !canEdit || !onAddLink) return;
    setBusy(true);
    setErr(null);
    try {
      await onAddLink({
        url: linkUrl.trim(),
        title: linkTitle.trim() || undefined,
        role,
        ...(scopeKey ? { specKey: scopeKey, specValue: activeTab } : {}),
      });
      setLinkUrl("");
      setLinkTitle("");
    } catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  };

  const changeRole = async (att: ProductAttachment, next: AttachmentRole) => {
    if (!onRoleChange || busy) return;
    setBusy(true);
    setErr(null);
    try { await onRoleChange(att, next); }
    catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    const att = confirmDelete;
    setConfirmDelete(null);
    if (!att || !onDelete) return;
    setBusy(true);
    setErr(null);
    try { await onDelete(att); }
    catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={label}>{heading} ({attachments.length})</span>
        <span className="text-[10px] text-[var(--text-tertiary)]">images, PDFs, videos, files and pasted links</span>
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
            <select
              className={`${field} w-auto py-1.5 text-[11px]`}
              value={role}
              onChange={(e) => setRole(e.target.value as AttachmentRole)}
              title="Order sheet media role for new uploads/links"
              aria-label="Order sheet media role"
            >
              <option value="other">Role: Other</option>
              <option value="photo">Role: Product photo</option>
              <option value="diagram">Role: Diagram</option>
            </select>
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
            <AttachmentCard
              key={att.id}
              att={att}
              canEdit={canEdit && !!onDelete}
              onPreview={setViewer}
              onDelete={setConfirmDelete}
              onRoleChange={canEdit && onRoleChange ? (next) => void changeRole(att, next) : undefined}
            />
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
