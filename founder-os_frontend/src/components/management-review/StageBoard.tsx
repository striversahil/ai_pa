"use client";

// StageBoard — ONE review stage (Lead Stage Review / Quote Stage Review),
// rendered as a vertical section instead of a horizontal tab button (founder
// ask 2026-12-16). The desk could not previously tell where a single enquiry
// sat, or which stage its questions were coming from.
//
// Layout per stage:
//   heading + count  — how much work the stage holds
//   amendment strip  — why the open rows are open, in the desk own words
//   the row table    — one row per enquiry (detail lives in the drawer)
//
// Pure display: every predicate comes from enquiry/stage.ts. The caller owns
// the data (ManagementReview keeps the live queries + optimistic writes) and
// injects the row renderer, so the table markup stays in one place.
import React, { useMemo } from "react";
import type { Enquiry } from "@/types";
import { STAGE_LABEL, variationSummary, variationText, noVariation } from "@/enquiry/stage";
import type { ReviewStage } from "@/enquiry/stage";
import { REVIEW_FILTERS, type ReviewFilter } from "@/enquiry/review-filter";

const STAGE_TONE: Record<string, string> = {
  lead: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30",
  quote: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/30",
};

export type StageRowRenderer = React.FC<{ rows: Enquiry[]; stage: ReviewStage; onOpenEnquiry: (id: string) => void }>;

/** Aggregate line over every enquiry in the stage — rendered beside the
 *  stage tabs (compact layout, founder ask 2026-12-17). */
export function StageSummary({ rows }: { rows: Enquiry[] }) {
  const totals = useMemo(() => {
    const acc = { newLine: 0, specRevised: 0, awaitingDecision: 0, ratesAwaiting: 0, fixSpec: 0, queries: 0 };
    for (const e of rows) {
      const v = variationSummary(e as any);
      acc.newLine += v.newLine;
      acc.specRevised += v.specRevised;
      acc.awaitingDecision += v.awaitingDecision;
      acc.ratesAwaiting += v.ratesAwaiting;
      acc.fixSpec += v.fixSpec;
      acc.queries += v.queries;
    }
    return acc;
  }, [rows]);
  if (rows.length === 0 || noVariation(totals)) return null;
  return (
    <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
      {variationText(totals)}
    </p>
  );
}

export default function StageBoard(props: {
  stage: ReviewStage;
  rows: Enquiry[];
  searching?: React.ReactNode;
  filter: ReviewFilter;
  onFilter: (f: ReviewFilter) => void;
  counts: Record<ReviewFilter, number>;
  renderRows: StageRowRenderer;
  onOpenEnquiry: (id: string) => void;
}) {
  const { stage, rows, searching, filter, onFilter, counts, renderRows, onOpenEnquiry } = props;
  const Rows = renderRows;
  const active = REVIEW_FILTERS.find((f) => f.key === filter);

  return (
    <section className="space-y-2">
      {searching}
      {/* Horizontal desk filters (founder ask 2026-12-17). "All" is the
          default and lists every pending row in the stage; the others are
          lenses over the same stage split. */}
      <div role="tablist" aria-label={`${STAGE_LABEL[stage]} filters`}
        className="flex gap-1 overflow-x-auto rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-1.5">
        {REVIEW_FILTERS.map((f) => {
          const on = filter === f.key;
          return (
            <button key={f.key} type="button" role="tab" aria-selected={on} title={f.hint}
              onClick={() => onFilter(f.key)}
              className={`flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-extrabold cursor-pointer border-0 transition-colors md:min-h-0 ${
                on ? "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 ring-1 ring-indigo-500/40"
                  : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
              }`}>
              {f.label}
              <span className={`rounded-full px-2 py-0.5 text-[11px] ${on ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300" : "bg-[var(--bg-input)] text-[var(--text-tertiary)]"}`}>
                {counts[f.key]}
              </span>
            </button>
          );
        })}
      </div>
      {rows.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-8 text-center">
          <p className="text-sm font-bold text-[var(--text-primary)]">
            {filter === "all" ? `Nothing in ${STAGE_LABEL[stage]}` : `Nothing under ${active?.label ?? "this filter"}`}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {filter === "all"
              ? stage === "lead"
                ? "Every active enquiry has a quotation — they are all in Quote Stage Review."
                : "No quoted enquiry has pending work."
              : "Switch to All to see every pending enquiry in this stage."}
          </p>
        </div>
      ) : (
        <Rows rows={rows} stage={stage} onOpenEnquiry={onOpenEnquiry} />
      )}
    </section>
  );
}