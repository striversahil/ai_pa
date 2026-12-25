"use client";

import { Clock } from "lucide-react";
import { Badge } from "@/components/ui";
import type { CaptureLead } from "@/lead-engine/types";
import { formatElapsed } from "@/lead-engine/elapsed";
import LeadStageChip from "./LeadStageChip";

// One Quick Capture row: the raw language is the subject, plus source.
// New: Create enquiry · Link existing · Edit · Mark unqualified + live wait timer.
// Qualified: the linked enquiry/estimate; edit happens through the enquiry.
// Unqualified: the terminal remark, read-only.
export default function LeadRow({ lead, nowMs = Date.now(), onCreateEnquiry, onLink, onEdit, onUnqualify, onOpenEnquiry }: {
  lead: CaptureLead;
  nowMs?: number;
  onCreateEnquiry: (lead: CaptureLead) => void;
  onLink: (lead: CaptureLead) => void;
  onEdit: (lead: CaptureLead) => void;
  onUnqualify: (lead: CaptureLead) => void;
  onOpenEnquiry: (enquiryId: string) => void;
}) {
  const isNew = lead.stage === "new";
  const raw = (lead.rawText || lead.productText || "").trim();
  const title = lead.leadNo || "Lead";
  const waiting = isNew ? formatElapsed(lead.createdAt, nowMs) : "";
  return (
    <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] font-bold text-[var(--color-brand-indigo)]">{title}</span>
        <LeadStageChip stage={lead.stage} />
        {lead.sourceName ? <Badge tone="neutral">{lead.sourceName}</Badge> : null}
        {lead.estNumber ? <Badge tone="neutral">{lead.estNumber}</Badge> : null}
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
      </div>
      {raw ? <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-[var(--text-primary)]">{raw}</p> : null}
      <div className="mt-1 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
        {lead.stage === "qualified" && lead.enquiryId ? (
          <p>
            <button type="button" onClick={() => onOpenEnquiry(lead.enquiryId)}
              className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-bold text-[var(--color-brand-indigo)] hover:underline">
              Open enquiry →
            </button>
            {lead.qualifiedAt ? <span className="ml-2 text-[var(--text-tertiary)]">qualified {lead.qualifiedAt}</span> : null}
          </p>
        ) : null}
        {lead.stage === "unqualified" && lead.reasonDetail ? (
          <p className="whitespace-pre-wrap text-[var(--text-tertiary)]">{lead.unqualifiedBy ? `Enquiry deleted by ${lead.unqualifiedBy}` : "Not worked"} — {lead.reasonDetail}</p>
        ) : null}
      </div>
      {isNew ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" onClick={() => onCreateEnquiry(lead)}
            className="cursor-pointer rounded-lg border-0 bg-[var(--color-brand-indigo)] px-2.5 py-1 text-[11px] font-bold text-white hover:opacity-90">
            Create enquiry
          </button>
          <button type="button" onClick={() => onLink(lead)}
            className="cursor-pointer rounded-lg border border-[var(--border-card)] bg-transparent px-2.5 py-1 text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            Link existing
          </button>
          <button type="button" onClick={() => onEdit(lead)}
            className="cursor-pointer rounded-lg border border-[var(--border-card)] bg-transparent px-2.5 py-1 text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            Edit
          </button>
          <button type="button" onClick={() => onUnqualify(lead)}
            className="ml-auto cursor-pointer rounded-lg border-0 bg-transparent px-2.5 py-1 text-[11px] font-bold text-[var(--color-danger)] hover:underline">
            Mark unqualified
          </button>
        </div>
      ) : null}
    </div>
  );
}
