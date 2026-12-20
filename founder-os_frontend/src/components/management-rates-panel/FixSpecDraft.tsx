"use client";

// Procurement's fix-spec request, held as a DRAFT until management confirms
// or edits it (founder ask 2026-12-17). Nothing here reaches Sales before the
// explicit "Send to Sales" action.
import { useState } from "react";
import type { EnquiryMedia, LoopRecord } from "@/types";
import { filesToUploadedMedia } from "@/lib/imageFiles";

export default function FixSpecDraft({ draft, busy, onForward, onReject, onOpenLightbox }: {
  draft: LoopRecord;
  busy?: boolean;
  onForward: (id: string, text: string, media: EnquiryMedia[]) => void;
  onReject?: (id: string) => void;
  onOpenLightbox?: (url: string, list?: string[], idx?: number) => void;
}) {
  const [text, setText] = useState(draft.text);
  const [media, setMedia] = useState<EnquiryMedia[]>(draft.media ?? []);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploadError(null);
    const { media: next, skipped } = await filesToUploadedMedia(files);
    if (skipped.length) setUploadError(`Skipped: ${skipped.join(", ")}`);
    if (next.length) setMedia((prev) => [...prev, ...next]);
  };
  const remove = (idx: number) => setMedia((prev) => prev.filter((_, i) => i !== idx));

  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/[0.06] p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-300">
          Fix spec requested
        </span>
        <span className="text-[10px] font-semibold text-[var(--text-tertiary)]">
          Draft from Procurement — confirm or edit before sending to Sales
        </span>
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3}
        className="w-full resize-y rounded-lg border border-amber-500/30 bg-[var(--bg-card)] px-2.5 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-amber-500/30" />
      {media.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {media.map((m, i) => (
            <span key={`${m.url}-${i}`} className="relative">
              {m.type === "pdf" ? (
                <a href={m.url} target="_blank" rel="noreferrer" className="block rounded border border-[var(--border-card)] bg-red-500/10 px-2 py-1 text-[10px] font-bold">PDF</a>
              ) : m.type === "video" ? (
                <video src={m.url} controls preload="metadata" className="h-12 w-20 rounded object-cover border border-[var(--border-card)] bg-black" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.url} alt={m.name || "spec reference"} className="h-12 w-12 rounded object-cover border border-[var(--border-card)] cursor-zoom-in"
                  onClick={() => onOpenLightbox?.(m.url, media.filter((x) => x.type !== "pdf" && x.type !== "video").map((x) => x.url), i)} loading="lazy" decoding="async" />
              )}
              <button type="button" onClick={() => remove(i)} title="Remove attachment"
                className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full border border-white/20 bg-black/70 text-[10px] font-bold text-white">×</button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="cursor-pointer rounded-lg border border-dashed border-[var(--border-card)] px-2 py-1 text-[10px] font-bold text-[var(--text-secondary)]">
          + Photo
          <input type="file" multiple accept="image/*,video/*,.pdf,application/pdf" className="hidden"
            onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
        </label>
        <button type="button" disabled={busy || !text.trim()} onClick={() => onForward(draft.id, text.trim(), media)}
          className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-500 disabled:opacity-50 border-0 cursor-pointer">
          {busy ? "Sending…" : "Confirm & send to Sales"}
        </button>
        {onReject && (
          <button type="button" disabled={busy} onClick={() => onReject(draft.id)}
            className="rounded-lg border border-[var(--border-card)] bg-transparent px-2.5 py-1.5 text-[11px] font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-input)] disabled:opacity-50 cursor-pointer">
            Reject — keep with Procurement
          </button>
        )}
      </div>
      {uploadError && <p className="text-[10px] font-semibold text-red-500">{uploadError}</p>}
      <p className="text-[10px] text-[var(--text-tertiary)]">Sales sees this only after “Confirm & send to Sales”.</p>
    </div>
  );
}