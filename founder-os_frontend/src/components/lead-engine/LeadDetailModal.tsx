"use client";

// LeadDetailModal — the complete Quick Capture lead in a popup.
// List rows keep a short preview; this modal shows the full raw language
// (never clamped) and every captured field, with the stage actions right
// there: New → create/link/edit/unqualify; Qualified → open enquiry or
// create/open its quotation once rates-ready; Unqualified → read-only remark.
import { useCallback, useState } from "react";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui";
import Modal from "@/components/Modal";
import type { CaptureLead } from "@/lead-engine/types";
import { formatElapsed } from "@/lead-engine/elapsed";
import { useLiveQuery } from "@/hooks/useLiveData";
import { QUOTE_EVENTS, fetchPrefill } from "@/core-quote/api";
import { fmtIstDateTime, inr } from "@/lib/format";
import { fetchCaptureLeadAttribution, refreshCaptureLeadAttribution } from "@/lead-attribution/api";
import AttributionChip from "@/components/lead-attribution/AttributionChip";
import LeadStageChip from "./LeadStageChip";
import NewLeadModal from "./NewLeadModal";
import UnqualifyDialog from "./UnqualifyDialog";
import LinkEnquiryModal from "./LinkEnquiryModal";
import LeadFollowupThread from "./LeadFollowupThread";
import CreateQuoteDrawer from "@/components/core-quote/CreateQuoteDrawer";
import QuotationDrawer from "@/components/core-quote/QuotationDrawer";

function Fact({ label, value }: { label: string; value?: string | number | null }) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</dt>
      <dd className="whitespace-pre-wrap break-words text-xs text-[var(--text-primary)]">{value}</dd>
    </div>
  );
}

export default function LeadDetailModal({ lead, nowMs, onClose, onChanged, onCreateEnquiry, onOpenEnquiry }: {
  lead: CaptureLead;
  nowMs: number;
  onClose: () => void;
  onChanged: () => void;
  onCreateEnquiry: (lead: CaptureLead) => void;
  onOpenEnquiry: (enquiryId: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [unqualifying, setUnqualifying] = useState(false);
  const [linking, setLinking] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [openQuoteId, setOpenQuoteId] = useState<string | null>(null);

  const enquiryId = lead.stage === "qualified" ? lead.enquiryId : "";
  const pre = useLiveQuery(
    useCallback(() => (enquiryId ? fetchPrefill(enquiryId) : Promise.resolve(null)), [enquiryId]),
    { events: QUOTE_EVENTS, deps: [enquiryId] },
  );
  const liveQuote = pre.data?.live ?? null;
  const quoteReady = !!pre.data?.ready;

  const raw = (lead.rawText || lead.productText || "").trim();
  const waiting = lead.stage === "new" ? formatElapsed(lead.createdAt, nowMs) : "";
  const subtitle = [lead.sourceName, fmtIstDateTime(lead.createdAt)].filter(Boolean).join(" · ") || "Quick Capture lead";

  return (
    <Modal wide title={lead.leadNo || "Lead"} subtitle={subtitle} onClose={onClose} headerRight={<LeadStageChip stage={lead.stage} />}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">Campaign</span>
          <AttributionChip
            attribution={lead.attribution}
            leadId={lead.id}
            leadLabel={lead.leadNo}
            onLoad={() => fetchCaptureLeadAttribution(lead.id)}
            onRefresh={async () => {
              const res = await refreshCaptureLeadAttribution(lead.id);
              onChanged();
              return res;
            }}
          />
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Fact label="Lead no." value={lead.leadNo} />
          <Fact label="Source" value={lead.sourceName || lead.sourceRaw} />
          <Fact label="Captured" value={fmtIstDateTime(lead.createdAt)} />
          <Fact label="Company" value={lead.clientCompany} />
          <Fact label="Contact" value={lead.contactName} />
          <Fact label="Phone" value={lead.contactPhone} />
          <Fact label="Email" value={lead.contactEmail} />
          <Fact label="Location" value={lead.location} />
          <Fact label="Product" value={lead.productText && lead.productText !== raw ? lead.productText : ""} />
          <Fact label="Quantity" value={lead.qtyText} />
          <Fact label="Specification" value={lead.specText && lead.specText !== raw ? lead.specText : ""} />
          <Fact label="Expected rate" value={lead.expectedRateAmount != null ? inr(lead.expectedRateAmount) : ""} />
          <Fact label="Estimate" value={lead.estNumber} />
          <Fact label="Quotation" value={liveQuote?.quoteNo} />
        </dl>

        {lead.stage === "unqualified" && lead.reasonDetail ? (
          <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
              {lead.unqualifiedBy ? `Enquiry deleted by ${lead.unqualifiedBy}` : "Unqualified remark"}
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--text-primary)]">{lead.reasonDetail}</p>
          </div>
        ) : null}

        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Lead / original request</p>
          <div className="mt-1 max-h-[45vh] overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)]">
            {raw || <span className="text-[var(--text-tertiary)]">No text captured.</span>}
          </div>
        </div>

        <LeadFollowupThread leadId={lead.id} onChanged={onChanged} />

        <div className="sticky bottom-0 -mx-5 -mb-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-card)] bg-[var(--bg-card)] px-5 py-3">
          {waiting ? (
            <span
              role="timer"
              aria-label={`Waiting for ${waiting}`}
              title="Pending in Quick Capture — create/link an enquiry or mark unqualified"
              className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-rose-600 dark:text-rose-400"
            >
              <Clock className="h-3 w-3 animate-pulse" aria-hidden="true" />
              {waiting}
            </span>
          ) : null}

          {lead.stage === "new" ? (
            <>
              <Button variant="primary" size="sm" onClick={() => onCreateEnquiry(lead)}
                title="Opens the enquiry form — the quotation is created once rates are ready">
                Create enquiry
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setLinking(true)}>Link existing</Button>
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Edit</Button>
              <Button variant="danger" size="sm" className="ml-auto" onClick={() => setUnqualifying(true)}>Mark unqualified</Button>
            </>
          ) : null}

          {lead.stage === "qualified" && lead.enquiryId ? (
            <>
              {pre.loading && !pre.data ? (
                <span className="text-[11px] text-[var(--text-tertiary)]">Checking quotation…</span>
              ) : null}
              {liveQuote ? (
                <>
                  <Button variant="primary" size="sm" onClick={() => setOpenQuoteId(liveQuote.id)}>
                    Open quotation {liveQuote.quoteNo}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => onOpenEnquiry(lead.enquiryId)}>Open enquiry</Button>
                </>
              ) : quoteReady ? (
                <>
                  <Button variant="primary" size="sm" onClick={() => setQuoteOpen(true)}>Create quotation</Button>
                  <Button variant="secondary" size="sm" onClick={() => onOpenEnquiry(lead.enquiryId)}>Open enquiry</Button>
                </>
              ) : (
                <Button variant="primary" size="sm" onClick={() => onOpenEnquiry(lead.enquiryId)}>Open enquiry</Button>
              )}
            </>
          ) : null}
        </div>
      </div>

      {editing ? <NewLeadModal lead={lead} onClose={() => setEditing(false)} onSaved={() => { onChanged(); onClose(); }} /> : null}
      {unqualifying ? <UnqualifyDialog lead={lead} onClose={() => setUnqualifying(false)} onSaved={() => { onChanged(); onClose(); }} /> : null}
      {linking ? (
        <LinkEnquiryModal lead={lead} onClose={() => setLinking(false)}
          onSaved={(enquiryId) => { onChanged(); onOpenEnquiry(enquiryId); }} />
      ) : null}
      {quoteOpen && pre.data?.enquiry ? (
        <CreateQuoteDrawer
          enquiry={pre.data.enquiry}
          onClose={() => setQuoteOpen(false)}
          onCreated={(id) => { setQuoteOpen(false); setOpenQuoteId(id); }}
        />
      ) : null}
      {openQuoteId ? <QuotationDrawer id={openQuoteId} onClose={() => setOpenQuoteId(null)} /> : null}
    </Modal>
  );
}
