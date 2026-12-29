"use client";

// QuoteAnalysisPanel — the drawer's current verdict, compact category chips,
// reasoning, full-history summary and effort score for a sent quotation.
import React from "react";
import { AlertCircle, CheckCircle2, Clock } from "lucide-react";
import { analysisChips, CHIP_TONE, quoteVerdict, VERDICT_TONE } from "@/core-quote/analysis";
import type { QuoteAnalysisView } from "@/core-quote/types";

export default function QuoteAnalysisPanel({ analysis, sent }: { analysis?: QuoteAnalysisView; sent: boolean }) {
  if (!sent) return null;
  const verdict = quoteVerdict(analysis);
  const chips = analysisChips(analysis);
  const Icon = verdict.tone === "emerald" ? CheckCircle2 : verdict.tone === "sky" || verdict.tone === "amber" ? Clock : AlertCircle;
  return (
    <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-3" aria-label="Follow-up analysis">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Follow-up analysis</h4>
        {analysis?.state === "ready" && analysis.intentScore ? (
          <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[9px] font-semibold text-zinc-500 dark:text-zinc-400" title="Total selling effort across the note history">
            Effort {analysis.intentScore}/10
          </span>
        ) : null}
      </div>
      <div className={`flex items-start gap-1.5 rounded-lg border px-2.5 py-2 ${VERDICT_TONE[verdict.tone]}`}>
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <div className="min-w-0">
          <p className="text-[11px] font-bold">{verdict.label}</p>
          <p className="mt-0.5 text-[10px] leading-snug opacity-90">{verdict.detail}</p>
        </div>
      </div>
      {chips.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {chips.map((chip) => (
            <span key={chip.label} className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${CHIP_TONE[chip.tone]}`}>
              {chip.label}
            </span>
          ))}
        </div>
      ) : null}
      {analysis?.state === "ready" && analysis.summary ? (
        <div className="rounded-lg bg-zinc-500/5 p-2">
          <p className="text-[9px] font-bold uppercase tracking-wide text-zinc-400">Conversation summary</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-700 dark:text-zinc-200">{analysis.summary}</p>
        </div>
      ) : null}
      {analysis?.state === "failed" && analysis.error ? (
        <p className="text-[10px] text-amber-600 dark:text-amber-400">Last attempt: {analysis.error}</p>
      ) : null}
    </section>
  );
}
