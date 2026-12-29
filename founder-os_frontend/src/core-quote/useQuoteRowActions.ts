"use client";

// useQuoteRowActions — row-level Calls + Quick Update writes on Quotes.
// Keeps the API calls out of the table component; the board only wires refresh.
import { useCallback, useState } from "react";
import { addQuoteNote, requestQuoteCall } from "./api";

export interface RowNotice { tone: "ok" | "err"; text: string }

export function useQuoteRowActions(onChanged: () => void) {
  const [callBusy, setCallBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<RowNotice | null>(null);

  const callQuote = useCallback(async (quoteId: string) => {
    if (callBusy) return;
    setCallBusy(quoteId);
    setNotice(null);
    try {
      const r = await requestQuoteCall(quoteId);
      setNotice({ tone: "ok", text: `Call sent to ${r.device || "your Auto Dialer phone"} — dialing ${r.command.phone}.` });
    } catch (e: any) {
      setNotice({ tone: "err", text: e?.message || "Could not trigger the Auto Dialer call." });
    } finally {
      setCallBusy(null);
    }
  }, [callBusy]);

  const saveFollowup = useCallback(async (quoteId: string, text: string, nextFollowUpAt: string) => {
    await addQuoteNote(quoteId, text, nextFollowUpAt);
    setNotice({ tone: "ok", text: "Follow-up saved — analysis queued." });
    onChanged();
  }, [onChanged]);

  return { callBusy, callQuote, saveFollowup, notice, clearNotice: () => setNotice(null) };
}
