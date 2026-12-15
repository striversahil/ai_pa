"use client";

import { Badge } from "@/components/ui";
import type { CaptureLead } from "@/lead-engine/types";
import LeadStageChip from "./LeadStageChip";

// One Quick Capture row: identity + contact + requirement, actions by stage.
// New: Create enquiry · Link existing · Edit · Mark unqualified.
// Qualified: the linked enquiry/estimate; edit happens through the enquiry.
// Unqualified: the terminal remark, read-only.
export default function LeadRow({ lead, onCreateEnquiry, onLink, onEdit, onUnqualify, onOpenEnquiry }: {
  lead: CaptureLead;
  onCreateEnquiry: (lead: CaptureLead) => void;
  onLink: (lead: CaptureLead) => void;
  onEdit: (lead: CaptureLead) => void;
  onUnqualify: (lead: CaptureLead) => void;
  onOpenEnquiry: (enquiryId: string) => void;
}) {
  const isNew = lead.stage === "new";
  const title = lead.clientCompany || lead.contactName || lead.leadNo || "Lead";
  return (
    <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] font-bold text-[var(--color-brand-indigo)]">{lead.leadNo || "—"}</span>
        <LeadStageChip stage={lead.stage} />
        <span className="min-w-0 flex-1 truncate text-xs font-bold text-[var(--text-primary)]">{title}</span>
        {lead.estNumber ? <Badge tone="neutral">{lead.estNumber}</Badge> : null}
      </div>
      <div className="mt-1 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
        {[lead.contactName, lead.contactPhone].filter(Boolean).join(" · ") ? (
          <p className="truncate">{[lead.contactName, lead.contactPhone].filter(Boolean).join(" · ")}</p>
        ) : null}
        {lead.productText ? <p className="line-clamp-2 whitespace-pre-wrap">{lead.productText}</p> : null}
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
          <p className="whitespace-pre-wrap text-[var(--text-tertiary)]">Not worked — {lead.reasonDetail}</p>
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
