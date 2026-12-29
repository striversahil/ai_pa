"use client";

// AttachmentCard.tsx — one media card in the shared product attachment gallery.
import React from "react";
import { Download, ExternalLink, Eye, File, FileText, Image as ImageIcon, Trash2, Video } from "lucide-react";
import type { AttachmentRole, ProductAttachment } from "@/product-line/types";
import { attachmentDispositionLabel } from "@/product-line/attachment-roles";
import { AttachmentRolePicker } from "./AttachmentRolePicker";

function KindIcon({ att }: { att: ProductAttachment }) {
  if (att.kind === "image") return <ImageIcon size={22} />;
  if (att.kind === "video") return <Video size={22} />;
  if (att.kind === "pdf") return <FileText size={22} />;
  return <File size={22} />;
}

function fmtSize(n: number): string {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function badge(att: ProductAttachment): string {
  if (att.provider === "youtube") return "YouTube";
  if (att.provider === "drive") return "Drive";
  if (att.source === "upload") return att.kind === "file" ? "File" : att.kind;
  return att.kind === "link" ? "Link" : att.kind;
}

export function AttachmentCard({
  att,
  canEdit,
  onPreview,
  onDelete,
  onRoleChange,
}: {
  att: ProductAttachment;
  canEdit: boolean;
  onPreview: (att: ProductAttachment) => void;
  onDelete: (att: ProductAttachment) => void;
  onRoleChange?: (role: AttachmentRole, roleLabel: string) => void;
}) {
  const thumb = att.previewUrl;
  const role = att.role ?? "other";
  const roleLabel = att.roleLabel ?? "";
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)]">
      <button
        type="button"
        onClick={() => onPreview(att)}
        className="relative flex aspect-[4/3] max-h-48 w-full items-center justify-center overflow-hidden bg-[var(--bg-input)] p-1.5 text-[var(--text-tertiary)]"
        title="Preview"
      >
        {thumb ? (
          <img
            src={thumb}
            alt={att.title}
            className="h-full w-full rounded-lg object-contain"
            loading="lazy"
            decoding="async"
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
          />
        ) : (
          <KindIcon att={att} />
        )}
        {att.kind === "video" ? (
          <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white">
            <Eye size={22} />
          </span>
        ) : null}
      </button>
      <div className="space-y-1.5 p-2.5">
        <div className="flex items-start gap-1.5">
          <span className="min-w-0 flex-1 truncate text-xs font-bold text-[var(--text-primary)]" title={att.title}>
            {att.title}
          </span>
          <span className="shrink-0 rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[var(--text-tertiary)]">
            {badge(att)}
          </span>
        </div>
        <div className="flex items-start gap-1.5">
          {onRoleChange ? (
            <div className="min-w-0 flex-1" title="Attachment disposition / order sheet media role">
              <span className="mb-0.5 block text-[9px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Disposition</span>
              <AttachmentRolePicker
                compact
                deferCustomLabel
                role={role}
                roleLabel={roleLabel}
                onChange={onRoleChange}
                ariaLabel={`Disposition for ${att.title}`}
              />
            </div>
          ) : role !== "other" || roleLabel ? (
            <span className="rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--text-secondary)]">
              {attachmentDispositionLabel(role, roleLabel)}
            </span>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-tertiary)]">
          <span className="truncate">{att.fileName || (att.provider ? "Pasted link" : "Attachment")}</span>
          {att.size ? <span className="shrink-0 tabular-nums">{fmtSize(att.size)}</span> : null}
        </div>
        <div className="flex items-center gap-1 pt-0.5">
          <button
            type="button"
            onClick={() => onPreview(att)}
            className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--border-card)] text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-input)]"
            title="Preview"
          >
            <Eye size={12} /> Preview
          </button>
          {att.provider === "youtube" ? (
            <a
              href={att.openUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[var(--border-card)] px-2 text-[var(--text-secondary)] hover:bg-[var(--bg-input)]"
              title="Open on YouTube"
            >
              <ExternalLink size={12} />
            </a>
          ) : (
            <a
              href={att.downloadUrl || att.openUrl}
              target="_blank"
              rel="noreferrer"
              download={att.source === "upload" ? (att.fileName || undefined) : undefined}
              className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[var(--border-card)] px-2 text-[var(--text-secondary)] hover:bg-[var(--bg-input)]"
              title="Download"
            >
              <Download size={12} />
            </a>
          )}
          {canEdit ? (
            <button
              type="button"
              onClick={() => onDelete(att)}
              className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[color-mix(in_srgb,var(--color-danger)_30%,transparent)] px-2 text-[var(--color-danger)] hover:bg-[var(--color-danger)] hover:text-white"
              title="Delete attachment"
            >
              <Trash2 size={12} />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
