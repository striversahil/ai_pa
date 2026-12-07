"use client";

// FollowUpCard — one sent estimate in a Follow up region column.
import React from "react";
import { MessageSquare } from "lucide-react";
import { Badge } from "@/components/ui";
import { inrShort } from "@/lib/format";
import { daysSinceNote, sortedThread, STALE_AFTER_DAYS } from "@/follow-up/board";
import type { Estimate } from "@/components/zoho/types";

function ageLabel(days: number | null): { text: string; tone: "danger" | "warning" | "success" } {
  if (days === null) return { text: "No note yet", tone: "danger" };
  if (days === 0) return { text: "Noted today", tone: "success" };
  return { text: `${days}d since note`, tone: days >= STALE_AFTER_DAYS ? "warning" : "success" };
}

export default function FollowUpCard({ estimate: e, onOpen }: { estimate: Estimate; onOpen: () => void }) {
  const last = sortedThread(e)[0];
  const age = ageLabel(daysSinceNote(e));
  const agent = e.classification?.salesAgent && e.classification.salesAgent !== "Unassigned" ? e.classification.salesAgent : e.leadOf;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="block w-full rounded-xl border border-[var(--border-card)] bg-[var(--bg-app)] p-3 text-left transition hover:border-brand-indigo/60 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-indigo/40"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-[var(--text-primary)]" title={e.customerName}>{e.customerName}</p>
          <p className="text-[11px] text-[var(--text-tertiary)]">
            <span className="font-mono">{e.estimateNumber}</span>
            {agent ? <> · {agent}</> : null}
          </p>
        </div>
        <span className="shrink-0 text-xs font-bold tabular-nums text-[var(--text-primary)]">{inrShort(Number(e.total) || 0)}</span>
      </div>
      {last ? (
        <p className="mt-2 line-clamp-2 text-[11px] leading-snug text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">{last.commentedBy || "Agent"}:</span> {last.description}
        </p>
      ) : null}
      <div className="mt-2 flex items-center gap-1.5">
        <Badge tone={age.tone} dot>{age.text}</Badge>
        <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-[var(--text-tertiary)]">
          <MessageSquare size={11} /> {e.comments?.length ?? 0}
        </span>
      </div>
    </button>
  );
}
