"use client";

// LeadFollowupThread — the chronological follow-up thread + composer inside
// LeadDetailModal (all Quick Capture tabs). Supports text, next-follow-up
// date/time (overdue badge) and image/PDF/video attachments (existing
// EnquiryFile upload locker). No edit/delete in this pass.
import React, { useState } from "react";
import { Clock, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui";
import { fmtIstDateTime } from "@/lib/format";
import { fileToDataUrl, isSupportedMediaFile, mediaKindForFile, uploadMediaFile } from "@/lib/imageFiles";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { isFollowUpOverdue } from "@/lead-engine/followups";
import { useLeadFollowups } from "@/lead-engine/useLeadFollowups";
import type { CaptureFollowupAttachment, FollowupAttachmentType } from "@/lead-engine/types";

const INPUT = "w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]";

export default function LeadFollowupThread({ leadId, onChanged }: {
  leadId: string;
  onChanged?: () => void;
}) {
  const { followups, loading, error, add } = useLeadFollowups(leadId);
  const [text, setText] = useState("");
  const [nextAt, setNextAt] = useState("");
  const [attachments, setAttachments] = useState<CaptureFollowupAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const dirty = !!(text.trim() || nextAt || attachments.length);
  useUnsavedWork(`lead-followup:${leadId}`, dirty && !busy && !uploading);

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr("");
    setUploading(true);
    try {
      const next = [...attachments];
      for (const file of Array.from(files)) {
        if (next.length >= 5) { setErr("Maximum 5 attachments per follow-up"); break; }
        if (!isSupportedMediaFile(file)) { setErr(`${file.name} is not an image, PDF or video`); continue; }
        const dataUrl = await fileToDataUrl(file);
        const uploaded = await uploadMediaFile(dataUrl, file.name);
        if (!uploaded) { setErr(`Could not upload ${file.name} — retry`); continue; }
        const type: FollowupAttachmentType = mediaKindForFile(file) === "video" ? "video" : mediaKindForFile(file) === "pdf" ? "pdf" : "image";
        next.push({ name: uploaded.name || file.name, type, url: uploaded.url });
      }
      setAttachments(next);
    } catch (e: any) {
      setErr(String(e?.message || "Could not upload attachment"));
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    if (!text.trim() && !attachments.length) { setErr("Write a comment or attach a file"); return; }
    setErr("");
    setBusy(true);
    try {
      const iso = nextAt ? new Date(nextAt).toISOString() : "";
      await add({ text: text.trim(), nextFollowUpAt: iso, attachments });
      setText("");
      setNextAt("");
      setAttachments([]);
      onChanged?.();
    } catch (e: any) {
      setErr(String(e?.message || "Could not add follow-up — retry"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border border-[var(--border-card)] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Follow-ups</h4>
        <span className="text-[10px] font-semibold text-[var(--text-tertiary)]">
          {followups.length} follow-up{followups.length === 1 ? "" : "s"}
        </span>
      </div>

      {loading && !followups.length ? (
        <p className="text-[11px] text-[var(--text-tertiary)]">Loading follow-ups…</p>
      ) : followups.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--border-card)] px-3 py-3 text-[11px] text-[var(--text-tertiary)]">
          No follow-ups yet — add the first comment below.
        </p>
      ) : (
        <ol className="max-h-[38vh] space-y-2 overflow-y-auto pr-1">
          {followups.map((f) => {
            const overdue = isFollowUpOverdue(f.nextFollowUpAt);
            return (
              <li key={f.id} className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)]/50 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-[var(--text-primary)]">{f.authorName || "Agent"}</span>
                  <span className="text-[10px] text-[var(--text-tertiary)]">{fmtIstDateTime(f.createdAt)}</span>
                </div>
                {f.text ? <p className="mt-1 whitespace-pre-wrap break-words text-xs text-[var(--text-primary)]">{f.text}</p> : null}
                {f.attachments?.length ? (
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">
                    {f.attachments.map((a, i) => (
                      <li key={`${a.url}-${i}`}>
                        <a href={a.url} target="_blank" rel="noreferrer"
                          className="inline-flex max-w-[220px] items-center gap-1 rounded-md border border-[var(--border-card)] bg-[var(--bg-card)] px-2 py-1 text-[10px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
                          <Paperclip className="h-3 w-3 shrink-0" />
                          <span className="truncate">{a.name}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {f.nextFollowUpAt ? (
                  <span className={`mt-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    overdue
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  }`}>
                    <Clock className="h-3 w-3" />
                    {overdue ? "Follow-up overdue · " : "Next follow-up · "}
                    {fmtIstDateTime(f.nextFollowUpAt)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      <div className="mt-3 space-y-2 border-t border-[var(--border-card)] pt-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={4000}
          placeholder="Add a follow-up comment…"
          className={INPUT}
          aria-label="Follow-up comment"
        />
        <div className="flex flex-wrap items-end gap-2">
          <label className="block min-w-[170px] flex-1">
            <span className="text-[9px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">Next follow-up (optional)</span>
            <input type="datetime-local" value={nextAt} onChange={(e) => setNextAt(e.target.value)} className={`${INPUT} mt-0.5`} aria-label="Next follow-up date and time" />
          </label>
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-card)] px-2.5 py-1.5 text-[11px] font-semibold hover:bg-[var(--bg-input)]">
            <Paperclip className="h-3.5 w-3.5" />
            {uploading ? "Uploading…" : "Attach"}
            <input type="file" multiple accept="image/*,video/*,application/pdf,.pdf" className="hidden" disabled={uploading || busy}
              onChange={(e) => { void uploadFiles(e.target.files); e.target.value = ""; }} aria-label="Attach follow-up files" />
          </label>
          <Button size="sm" variant="primary" disabled={busy || uploading || (!text.trim() && !attachments.length)} onClick={() => { void submit(); }}>
            {busy ? "Posting…" : "Add follow-up"}
          </Button>
        </div>
        {attachments.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {attachments.map((a, i) => (
              <li key={`${a.url}-${i}`} className="inline-flex max-w-[240px] items-center gap-1 rounded-full border border-[var(--border-card)] bg-[var(--bg-card)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                <Paperclip className="h-3 w-3 shrink-0" />
                <span className="truncate">{a.name}</span>
                <button type="button" onClick={() => setAttachments((prev) => prev.filter((_, idx) => idx !== i))} aria-label={`Remove ${a.name}`} className="rounded-full p-0.5 text-zinc-400 hover:text-rose-500">
                  <X className="h-2.5 w-2.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {err ? <p className="text-[11px] font-semibold text-[var(--color-danger)]">{err}</p> : null}
        {error && !followups.length ? <p className="text-[11px] font-semibold text-[var(--color-danger)]">Could not load follow-ups.</p> : null}
      </div>
    </section>
  );
}
