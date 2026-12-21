"use client";

// SpecFlagChat — the ONE place a sales user answers a procurement/management
// spec flag on an item.
//
// Founder report 2026-11-27: procurement flagged an item, the sales staff
// only edited the spec field and the flag "got fixed automatically", so
// procurement never saw a reply. A spec flag now clears ONLY on this
// window's send (the corrected spec, text and/or attachments — all of it
// rides one save), or when the opener withdraws it, a decided rate
// resolves it, or the estimate is marked sent.
//
// Founder report 2026-12-02: the window carried TWO boxes — a pre-filled
// "Corrected spec" that never cleared the flag and a "Reply to Procurement"
// that did. There is ONE box now, labelled "Corrected spec": its text is
// stored on the item as the spec AND sent to the opener as the reply, so
// what sales types is exactly what procurement reads.
//
// AI required-spec flags (2026-12-21): each flag carries `origin: 'ai'` and
// its Product Line question. All open flags are listed; one editor is open
// at a time. An AI answer is appended to the item spec by the server as
// `Question: answer` (the whole spec is never replaced), and the closed
// record shows the AI chip + asked/reply in LoopCards.
// Backend mirror: founder-os_backend/src/modules/enquiries/loops-parts/pure.ts
// (no field-change auto-answer; a procurement spec draft stays with
// management until forwarded, so Sales only reads holder === 'sales').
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
  /** Sent only when the typed spec differs from the stored one (manual flags). */
  spec?: string;
  reply: string;
  media?: EnquiryMedia[];
}

export default function SpecFlagChat({ item, editable = true, onSend }: { item: EnquiryItem; editable?: boolean; onSend: (p: SpecFlagReply) => void }) {
  const draft = useAttachDraft();
  const [openId, setOpenId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sentId, setSentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Only spec requests transmitted to Sales are answerable here. A procurement
  // draft held by Management must never surface before it is forwarded.
  const flags = openLoops(item, "spec", "sales");
  if (flags.length === 0 || item.rateAvailable || (item as any).notAvailable) return null;

  const current = String(item.spec ?? "");
  const typed = text.trim();
  const active = flags.find((f) => f.id === openId) ?? null;
  const isAi = active?.origin === "ai";
  // A manual spec identical to the stored one is a confirmation, not a
  // correction: it still answers the flag, it just does not rewrite the field.
  // AI flags never replace the spec — the server folds the answer in.
  const changed = !!active && !isAi && !!typed && typed !== current.trim();
  const canSend = !!active && !busy && !draft.uploading && (!!typed || draft.files.length > 0);

  const start = (id: string) => {
    setText("");
    draft.clear();
    setOpenId(id);
  };
  const send = async () => {
    if (!canSend || !active) return;
    const flag = active;
    setBusy(true);
    try {
      await onSend({
        loopId: flag.id,
        ...(changed ? { spec: typed } : {}),
        reply: typed,
        media: draft.files.length ? draft.files.map((f) => ({ type: f.type, url: f.url, name: f.name })) : undefined,
      });
      setSentId(flag.id);
      setOpenId(null);
      setText("");
      draft.clear();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1.5 space-y-1.5">
      {flags.map((flag) => {
        const ai = flag.origin === "ai";
        const who = ai ? "AI spec check" : (DESK[flag.openedBy] || "Procurement");
        const sent = sentId === flag.id;
        const isOpen = openId === flag.id && editable;
        const placeholder = ai
          ? "Answer this required spec — e.g. the exact value the client confirmed"
          : current.trim()
            ? "Corrected spec — now: " + (current.length > 90 ? current.slice(0, 90) + "…" : current)
            : "Corrected spec the client asked for";
        return (
          <div key={flag.id} className="rounded-lg border border-red-500/30 bg-red-500/5 p-2 text-[11px] leading-relaxed">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <p className="font-extrabold text-red-500 uppercase tracking-wide text-[10px]">Spec Flagged</p>
              {ai && (
                <span className="px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide rounded-full border bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/30 whitespace-nowrap">AI flagged</span>
              )}
              <p className="text-[10px] text-[var(--text-tertiary)]">Flagged by {who}{fmtWhen(flag.openedAt) ? " · " + fmtWhen(flag.openedAt) : ""}</p>
            </div>
            <p className="mt-0.5 whitespace-pre-wrap text-[var(--text-secondary)]">{flag.text}</p>
            <AttachmentList files={(flag.media ?? []).map(toAttach)} />

            {!isOpen && (
              <>
                {sent ? (
                  <p className="mt-1 font-bold text-emerald-600 dark:text-emerald-400">
                    {ai ? "Answer sent — the flag clears." : `Corrected spec sent — the flag clears for ${who}.`}
                  </p>
                ) : (
                  <p className="mt-1 text-[var(--text-tertiary)]">
                    {(flag.media ?? []).length > 0
                      ? "The flag stays until you send the corrected spec — attach what the client shared in the same go."
                      : "The flag stays until you send the corrected spec — attach the client-shared reference if you have one."}
                  </p>
                )}
                {!sent && editable && (
                  <button type="button" onClick={() => start(flag.id)}
                    className="mt-1 px-2.5 py-1.5 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 font-bold text-[11px] rounded-lg cursor-pointer border border-red-500/30">
                    ✎ Corrected spec
                  </button>
                )}
              </>
            )}

            {isOpen && active && (
              <div className="mt-1.5 space-y-1.5">
                <div>
                  <label htmlFor={"sf-spec-" + flag.id} className="block text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">Corrected spec</label>
                  <textarea id={"sf-spec-" + flag.id} rows={3} value={text} onChange={(e) => setText(e.target.value)}
                    placeholder={placeholder}
                    className="w-full resize-y rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-2 py-1.5 text-[11px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-red-500/30" />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <AttachButton draft={draft} />
                  <button type="button" onClick={() => void send()} disabled={!canSend}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white font-bold text-[11px] rounded-lg cursor-pointer border-0 disabled:opacity-50">
                    {busy ? "Sending…" : ai ? "Send answer" : "Send to " + who}
                  </button>
                  <button type="button" onClick={() => setOpenId(null)} disabled={busy || draft.uploading}
                    className="px-2 py-1 font-bold text-[11px] rounded-lg cursor-pointer border-0 bg-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                    Cancel
                  </button>
                </div>
                <AttachmentList files={draft.files} onRemove={draft.remove} />
                <p className="text-[10px] text-[var(--text-tertiary)]">
                  {ai
                    ? "Saved on the item spec as Question: answer and visible to Management/Procurement — sending clears the flag."
                    : `Saved on the item and sent to ${who} — sending clears the flag.`}
                </p>
                {!canSend && !draft.uploading && (
                  <p className="text-[10px] text-[var(--text-tertiary)]">Type the corrected spec (or attach a reference) to clear the flag.</p>
                )}
                {draft.error && <p className="text-[10px] text-red-500">{draft.error}</p>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
