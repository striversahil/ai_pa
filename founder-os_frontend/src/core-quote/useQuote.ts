"use client";

// core-quote/useQuote.ts — one quotation's live detail + its write actions.
// Components get data and callbacks from here (they never fetch).
//
// Writes paint locally first (optimistic), then reconcile with the server
// response; a failure rolls back to the previous detail and refetches. This is
// the shared sales optimistic standard, extended to quotations.
import { useCallback, useRef } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import {
  addQuoteNote, cloneQuote, deleteQuoteAttachment, fetchQuote, fetchQuoteAudit,
  fetchQuoteNeighbors, fetchQuoteOrder, quoteAction, saveQuote, uploadQuoteAttachment,
} from "./api";
import type { DispatchContext, QuoteAuditRow, QuoteHeaderPatch, QuoteNeighbors, QuoteQueryParams } from "./api";
import { computeTotals } from "./document";
import type { CrmOrder } from "@/crm/types";
import type { CoreQuote, CoreQuoteItem, QuoteDetail } from "./types";

function withHeaderPatch(detail: QuoteDetail, patch: QuoteHeaderPatch & { items?: CoreQuoteItem[] }): QuoteDetail {
  const { items: patchedItems, ...headerPatch } = patch;
  const quote: CoreQuote = { ...detail.quote, ...headerPatch } as CoreQuote;
  let items = detail.items;
  if (Array.isArray(patchedItems)) items = patchedItems;
  const totals = computeTotals(items, {
    txDiscountMode: quote.txDiscountMode, txDiscountKind: quote.txDiscountKind,
    txDiscountValue: quote.txDiscountValue, shippingCharge: quote.shippingCharge,
    shippingGstPct: quote.shippingGstPct, roundOff: quote.roundOff,
  });
  return {
    ...detail,
    quote: { ...quote, subTotal: totals.subTotal, gstTotal: totals.gstTotal, total: totals.total, updatedAt: new Date().toISOString() },
    items,
  };
}

export function useQuote(id: string, navFilters?: QuoteQueryParams) {
  const query = useLiveQuery<QuoteDetail>(useCallback(() => fetchQuote(id), [id]), { events: ["core-quotes"], deps: [id] });
  const { refresh, setData } = query;
  const dataRef = useRef<QuoteDetail | null>(query.data);
  dataRef.current = query.data;
  const navKey = JSON.stringify(navFilters ?? null);
  const nav = useLiveQuery<QuoteNeighbors | null>(
    useCallback(() => (navFilters ? fetchQuoteNeighbors(id, navFilters) : Promise.resolve(null)), [id, navKey]),
    { events: ["core-quotes"], deps: [id, navKey] },
  );
  const refreshNav = nav.refresh;
  const soId = query.data?.quote.soId ?? "";
  const so = useLiveQuery<{ order: CrmOrder } | null>(
    useCallback(() => (soId ? fetchQuoteOrder(soId) : Promise.resolve(null)), [soId]),
    { events: ["crm", "core-quotes"], deps: [soId] },
  );
  const audit = useLiveQuery<{ rows: QuoteAuditRow[] }>(
    useCallback(() => fetchQuoteAudit(id), [id]),
    { events: ["core-quotes"], deps: [id] },
  );

  const save = useCallback(async (patch: QuoteHeaderPatch & { items?: CoreQuoteItem[] }) => {
    const before = dataRef.current;
    if (before) setData((prev) => (prev ? withHeaderPatch(prev, patch) : prev));
    try {
      const saved = await saveQuote(id, patch);
      setData(saved);
      refreshNav();
      return saved;
    } catch (e) {
      if (before) setData(before);
      refresh();
      refreshNav();
      throw e;
    }
  }, [id, refresh, refreshNav, setData]);

  const act = useCallback(async (action: "issue" | "send" | "accept" | "decline", reason = "", dispatch?: DispatchContext) => {
    const before = dataRef.current;
    if (before && action !== "accept") {
      const stamp = new Date().toISOString();
      const nextStatus = action === "issue" ? "issued" : action === "send" ? "sent" : "declined";
      setData((prev) => (prev ? {
        ...prev,
        quote: {
          ...prev.quote,
          status: nextStatus as CoreQuote["status"],
          ...(action === "send" ? { sentAt: stamp, issuedAt: prev.quote.issuedAt || stamp } : {}),
          ...(action === "decline" ? { declinedAt: stamp } : {}),
          updatedAt: stamp,
        },
      } : prev));
    }
    try {
      const r = await quoteAction(id, action, reason, dispatch);
      if (r?.quote) setData((prev) => (prev ? { ...prev, quote: { ...prev.quote, ...r.quote } } : prev));
      refresh();
      refreshNav();
      return r;
    } catch (e) {
      if (before) setData(before);
      refresh();
      refreshNav();
      throw e;
    }
  }, [id, refresh, refreshNav, setData]);

  return {
    ...query,
    /** The linked sales order (null while loading or when the quote has none). */
    order: so.data?.order ?? null,
    /** The quote's own core_log audit trail, newest first. */
    audit: audit.data?.rows ?? [],
    /** Previous/next quote in the current filtered list (null when no nav context). */
    neighbors: nav.data,
    refreshNeighbors: refreshNav,
    saveItems: (items: CoreQuoteItem[]) => save({ items }),
    saveHeader: (patch: QuoteHeaderPatch) => save(patch),
    clone: () => cloneQuote(id),
    uploadAttachment: async (file: File, kind = "other") => {
      const r = await uploadQuoteAttachment(id, file, kind);
      refresh();
      return r;
    },
    deleteAttachment: async (attachmentId: string) => {
      const before = dataRef.current;
      if (before) setData((prev) => (prev ? { ...prev, attachments: (prev.attachments ?? []).filter((a) => a.id !== attachmentId) } : prev));
      try {
        const r = await deleteQuoteAttachment(id, attachmentId);
        refresh();
        return r;
      } catch (e) {
        if (before) setData(before);
        refresh();
        throw e;
      }
    },
    addNote: async (text: string, nextFollowUpAt = "") => {
      const temp = { id: `tmp-${Date.now()}`, quoteId: id, author: "You", text, kind: "note" as const, at: new Date().toISOString(), nextFollowUpAt };
      if (dataRef.current) setData((prev) => (prev ? { ...prev, comments: [...(prev.comments ?? []), temp] } : prev));
      try {
        const r = await addQuoteNote(id, text, nextFollowUpAt);
        setData((prev) => (prev ? {
          ...prev,
          comments: [...(prev.comments ?? []).filter((c) => c.id !== temp.id), r.comment],
        } : prev));
        refresh();
        return r;
      } catch (e) {
        if (dataRef.current) setData((prev) => (prev ? { ...prev, comments: (prev.comments ?? []).filter((c) => c.id !== temp.id) } : prev));
        throw e;
      }
    },
    act,
  };
}
