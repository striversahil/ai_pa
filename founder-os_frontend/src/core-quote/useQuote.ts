"use client";

// core-quote/useQuote.ts — one quotation's live detail + its write actions.
// Components get data and callbacks from here (they never fetch).
import { useCallback } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { addQuoteNote, fetchQuote, quoteAction, saveQuote } from "./api";
import type { CoreQuoteItem, QuoteDetail } from "./types";

export function useQuote(id: string) {
  const query = useLiveQuery<QuoteDetail>(useCallback(() => fetchQuote(id), [id]), { events: ["core-quotes"], deps: [id] });
  const { refresh } = query;
  const after = useCallback(async <T,>(p: Promise<T>): Promise<T> => { const r = await p; refresh(); return r; }, [refresh]);
  return {
    ...query,
    saveItems: (items: CoreQuoteItem[]) => after(saveQuote(id, { items })),
    saveHeader: (patch: Parameters<typeof saveQuote>[1]) => after(saveQuote(id, patch)),
    addNote: (text: string) => after(addQuoteNote(id, text)),
    act: (action: "issue" | "send" | "accept" | "decline", reason = "") => after(quoteAction(id, action, reason)),
  };
}
