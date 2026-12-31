"use client";

import { Clock } from "lucide-react";
import { Badge } from "@/components/ui";
import type { CaptureLead } from "@/lead-engine/types";
import { fmtIstDateTime } from "@/lib/format";
import { isFollowUpOverdue } from "@/lead-engine/followups";
import { formatElapsed } from "@/lead-engine/elapsed";
import AttributionChip from "@/components/lead-attribution/AttributionChip";
import LeadStageChip from "./LeadStageChip";

// One Quick Capture row: the raw language is the subject, plus source and a
// short preview. Clicking opens the full lead popup where the complete text
// and stage actions live. New rows keep their live wait timer.
export default function LeadRow({ lead, nowMs = Date.now(), onOpen }: {
  lead: CaptureLead;
  nowMs?: number;
  onOpen: (lead: CaptureLead) => void;
}) {
  const isNew = lead.stage === "new";
  const raw = (lead.rawText || lead.productText || "").trim();
  const title = lead.leadNo || "Lead";
  const waiting = isNew ? formatElapsed(lead.createdAt, nowMs) : "";
  const nextAt = lead.nextFollowUpAt || "";
  const overdue = !!nextAt && isFollowUpOverdue(nextAt, nowMs || Date.now());
  return (
    <button
      type="button"
      onClick={() => onOpen(lead)}
      className="block w-full cursor-pointer rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3 text-left transition-colors hover:border-[var(--color-brand-indigo)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-indigo)]/40"
    >
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] font-bold text-[var(--color-brand-indigo)]">{title}</span>
        <LeadStageChip stage={lead.stage} />
        {lead.sourceName ? <Badge tone="neutral">{lead.sourceName}</Badge> : null}
        {lead.attribution ? <AttributionChip attribution={lead.attribution} interactive={false} /> : null}
        {lead.estNumber ? <Badge tone="neutral">{lead.estNumber}</Badge> : null}
        {lead.followupCount ? <Badge tone="neutral">{lead.followupCount} follow-up{lead.followupCount === 1 ? "" : "s"}</Badge> : null}
        {nextAt ? (
          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
            overdue
              ? "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
              : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          }`}>
            <Clock className="h-3 w-3" aria-hidden="true" />
            {overdue ? "Follow-up overdue" : `Follow-up ${fmtIstDateTime(nextAt)}`}
          </span>
        ) : null}
        {waiting ? (
          <span
            role="timer"
            aria-label={`Waiting for ${waiting}`}
            title="Pending in Quick Capture — create/link an enquiry or mark unqualified"
            className="ml-auto inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-rose-600 dark:text-rose-400"
          >
            <Clock className="h-3 w-3 animate-pulse" aria-hidden="true" />
            {waiting}
          </span>
        ) : null}
      </span>
      {raw ? <span className="mt-1 line-clamp-3 block whitespace-pre-wrap text-xs text-[var(--text-primary)]">{raw}</span> : null}
      <span className="mt-1 block space-y-0.5 text-[11px] text-[var(--text-secondary)]">
        {lead.stage === "qualified" && lead.enquiryId ? (
          <span className="block">
            Enquiry linked
            {lead.qualifiedAt ? <span className="ml-2 text-[var(--text-tertiary)]">qualified {lead.qualifiedAt}</span> : null}
          </span>
        ) : null}
        {lead.stage === "unqualified" && lead.reasonDetail ? (
          <span className="line-clamp-2 block whitespace-pre-wrap text-[var(--text-tertiary)]">{lead.unqualifiedBy ? `Enquiry deleted by ${lead.unqualifiedBy}` : "Not worked"} — {lead.reasonDetail}</span>
        ) : null}
      </span>
    </button>
  );
}
