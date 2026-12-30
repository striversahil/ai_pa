"use client";

// QuoteDelegationHistory — current delegate + append-only escalation trail.
// Presentational and read by every quotation viewer (remarks included).
import React from "react";
import { ArrowRight, History } from "lucide-react";
import { relativeTime } from "@/master-data/normalize";
import type { QuoteDelegation, QuoteDelegationEvent } from "@/core-quote/delegation-types";

const ACTION: Record<QuoteDelegationEvent["action"], string> = {
  escalated: "Escalated",
  re_delegated: "Re-delegated",
  closed: "Delegation closed",
};

export default function QuoteDelegationHistory({
  current, history = [], quoteStatus, compact = false,
}: {
  current?: QuoteDelegation | null;
  history?: QuoteDelegationEvent[];
  quoteStatus?: string;
  compact?: boolean;
}) {
  const active = current && (!quoteStatus || quoteStatus === "sent") ? current : null;
  if (!active && history.length === 0) return null;
  return (
    <section className="space-y-2 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.06] p-3 text-xs">
      {active ? (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-indigo-700 dark:text-indigo-300">
            <ArrowRight className="h-3.5 w-3.5" />
            Escalated to {active.delegateName}
            {active.delegateDesignation ? <span className="font-normal opacity-80">· {active.delegateDesignation}</span> : null}
          </div>
          <p className="text-[10px] text-[var(--text-tertiary)]">
            by {active.delegatedByName || "Unknown"} · {relativeTime(active.delegatedAt)}
          </p>
          <p className="whitespace-pre-wrap rounded-lg bg-[var(--bg-card)]/70 px-2.5 py-2 text-[var(--text-secondary)]">{active.remark}</p>
        </div>
      ) : null}
      {history.length > 0 ? (
        <details open={compact || history.length <= 3} className={active ? "border-t border-indigo-500/15 pt-2" : ""}>
          <summary className="flex cursor-pointer items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">
            <History className="h-3 w-3" /> Delegation history · {history.length}
          </summary>
          <ol className="mt-2 space-y-2">
            {history.map((event) => (
              <li key={event.id} className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)]/60 px-2.5 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-[var(--text-primary)]">{ACTION[event.action]}</span>
                  {event.action !== "closed" ? (
                    <span className="text-[var(--text-secondary)]">
                      {event.fromName ? `${event.fromName} → ` : "to "}<b>{event.toName}</b>
                      {event.toDesignation ? ` · ${event.toDesignation}` : ""}
                    </span>
                  ) : (
                    <span className="text-[var(--text-secondary)]">{event.fromName} released</span>
                  )}
                  <span className="ml-auto text-[10px] text-[var(--text-tertiary)]">{relativeTime(event.createdAt)}</span>
                </div>
                <p className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">
                  {event.action === "closed" ? event.remark || "Quotation closed" : `by ${event.actorName || "Unknown"}`}
                </p>
                {event.remark && event.action !== "closed" ? (
                  <p className="mt-1 whitespace-pre-wrap text-[var(--text-secondary)]">{event.remark}</p>
                ) : null}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}
