"use client";

import { useEffect, useRef } from "react";
import type { QuoteDocument } from "./document";
import type { QuoteTemplate } from "./types";
import { quotePdfBytes } from "./print";
import { getTiming, saveSnapshot } from "@/integrations/messaging";

/** Keep a versioned PDF ready for scheduled WhatsApp delivery. The server
 * holds a message if this browser-generated snapshot is not available. */
export function useQuotePdfSnapshot(args: {
  quoteId: string;
  updatedAt: string;
  status: string;
  quoteNo: string;
  canWrite: boolean;
  doc: QuoteDocument | null;
  template: QuoteTemplate | null;
}) {
  const done = useRef("");
  const { quoteId, updatedAt, status, quoteNo, canWrite, doc, template } = args;
  useEffect(() => {
    if (!canWrite || !doc || !template || status !== "sent") return;
    const key = `${quoteId}:${updatedAt}`;
    if (done.current === key) return;
    let cancelled = false;
    void (async () => {
      try {
        const timing = await getTiming(quoteId);
        if (cancelled || !timing.needsPdf) return;
        const bytes = await quotePdfBytes(doc, template);
        const form = new FormData();
        form.append("version", updatedAt);
        form.append("file", new Blob([bytes], { type: "application/pdf" }), `${quoteNo || "quotation"}.pdf`);
        await saveSnapshot(quoteId, form);
        done.current = key;
      } catch { /* the server holds delivery until a valid snapshot is available */ }
    })();
    return () => { cancelled = true; };
  }, [canWrite, doc, template, quoteId, updatedAt, status, quoteNo]);
}
