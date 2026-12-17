"use client";

// StageBoard — ONE review stage (Lead Stage Review / Quote Stage Review),
// rendered as a vertical section instead of a horizontal tab button (founder
// ask 2026-12-16). The desk could not previously tell where a single enquiry
// sat, or which stage its questions were coming from.
//
// Layout per stage:
//   heading + count  — how much work the stage holds
//   amendment strip  — why the open rows are open, in the desk own words
//   queries strip    — open conversations for the rows in THIS stage only
//                      (a query belongs to its enquiry stage)
//   the row table    — one row per enquiry (detail lives in the drawer)
//
// Pure display: every predicate comes from enquiry/stage.ts. The caller owns
// the data (ManagementReview keeps the live queries + optimistic writes) and
// injects the row renderer, so the table markup stays in one place.
import React, { useMemo, useState } from "react";
import type { Enquiry } from "@/types";
import ThreadInbox from "@/components/enquiry-threads/ThreadInbox";
import type { DeskInbox } from "@/enquiry-threads/useThreads";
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
  inbox: DeskInbox;
  searching?: React.ReactNode;
  renderRows: StageRowRenderer;
  onOpenEnquiry: (id: string) => void;
}) {
  const { stage, rows, inbox, searching, renderRows, onOpenEnquiry } = props;
  // Queries shown with THIS stage: a thread belongs to the stage its enquiry
  // is in right now, so Lead and Quote never both claim the same question.
  // A query belongs to the stage it was RAISED from (stamped on the thread),
  // falling back to its enquiry's current stage for legacy rows that carry
  // none. That keeps a question asked during quotation with the quotation
  // even after the enquiry is amended.
  const stageOfThread = useMemo(() => {
    const byId = new Map(rows.map((e) => [e.id, stage]));
    return (t: any) => {
      const own = t.stage === "lead" || t.stage === "quote" ? t.stage : null;
      return own ?? byId.get(t.enquiryId) ?? "lead";
    };
  }, [rows, stage]);
  const keep = (t: any) => stageOfThread(t) === stage;
  const stageInbox = useMemo(() => ({
    ...inbox,
    open: inbox.open.filter((t: any) => keep(t)),
    resolved: inbox.resolved.filter((t: any) => keep(t)),
    waitingOnYou: inbox.open.filter((t: any) => keep(t) && t.waitingOn === "management").length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [inbox, stageOfThread]) as DeskInbox;
  const [showQueries, setShowQueries] = useState(false);
  const queryCount = stageInbox.open.length;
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

      {queryCount > 0 && (
        <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
          <button type="button" onClick={() => setShowQueries((v) => !v)}
            className="flex w-full items-center justify-between gap-2 bg-transparent border-0 cursor-pointer text-left">
            <span className="text-xs font-extrabold text-[var(--text-primary)]">
              Queries in this stage
              <span className="ml-2 px-2 py-0.5 rounded-full bg-[var(--bg-input)] text-[10px] font-extrabold text-[var(--text-secondary)]">{queryCount}</span>
            </span>
            <span className="text-[11px] font-bold text-[var(--text-secondary)]">{showQueries ? "Hide" : "Show"}</span>
          </button>
          {showQueries && (
            <div className="mt-3">
              <ThreadInbox desk="management" inbox={stageInbox} onOpenEnquiry={onOpenEnquiry} />
            </div>
          )}
        </div>
      )}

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