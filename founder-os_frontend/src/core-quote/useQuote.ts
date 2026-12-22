"use client";

// core-quote/useQuote.ts — one quotation's live detail + its write actions.
// Components get data and callbacks from here (they never fetch).
//
// A quote that owns a sales order ALSO carries that order: a quote accepted
// from a legacy Zoho estimate renders the floor's own sheet (its CrmSoItem
// rows, quantities and GST), so the two documents can never disagree.
import { useCallback } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { addQuoteNote, deleteQuoteAttachment, fetchQuote, fetchQuoteAudit, fetchQuoteOrder, quoteAction, saveQuote, uploadQuoteAttachment } from "./api";
import type { DispatchContext, QuoteAuditRow } from "./api";
import type { CrmOrder } from "@/crm/types";
import type { CoreQuoteItem, QuoteDetail } from "./types";

export function useQuote(id: string) {
  const query = useLiveQuery<QuoteDetail>(useCallback(() => fetchQuote(id), [id]), { events: ["core-quotes"], deps: [id] });
  const { refresh } = query;
  const after = useCallback(async <T,>(p: Promise<T>): Promise<T> => { const r = await p; refresh(); return r; }, [refresh]);
  const soId = query.data?.quote.soId ?? "";
  const so = useLiveQuery<{ order: CrmOrder } | null>(
    useCallback(() => (soId ? fetchQuoteOrder(soId) : Promise.resolve(null)), [soId]),
    { events: ["crm", "core-quotes"], deps: [soId] },
  );
  const audit = useLiveQuery<{ rows: QuoteAuditRow[] }>(
    useCallback(() => fetchQuoteAudit(id), [id]),
    { events: ["core-quotes"], deps: [id] },
  );
  return {
    ...query,
    /** The linked sales order (null while loading or when the quote has none). */
    order: so.data?.order ?? null,
    /** The quote's own core_log audit trail, newest first. */
    audit: audit.data?.rows ?? [],
    saveItems: (items: CoreQuoteItem[]) => after(saveQuote(id, { items })),
    saveHeader: (patch: Parameters<typeof saveQuote>[1]) => after(saveQuote(id, patch)),
    uploadAttachment: async (file: File, kind = "other") => {
      const r = await uploadQuoteAttachment(id, file, kind);
      refresh();
      return r;
    },
    deleteAttachment: async (attachmentId: string) => {
      const r = await deleteQuoteAttachment(id, attachmentId);
      refresh();
      return r;
    },
    addNote: (text: string) => after(addQuoteNote(id, text)),
    act: (action: "issue" | "send" | "accept" | "decline", reason = "", dispatch?: DispatchContext) =>
      after(quoteAction(id, action, reason, dispatch)),
  };
}