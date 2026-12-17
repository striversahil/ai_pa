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
import { STAGE_HINT, STAGE_LABEL, variationSummary, variationText, noVariation } from "@/enquiry/stage";
import type { ReviewStage } from "@/enquiry/stage";

const STAGE_TONE: Record<string, string> = {
  lead: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30",
  quote: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/30",
};

export type StageRowRenderer = React.FC<{ rows: Enquiry[]; stage: ReviewStage; onOpenEnquiry: (id: string) => void }>;

/** Aggregate strip over every enquiry in the stage. */
function StageSummary({ rows }: { rows: Enquiry[] }) {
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
    <p className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/40 px-3 py-2 text-[11px] font-semibold text-[var(--text-secondary)]">
      {variationText(totals)}
    </p>
  );
}

export default function StageBoard(props: {
  stage: ReviewStage;
  rows: Enquiry[];
  searching?: React.ReactNode;
  renderRows: StageRowRenderer;
  onOpenEnquiry: (id: string) => void;
}) {
  const { stage, rows, searching, renderRows, onOpenEnquiry } = props;
  const Rows = renderRows;

  return (
    <section className="space-y-3">
      {/* The stage name and count live in the tab bar above; this board only
          explains what the stage means and what is outstanding in it. */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-[var(--text-tertiary)]">{STAGE_HINT[stage]}</span>
      </div>

      {searching}
      <StageSummary rows={rows} />

      {/* Queries live INSIDE each enquiry as the "Open queries" item split
          (founder ask 2026-12-17); each row shows its query count. */}

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-8 text-center">
          <p className="text-sm font-bold text-[var(--text-primary)]">Nothing in {STAGE_LABEL[stage]}</p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {stage === "lead"
              ? "Every active enquiry has its prices — they are all in Quote Stage Review."
              : "No enquiry has every line priced yet."}
          </p>
        </div>
      ) : (
        <Rows rows={rows} stage={stage} onOpenEnquiry={onOpenEnquiry} />
      )}
    </section>
  );
}