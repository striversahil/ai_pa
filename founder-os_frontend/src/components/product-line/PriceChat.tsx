"use client";

// PriceChat — the "run query → final price" engine. A dedicated price chat (not
// the global Copilot): type or paste a spec, the model maps it to a catalogue
// product + spec values and returns concrete price rows; Apply writes them
// through the same import path as a paste.
import React, { useRef, useState } from "react";
import { Send, Sparkles } from "lucide-react";
import { Drawer } from "@/components/ui";
import { productLineApi } from "@/product-line/api";
import type { PriceChatRow } from "@/product-line/types";
import { field, fmtINR, ghostBtn, label, primaryBtn } from "../product-line-dashboard/helpers";

interface Msg { role: "user" | "assistant"; content: string }

export default function PriceChat({ kind, onClose, onApply }: {
  kind: "vendor" | "selling";
  onClose: () => void;
  onApply: (rows: PriceChatRow[]) => Promise<void>;
}) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [rows, setRows] = useState<PriceChatRow[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const title = kind === "selling" ? "Sales rate · price chat" : "Vendor rate · price chat";

  const send = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    const next: Msg[] = [...messages, { role: "user", content: text }];
    setMessages(next); setDraft(""); setErr(null); setBusy(true); setRows([]);
    try {
      const reply = await productLineApi.priceChat(kind, next);
      setMessages([...next, { role: "assistant", content: reply.message }]);
      setRows(reply.rows ?? []);
    } catch (e) {
      setErr(String((e as any)?.message ?? "Price chat failed"));
    } finally {
      setBusy(false);
      requestAnimationFrame(() => endRef.current?.scrollIntoView({ behavior: "smooth" }));
    }
  };

  const apply = async () => {
    if (!rows.length) return;
    setApplying(true); setErr(null);
    try { await onApply(rows); setNote(`Applied ${rows.length} row${rows.length === 1 ? "" : "s"}.`); setRows([]); }
    catch (e) { setErr(String((e as any)?.message ?? "Apply failed")); }
    finally { setApplying(false); }
  };

  return (
    <Drawer title={title} subtitle="Describe the item + specs; the model returns the price rows to apply." onClose={onClose} width="max-w-xl">
      <div className="flex h-full min-h-0 flex-col gap-3">
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/30 p-3">
          {messages.length === 0 ? (
            <p className="text-[11px] text-[var(--text-tertiary)]">
              e.g. “MS angle 50x50x6, 6 m length, GI — vendor rate?” or paste a list of items.
            </p>
          ) : messages.map((m, i) => (
            <div key={i} className={`max-w-[85%] rounded-xl px-3 py-2 text-[12px] ${m.role === "user" ? "ml-auto bg-[var(--color-brand-indigo)] text-white" : "bg-[var(--bg-card)] text-[var(--text-primary)]"}`}>
              {m.content}
            </div>
          ))}
          {busy ? <p className="text-[11px] text-[var(--text-tertiary)] animate-pulse">Thinking…</p> : null}
          <div ref={endRef} />
        </div>

        {rows.length ? (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-2 space-y-1">
            <span className={label}>Proposed {kind === "selling" ? "selling prices" : "vendor rates"} ({rows.length})</span>
            {rows.map((r, i) => (
              <div key={i} className="flex items-center gap-2 text-[11px]">
                <span className="font-semibold text-[var(--text-primary)]">{r.product}</span>
                <span className="font-mono text-[var(--text-tertiary)] truncate">{Object.entries(r.attrs).map(([k, v]) => `${k}=${v}`).join(" ")}</span>
                <span className="ml-auto font-bold tabular-nums">{fmtINR(r.price)}</span>
              </div>
            ))}
            <button type="button" className={primaryBtn} disabled={applying} onClick={() => void apply()}>
              <Sparkles size={13} /> {applying ? "Applying…" : "Apply these prices"}
            </button>
          </div>
        ) : null}

        {err ? <div className="text-xs font-semibold text-[var(--color-danger)]">{err}</div> : null}
        {note ? <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{note}</div> : null}

        <div className="flex items-end gap-2">
          <textarea
            className={`${field} h-20 flex-1`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
            placeholder="Type or paste a spec…"
          />
          <button type="button" className={primaryBtn} disabled={busy || !draft.trim()} onClick={() => void send()}>
            <Send size={13} /> Send
          </button>
          <button type="button" className={ghostBtn} onClick={() => { setMessages([]); setRows([]); setErr(null); setNote(null); }}>Clear</button>
        </div>
      </div>
    </Drawer>
  );
}
