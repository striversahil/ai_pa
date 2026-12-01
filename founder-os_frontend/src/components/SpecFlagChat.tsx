"use client";

// SpecFlagChat — the ONE place a sales user answers a procurement/management
// spec flag on an item.
//
// Founder report 2026-11-27: procurement flagged an item, the sales staff
// only edited the spec field and the flag "got fixed automatically", so
// procurement never saw a reply. A spec flag now clears ONLY on this
// window's reply (text and/or attachments — the corrected spec rides the
// same save), or when the opener withdraws it, a decided rate resolves it,
// or the estimate is marked sent.
// Backend mirror: founder-os_backend/src/modules/enquiries/loops-parts/pure.ts
// (no field-change auto-answer; defaultHolder('spec') === 'sales').
import React, { useState } from "react";
import type { EnquiryItem, EnquiryMedia } from "@/types";
import type { ThreadAttachment } from "@/enquiry-threads/types";
import { AttachButton, AttachmentList, useAttachDraft } from "@/components/enquiry-threads/Attachments";
import { openLoops } from "@/enquiry/loops";

const DESK: Record<string, string> = { procurement: "Procurement", management: "Management", sales: "Sales" };

const toAttach = (m: EnquiryMedia): ThreadAttachment => ({ url: m.url, name: m.name || "attachment", type: m.type });

function fmtWhen(at?: string): string {
  if (!at) return "";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export interface SpecFlagReply {
  loopId: string;
  /** Sent only when the seller actually changed the spec text. */
  spec?: string;
  reply: string;
  media?: EnquiryMedia[];
}

export default function SpecFlagChat({ item, editable = true, onSend }: { item: EnquiryItem; editable?: boolean; onSend: (p: SpecFlagReply) => void }) {
  const draft = useAttachDraft();
  const [open, setOpen] = useState(false);
  const [reply, setReply] = useState("");
  const [spec, setSpec] = useState(String(item.spec ?? ""));
  const [sentId, setSentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const flag = openLoops(item, "spec")[0];
  if (!flag || item.rateAvailable || (item as any).notAvailable) return null;

  const who = DESK[flag.openedBy] || "Procurement";
  const current = String(item.spec ?? "");
  const changed = spec.trim() !== current.trim();
  const canSend = !busy && !draft.uploading && (!!reply.trim() || draft.files.length > 0);
  const sent = sentId === flag.id;

  const start = () => { setSpec(current); setReply(""); setOpen(true); };
  const send = async () => {
    if (!canSend) return;
    setBusy(true);
    try {
      await onSend({
        loopId: flag.id,
        ...(changed ? { spec } : {}),
        reply: reply.trim(),
        media: draft.files.length ? draft.files.map((f) => ({ type: f.type, url: f.url, name: f.name })) : undefined,
      });
      setSentId(flag.id);
      setOpen(false);
      setReply("");
      draft.clear();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1.5 rounded-lg border border-red-500/30 bg-red-500/5 p-2 text-[11px] leading-relaxed">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <p className="font-extrabold text-red-500 uppercase tracking-wide text-[10px]">Spec Flagged</p>
        <p className="text-[10px] text-[var(--text-tertiary)]">Flagged by {who}{fmtWhen(flag.openedAt) ? " · " + fmtWhen(flag.openedAt) : ""}</p>
      </div>
      <p className="mt-0.5 whitespace-pre-wrap text-[var(--text-secondary)]">{flag.text}</p>
      <AttachmentList files={(flag.media ?? []).map(toAttach)} />

      {!open && (
        <>
          {sent ? (
            <p className="mt-1 font-bold text-emerald-600 dark:text-emerald-400">Reply sent — the flag clears for procurement.</p>
          ) : (
            <p className="mt-1 text-[var(--text-tertiary)]">
              {(flag.media ?? []).length > 0
                ? "The flag stays until you reply — attach what the client shared and correct the spec in the same go."
                : "The flag stays until you reply — attach the client-shared reference and correct the spec in the same go."}
            </p>
          )}
          {!sent && editable && (
            <button type="button" onClick={start}
              className="mt-1 px-2.5 py-1.5 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 font-bold text-[11px] rounded-lg cursor-pointer border border-red-500/30">
              ✎ Fix spec
            </button>
          )}
        </>
      )}

      {open && editable && (
        <div className="mt-1.5 space-y-1.5">
          <div>
            <label htmlFor={"sf-spec-" + flag.id} className="block text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">Corrected spec</label>
            <textarea id={"sf-spec-" + flag.id} rows={2} value={spec} onChange={(e) => setSpec(e.target.value)}
              className="w-full resize-y rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-2 py-1.5 text-[11px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-red-500/30" />
          </div>
          <div>
            <label htmlFor={"sf-reply-" + flag.id} className="block text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">Reply to {who}</label>
            <textarea id={"sf-reply-" + flag.id} rows={2} value={reply} onChange={(e) => setReply(e.target.value)}
              placeholder="What you changed and why — procurement reads this with the flag."
              className="w-full resize-y rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-2 py-1.5 text-[11px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-red-500/30" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <AttachButton draft={draft} />
            <button type="button" onClick={() => void send()} disabled={!canSend}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white font-bold text-[11px] rounded-lg cursor-pointer border-0 disabled:opacity-50">
              {busy ? "Sending…" : "Send reply"}
            </button>
            <button type="button" onClick={() => setOpen(false)} disabled={busy || draft.uploading}
              className="px-2 py-1 font-bold text-[11px] rounded-lg cursor-pointer border-0 bg-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
              Cancel
            </button>
          </div>
          <AttachmentList files={draft.files} onRemove={draft.remove} />
          {!canSend && !draft.uploading && (
            <p className="text-[10px] text-[var(--text-tertiary)]">Add a line (or a photo) — the spec edit alone will not clear the flag.</p>
          )}
          {draft.error && <p className="text-[10px] text-red-500">{draft.error}</p>}
        </div>
      )}
    </div>
  );
}

