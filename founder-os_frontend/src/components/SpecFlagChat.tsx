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
// that did. There is ONE box now, labelled "Corrected spec".
//
// AI required-spec flags (2026-12-21): ONE consolidated flag per item+product
// lists every required spec line by line with its own input. One Save answers
// every line; the server appends each `Question: answer` to the item spec and
// keeps the single flag open only for lines still unanswered.
// Backend mirror: founder-os_backend/src/modules/enquiries/ai-spec-flags.ts
// (partial answers keep the flag open; it closes once every line is answered).
import React, { useState } from "react";
import type { EnquiryItem, EnquiryMedia, LoopRecord } from "@/types";
import type { ThreadAttachment } from "@/enquiry-threads/types";
import { AttachButton, AttachmentList, useAttachDraft } from "@/components/enquiry-threads/Attachments";
import { openLoops } from "@/enquiry/loops";

const DESK: Record<string, string> = { procurement: "Procurement", management: "Management", sales: "Sales" };
const norm = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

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
  /** AI consolidated flag: per-line answers, applied in one save. */
  answers?: { key?: string; question?: string; answer: string }[];
}

function aiLines(flag: LoopRecord): { key: string; question: string; answer?: string }[] {
  const raw = Array.isArray((flag as any)?.specItems) ? (flag as any).specItems : [];
  if (raw.length > 0) {
    return raw
      .map((x: any) => ({
        key: String(x?.key ?? ""),
        question: String(x?.question ?? ""),
        ...(String(x?.answer ?? "").trim() ? { answer: String(x.answer) } : {}),
      }))
      .filter((x: any) => !!x.question);
  }
  const text = String(flag.text ?? "").trim();
  return text ? [{ key: String(flag.specKey ?? ""), question: text }] : [];
}

export default function SpecFlagChat({ item, editable = true, onSend }: { item: EnquiryItem; editable?: boolean; onSend: (p: SpecFlagReply) => void }) {
  const draft = useAttachDraft();
  const aiDraft = useAttachDraft();
  const [openId, setOpenId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sentId, setSentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiAnswers, setAiAnswers] = useState<Record<string, string>>({});
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiErr, setAiErr] = useState<string | null>(null);
  const [aiSaved, setAiSaved] = useState<string | null>(null);

  // Only spec requests transmitted to Sales are answerable here. A procurement
  // draft held by Management must never surface before it is forwarded.
  const flags = openLoops(item, "spec", "sales");
  if (flags.length === 0 || item.rateAvailable || (item as any).notAvailable) return null;
  const aiFlags = flags.filter((f) => f.origin === "ai");
  const manualFlags = flags.filter((f) => f.origin !== "ai");

  const current = String(item.spec ?? "");
  const typed = text.trim();
  const active = manualFlags.find((f) => f.id === openId) ?? null;
  const changed = !!active && !!typed && typed !== current.trim();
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

  const aiKey = (flagId: string, line: { key: string; question: string }) =>
    `${flagId}::${line.key || norm(line.question)}`;

  const sendAi = async (flag: LoopRecord) => {
    if (aiBusy || !editable) return;
    const lines = aiLines(flag).filter((l) => !String(l.answer ?? "").trim());
    const answers = lines
      .map((line) => ({ key: line.key, question: line.question, answer: String(aiAnswers[aiKey(flag.id, line)] ?? "").trim() }))
      .filter((a) => !!a.answer);
    if (answers.length === 0) return;
    setAiErr(null);
    setAiBusy(flag.id);
    try {
      await onSend({
        loopId: flag.id,
        reply: answers.map((a) => `${a.question}: ${a.answer}`).join("\n"),
        answers,
        media: aiDraft.files.length ? aiDraft.files.map((f) => ({ type: f.type, url: f.url, name: f.name })) : undefined,
      });
      setAiSaved(flag.id);
      setAiAnswers((prev) => {
        const next = { ...prev };
        for (const a of answers) {
          const line = lines.find((l) => (l.key && l.key === a.key) || norm(l.question) === norm(a.question));
          if (line) delete next[aiKey(flag.id, line)];
        }
        return next;
      });
      aiDraft.clear();
    } catch (e: any) {
      setAiErr(String(e?.message ?? e ?? "Could not save answers"));
    } finally {
      setAiBusy(null);
    }
  };

  return (
    <div className="mt-1.5 space-y-1.5">
      {aiFlags.map((flag) => {
        const lines = aiLines(flag);
        const unanswered = lines.filter((l) => !String(l.answer ?? "").trim());
        const canSendAi = editable && !aiBusy && !aiDraft.uploading
          && unanswered.some((line) => !!String(aiAnswers[aiKey(flag.id, line)] ?? "").trim());
        return (
          <div key={flag.id} className="rounded-lg border border-red-500/30 bg-red-500/5 p-2 text-[11px] leading-relaxed">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <p className="font-extrabold text-red-500 uppercase tracking-wide text-[10px]">Spec Flagged</p>
              <span className="px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide rounded-full border bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/30 whitespace-nowrap">AI flagged</span>
              <p className="text-[10px] text-[var(--text-tertiary)]">Flagged by AI spec check{fmtWhen(flag.openedAt) ? " · " + fmtWhen(flag.openedAt) : ""}</p>
            </div>
            <div className="mt-1 space-y-1">
              {lines.map((line, li) => {
                const answered = String(line.answer ?? "").trim();
                const key = aiKey(flag.id, line);
                return (
                  <div key={key} className="rounded-md border border-[var(--border-card)]/70 bg-[var(--bg-card)]/50 px-2 py-1.5">
                    <p className="whitespace-pre-wrap text-[var(--text-secondary)]">{li + 1}. {line.question}</p>
                    {answered ? (
                      <p className="mt-0.5 font-semibold text-emerald-600 dark:text-emerald-400">✓ {answered}</p>
                    ) : editable ? (
                      <textarea
                        rows={1}
                        value={aiAnswers[key] ?? ""}
                        onChange={(e) => setAiAnswers((prev) => ({ ...prev, [key]: e.target.value }))}
                        placeholder="Type the value the client confirmed"
                        className="mt-1 w-full resize-y rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-red-500/30"
                      />
                    ) : (
                      <p className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">Waiting for the sales answer.</p>
                    )}
                  </div>
                );
              })}
            </div>
            {editable && unanswered.length > 0 && (
              <div className="mt-1.5 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <AttachButton draft={aiDraft} />
                  <button type="button" onClick={() => void sendAi(flag)} disabled={!canSendAi}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white font-bold text-[11px] rounded-lg cursor-pointer border-0 disabled:opacity-50">
                    {aiBusy === flag.id ? "Sending…" : "Send answers"}
                  </button>
                </div>
                <AttachmentList files={aiDraft.files} onRemove={aiDraft.remove} />
                <p className="text-[10px] text-[var(--text-tertiary)]">
                  Saved on the item spec as Question: answer — the flag closes once every line is answered.
                </p>
              </div>
            )}
            {unanswered.length === 0 && (
              <p className="mt-1 font-bold text-emerald-600 dark:text-emerald-400">All required specs answered — the flag closes.</p>
            )}
            {aiSaved === flag.id && aiErr === null && <p className="mt-1 text-[10px] text-[var(--text-tertiary)]">Answers saved.</p>}
            {aiErr && <p className="mt-1 text-[10px] text-red-500">{aiErr}</p>}
          </div>
        );
      })}

      {manualFlags.map((flag) => {
        const who = DESK[flag.openedBy] || "Procurement";
        const sent = sentId === flag.id;
        const isOpen = openId === flag.id && editable;
        const placeholder = current.trim()
          ? "Corrected spec — now: " + (current.length > 90 ? current.slice(0, 90) + "…" : current)
          : "Corrected spec the client asked for";
        return (
          <div key={flag.id} className="rounded-lg border border-red-500/30 bg-red-500/5 p-2 text-[11px] leading-relaxed">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <p className="font-extrabold text-red-500 uppercase tracking-wide text-[10px]">Spec Flagged</p>
              <p className="text-[10px] text-[var(--text-tertiary)]">Flagged by {who}{fmtWhen(flag.openedAt) ? " · " + fmtWhen(flag.openedAt) : ""}</p>
            </div>
            <p className="mt-0.5 whitespace-pre-wrap text-[var(--text-secondary)]">{flag.text}</p>
            <AttachmentList files={(flag.media ?? []).map(toAttach)} />

            {!isOpen && (
              <>
                {sent ? (
                  <p className="mt-1 font-bold text-emerald-600 dark:text-emerald-400">Corrected spec sent — the flag clears for {who}.</p>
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
                    {busy ? "Sending…" : "Send to " + who}
                  </button>
                  <button type="button" onClick={() => setOpenId(null)} disabled={busy || draft.uploading}
                    className="px-2 py-1 font-bold text-[11px] rounded-lg cursor-pointer border-0 bg-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                    Cancel
                  </button>
                </div>
                <AttachmentList files={draft.files} onRemove={draft.remove} />
                <p className="text-[10px] text-[var(--text-tertiary)]">Saved on the item and sent to {who} — sending clears the flag.</p>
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
