"use client";

// QuoteEditDetails — the complete "Edit Details" editor: the shared four
// sections, quote-level attachments and the save action. Customer picks save
// immediately (existing behaviour); every other edit commits on Save details.
import React, { useEffect, useMemo, useState } from "react";
import { Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui";
import type { ClientSearchHit } from "@/client-link/api";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import type { CoreQuote, CoreQuoteItem, QuoteDetail } from "@/core-quote/types";
import type { QuoteHeaderPatch } from "@/core-quote/api";
import { clientHitFromQuote, draftFromQuote, draftPayload, type QuoteDraft } from "@/core-quote/draft";
import QuoteDraftEditor from "./QuoteDraftEditor";

const LABEL = "text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]";

export default function QuoteEditDetails({
  detail, busy, onSave, onSaved, onPickCustomer, onUploadAttachment, onDeleteAttachment,
}: {
  detail: QuoteDetail;
  busy: boolean;
  onSave: (patch: QuoteHeaderPatch & { items: CoreQuoteItem[] }) => Promise<void> | void;
  /** Called after a successful save (the drawer returns to the Document tab). */
  onSaved?: () => void;
  onPickCustomer: (hit: ClientSearchHit) => Promise<CoreQuote | null | void>;
  onUploadAttachment: (file: File) => Promise<unknown>;
  onDeleteAttachment: (id: string) => Promise<unknown>;
}) {
  const { quote, template } = detail;
  const storedDraft = useMemo(() => draftFromQuote(quote, detail.items, template), [quote, detail.items, template]);
  const [draft, setDraft] = useState<QuoteDraft>(storedDraft);
  const [picker, setPicker] = useState<ClientSearchHit | null>(() => clientHitFromQuote(quote));
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    setDraft(storedDraft);
    setPicker(clientHitFromQuote(quote));
    // Reset drafts only when the stored header revision changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote.id, quote.updatedAt]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(storedDraft), [draft, storedDraft]);
  useUnsavedWork(`quote-edit:${quote.id}`, dirty && !busy);

  const pickCustomer = async (hit: ClientSearchHit | null) => {
    if (!hit) { setPicker(null); setDraft((d) => ({ ...d, header: { ...d.header, customerId: "" } })); return; }
    setErr("");
    setPicker(hit);
    try {
      const updated = await onPickCustomer(hit);
      if (updated) setDraft(draftFromQuote(updated, draft.items, template));
      else setDraft((d) => ({ ...d, header: { ...d.header, customerId: hit.id, clientName: hit.name } }));
    } catch (e: any) {
      setErr(String(e?.message || "Could not link client"));
    }
  };

  const upload = async (file: File | null) => {
    if (!file) return;
    setUploading(true); setErr("");
    try { await onUploadAttachment(file); } catch (e: any) { setErr(String(e?.message || "Upload failed")); } finally { setUploading(false); }
  };

  const save = async () => {
    setErr("");
    setStatus(null);
    setSaving(true);
    try {
      await onSave(draftPayload(draft));
      setStatus({ tone: "ok", text: "Details saved." });
      // Let the confirmation sit directly under the Save button for a beat,
      // then return the drawer to the Document tab automatically.
      window.setTimeout(() => onSaved?.(), 350);
    } catch (e: any) {
      setStatus({ tone: "err", text: String(e?.message || "Save failed") });
    } finally {
      setSaving(false);
    }
  };

  const attachments = detail.attachments ?? [];

  return (
    <div className="space-y-4">
      {quote.status === "draft" ? (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
          Draft quotation — check the price for every item, then save and use <b>Send quotation</b> to make it the active sent quote.
        </div>
      ) : null}
      {err ? <p className="text-xs font-semibold text-[var(--color-danger)]">{err}</p> : null}

      <QuoteDraftEditor
        draft={draft}
        onChange={setDraft}
        template={template}
        picker={picker}
        onPickCustomer={pickCustomer}
        busy={busy}
      />

      <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className={LABEL}>Attachments (carried to the Sales Order)</h4>
          <label className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-card)] px-2.5 py-1.5 text-[11px] font-semibold hover:bg-[var(--bg-input)] sm:w-auto">
            <Paperclip className="h-3.5 w-3.5" />
            {uploading ? "Uploading…" : "Add attachment"}
            <input type="file" accept="application/pdf,image/*" className="hidden" disabled={uploading || busy}
              onChange={(e) => { void upload(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          </label>
        </div>
        {attachments.length === 0 ? (
          <p className="text-[11px] text-[var(--text-tertiary)]">No quote attachments yet — attach customer PO / specs here.</p>
        ) : (
          <ul className="space-y-1.5">
            {attachments.map((a) => (
              <li key={a.id} className="flex items-center gap-2 text-xs">
                <a href={a.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-medium text-indigo-600 hover:underline dark:text-indigo-400" title={a.name}>
                  {a.name || "Attachment"}
                </a>
                <button type="button" disabled={busy} onClick={() => void onDeleteAttachment(a.id)} aria-label={`Delete ${a.name}`}
                  className="rounded p-1 text-[var(--text-tertiary)] hover:text-[var(--color-danger)] disabled:opacity-50">
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-col items-stretch gap-1.5 border-t border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:mx-0 md:items-end md:border-0 md:bg-transparent md:p-0">
        <Button size="sm" variant="primary" disabled={busy || saving} onClick={() => { void save(); }} className="w-full sm:w-auto">
          {saving ? "Saving…" : "Save details"}
        </Button>
        {status ? (
          <p role="status" className={`text-[11px] font-semibold ${status.tone === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--color-danger)]"}`}>
            {status.text}
          </p>
        ) : null}
      </div>
    </div>
  );
}
