"use client";

// useQuoteAnalysisCopy — all clipboard work for the Quotes follow-up analyzer:
// exports the current filtered+sorted list across every page, builds the copy
// text (pure copy.ts), and keeps the editable prompt in localStorage.
import { useCallback, useRef, useState } from "react";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { copyText } from "@/integrations/gateway-copy";
import {
  buildAnalyticsText, buildFilteredQuotesText, buildPromptPlusQuotesText, buildQuotePrompt,
  DEFAULT_QUOTE_PROMPT, QUOTE_PROMPT_STORAGE_KEY,
} from "./copy";
import { fetchQuoteExport, type QuoteQueryParams } from "./api";

export type QuoteCopyKind = "prompt" | "filtered" | "analytics" | "combined";

const LABEL: Record<QuoteCopyKind, string> = {
  prompt: "Prompt",
  filtered: "Filtered quotes",
  analytics: "Analytics",
  combined: "Prompt + quotes",
};

export function useQuoteAnalysisCopy(filters: QuoteQueryParams) {
  const [storedTemplate, setStoredTemplate] = useLocalStorage<string>(
    QUOTE_PROMPT_STORAGE_KEY, DEFAULT_QUOTE_PROMPT,
  );
  const template = typeof storedTemplate === "string" && storedTemplate.trim()
    ? storedTemplate : DEFAULT_QUOTE_PROMPT;
  const [busy, setBusy] = useState<QuoteCopyKind | null>(null);
  const [toast, setToast] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filterKey = JSON.stringify(filters);

  const notify = useCallback((tone: "ok" | "err", text: string) => {
    setToast({ tone, text });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3000);
  }, []);

  const copy = useCallback(async (kind: QuoteCopyKind) => {
    if (busy) return;
    setBusy(kind);
    try {
      const params = JSON.parse(filterKey) as QuoteQueryParams;
      const rows = (await fetchQuoteExport(params)).rows;
      if (kind !== "prompt" && rows.length === 0) {
        notify("err", "No matching quotes to copy.");
        return;
      }
      const now = new Date();
      const text = kind === "prompt" ? buildQuotePrompt(template, rows, now)
        : kind === "filtered" ? buildFilteredQuotesText(rows)
        : kind === "analytics" ? buildAnalyticsText(rows, now)
        : buildPromptPlusQuotesText(template, rows, now);
      const ok = await copyText(text);
      if (ok) {
        const suffix = kind === "prompt" ? "" : ` (${rows.length} quote${rows.length === 1 ? "" : "s"})`;
        notify("ok", `${LABEL[kind]} copied${suffix}.`);
      } else {
        notify("err", `Could not copy ${LABEL[kind].toLowerCase()}.`);
      }
    } catch (e: any) {
      notify("err", e?.message || `Could not copy ${LABEL[kind].toLowerCase()}.`);
    } finally {
      setBusy(null);
    }
  }, [busy, filterKey, notify, template]);

  const resetTemplate = useCallback(() => {
    setStoredTemplate(DEFAULT_QUOTE_PROMPT);
    notify("ok", "Prompt reset to default.");
  }, [notify, setStoredTemplate]);

  return {
    template,
    setTemplate: setStoredTemplate,
    resetTemplate,
    copy,
    busy,
    toast,
  };
}
