"use client";

// QuoteAnalysisStrip — compact Follow-up Analysis band on the Sent tab.
// Ten analyzer KPI tiles (single click filters, double click reverses) plus
// the editable Copy Prompt / Copy dropdown. Counts honour every other active
// filter; the board supplies the server-side analysisCounts facet.
import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, Copy, RotateCcw, Settings, Sparkles } from "lucide-react";
import { inrShort } from "@/lib/format";
import Popover from "@/components/ui/Popover";
import { ANALYSIS_KPIS, type AnalysisFilter, type AnalysisKpiConfig } from "@/core-quote/analysis";
import { useQuoteAnalysisCopy, type QuoteCopyKind } from "@/core-quote/useQuoteAnalysisCopy";
import type { AnalysisField } from "@/core-quote/types";
import type { QuoteQueryParams } from "@/core-quote/api";

function Tile({
  meta, count, filter, onToggle, onReverse,
}: {
  meta: AnalysisKpiConfig;
  count: { yes: number; no: number };
  filter?: AnalysisFilter;
  onToggle: (field: AnalysisField) => void;
  onReverse: (field: AnalysisField) => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const active = !!filter;
  const reversed = !!filter?.reverse;
  const value = active && reversed ? count.no : count.yes;
  const label = reversed ? meta.negLabel : meta.label;
  const opposite = reversed ? meta.label : meta.negLabel;
  return (
    <button
      type="button"
      onClick={() => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; onToggle(meta.field); }, 220);
      }}
      onDoubleClick={() => {
        if (timer.current) { clearTimeout(timer.current); timer.current = null; }
        onReverse(meta.field);
      }}
      title={`Click: filter ${meta.label}. Double-click: reverse (${opposite}). Clear from the active chip.`}
      aria-pressed={active}
      className={`group relative rounded-xl border p-2.5 text-left shadow-sm transition-all ${
        active ? meta.ring : "border-zinc-200 bg-white hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow dark:border-zinc-800 dark:bg-zinc-900/70 dark:hover:border-indigo-500/40"
      }`}
    >
      <div className="flex items-start justify-between gap-1">
        <span className={`text-xl font-bold leading-none tabular-nums ${meta.accent}`}>{value}</span>
        {active ? (
          <span className={`rounded px-1 py-0.5 text-[8px] font-bold uppercase tracking-wide ${
            reversed ? "bg-amber-500/15 text-amber-600 dark:text-amber-400" : "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300"
          }`}>
            {reversed ? "Rev" : "On"}
          </span>
        ) : null}
      </div>
      <span className="mt-1.5 block truncate text-[10px] font-bold leading-tight text-zinc-700 dark:text-zinc-200" title={label}>
        {label}
      </span>
      {active ? <span className="mt-0.5 block text-[9px] text-zinc-400">click tile clears</span> : null}
    </button>
  );
}

const PRIMARY_FIELDS = ["high_value", "value_above_50k", "movingSlow"] as const;
const MORE_FIELDS = ["satisfactory", "notAnswering", "underDiscussion", "confirm", "last_comment_within_5h", "last_comment_within_10h", "last_comment_older_5h"] as const;

const MENU_ITEMS: Array<{ kind: Exclude<QuoteCopyKind, "prompt">; label: string; hint: string }> = [
  { kind: "filtered", label: "Copy Filtered Quotes", hint: "Quote, client, agent, categories, latest note, audit, summary" },
  { kind: "analytics", label: "Copy Analytics", hint: "Filtered KPI counts and total value" },
  { kind: "combined", label: "Copy Prompt + Quotes", hint: "Editable prompt and every matching quote together" },
];

export default function QuoteAnalysisStrip({
  counts, active, onToggle, onReverse, filters, total, updating, canCopy = false, sentValue = 0,
}: {
  counts?: Record<string, { yes: number; no: number }>;
  active: AnalysisFilter[];
  onToggle: (field: AnalysisField) => void;
  onReverse: (field: AnalysisField) => void;
  /** Current board filters/sort (without paging) — drives export for Copy. */
  filters: QuoteQueryParams;
  total: number;
  updating?: boolean;
  /** Copy Prompt / Copy export actions: team-lead, sales-head, root/admin only. */
  canCopy?: boolean;
  sentValue?: number;
}) {
  const copy = useQuoteAnalysisCopy(filters);
  const [menuOpen, setMenuOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const busy = copy.busy;
  const moreActive = active.filter((f) => (MORE_FIELDS as readonly string[]).includes(f.field));

  return (
    <section
      className={`relative overflow-hidden rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm transition-opacity dark:border-zinc-800 dark:bg-zinc-900/60 ${
        updating ? "opacity-60" : ""
      }`}
      aria-label="Follow-up analysis"
      aria-busy={!!updating}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">Sent follow-up</span>
            <h3 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-zinc-100">Follow-up analysis</h3>
            <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
              {total} sent quote{total === 1 ? "" : "s"} in scope · click to filter · double-click to reverse
            </span>
          </div>
          {copy.toast ? (
            <p className={`mt-0.5 text-[10px] font-semibold ${copy.toast.tone === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
              {copy.toast.text}
            </p>
          ) : null}
        </div>
        {canCopy ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => { void copy.copy("prompt"); }}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-500/40 dark:bg-indigo-950/40 dark:text-indigo-300"
            >
              {busy === "prompt" ? <Check className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
              {busy === "prompt" ? "Copying…" : "Copy Prompt"}
            </button>
            <Popover
              open={promptOpen}
              onOpenChange={setPromptOpen}
              align="right"
              widthClass="w-[440px] max-w-[94vw]"
              trigger={
                <button
                  type="button"
                  title="Edit AI prompt template"
                  aria-label="Edit AI prompt template"
                  className="inline-flex items-center justify-center rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-500 hover:border-indigo-300 hover:text-indigo-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300"
                >
                  <Settings className="h-3.5 w-3.5" />
                </button>
              }
            >
              <div className="p-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">Edit AI Prompt Template</h4>
                  <button type="button" onClick={copy.resetTemplate} className="inline-flex items-center gap-1 text-[10px] font-semibold text-zinc-500 hover:text-indigo-600 dark:text-zinc-300">
                    <RotateCcw className="h-2.5 w-2.5" /> Reset
                  </button>
                </div>
                <textarea
                  value={copy.template}
                  onChange={(e) => copy.setTemplate(e.target.value)}
                  rows={12}
                  spellCheck={false}
                  className="w-full resize-y rounded-lg border border-zinc-200 bg-zinc-50 p-2 font-mono text-[10px] leading-relaxed text-zinc-700 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                />
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-[9px] text-zinc-400">Saved in this browser. Placeholders: {"{{TODAY_DATE}}"}, {"{{TODAY_DAY}}"}, {"{{TOTAL_ESTIMATES}}"}, {"{{TOTAL_VALUE}}"}</p>
                  <button
                    type="button"
                    onClick={() => { setPromptOpen(false); void copy.copy("prompt"); }}
                    className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500"
                  >
                    Save &amp; Copy
                  </button>
                </div>
              </div>
            </Popover>
            <Popover
              open={menuOpen}
              onOpenChange={setMenuOpen}
              align="right"
              widthClass="w-72"
              trigger={
                <button
                  type="button"
                  disabled={!!busy}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300"
                >
                  <Copy className="h-3 w-3" /> {busy && busy !== "prompt" ? "Copying…" : "Copy"} <ChevronDown className="h-3 w-3" />
                </button>
              }
            >
              <div className="p-1.5">
                {MENU_ITEMS.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    disabled={!!busy}
                    onClick={() => { setMenuOpen(false); void copy.copy(item.kind); }}
                    className="block w-full rounded-lg px-2.5 py-2 text-left hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"
                  >
                    <span className="block text-[11px] font-semibold text-zinc-800 dark:text-zinc-100">{item.label}</span>
                    <span className="mt-0.5 block text-[9px] text-zinc-500 dark:text-zinc-400">{item.hint}</span>
                  </button>
                ))}
              </div>
            </Popover>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-2.5 dark:border-indigo-500/30 dark:bg-indigo-950/25">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">Pipeline value</div>
          <div className="mt-1 text-xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{inrShort(sentValue)}</div>
          <div className="mt-0.5 text-[9px] text-zinc-400">filtered sent value</div>
        </div>
        {PRIMARY_FIELDS.map((field) => {
          const meta = ANALYSIS_KPIS.find((k) => k.field === field)!;
          return (
            <Tile
              key={field}
              meta={meta}
              count={counts?.[field] ?? { yes: 0, no: 0 }}
              filter={active.find((f) => f.field === field)}
              onToggle={onToggle}
              onReverse={onReverse}
            />
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
          className={`flex flex-col items-start justify-between rounded-xl border p-2.5 text-left transition-colors ${
            moreOpen || moreActive.length > 0
              ? "border-indigo-400 bg-indigo-50/70 dark:border-indigo-500/50 dark:bg-indigo-950/25"
              : "border-zinc-200 bg-zinc-50/60 hover:border-indigo-300 dark:border-zinc-700 dark:bg-zinc-900/60"
          }`}
        >
          <span className="flex items-center gap-1 text-[11px] font-bold text-zinc-700 dark:text-zinc-200">
            More analysis {moreOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </span>
          <span className="text-[9px] text-zinc-400">
            {moreActive.length > 0 ? `${moreActive.length} active filter${moreActive.length === 1 ? "" : "s"}` : "Satisfactory, discussion, note age…"}
          </span>
        </button>
      </div>
      {moreOpen ? (
        <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-zinc-100 pt-2.5 sm:grid-cols-4 xl:grid-cols-7 dark:border-zinc-800">
          {MORE_FIELDS.map((field) => {
            const meta = ANALYSIS_KPIS.find((k) => k.field === field)!;
            return (
              <Tile
                key={field}
                meta={meta}
                count={counts?.[field] ?? { yes: 0, no: 0 }}
                filter={active.find((f) => f.field === field)}
                onToggle={onToggle}
                onReverse={onReverse}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
