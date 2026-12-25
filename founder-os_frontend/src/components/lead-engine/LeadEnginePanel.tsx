"use client";

// LeadEnginePanel — Sales → Lead Engine (2026-12-15; was Quick Capture).
// Two panes, one bar: Enquiries (the default landing — the tracker; its
// Queries lens now lives in the list's horizontal tabs, 2026-12-17) · Quick
// Capture (the lead pipeline: New / Qualified / Unqualified).
//
// Quick Capture → Enquiries bridge: creating/linking a lead opens the
// enquiry in the tracker (the tracker owns selection + the modal).
import React, { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { TabBar } from "@/components/ui";
import { useLiveQuery } from "@/hooks/useLiveData";
import type { CaptureLead } from "@/lead-engine/types";
import { LEAD_EVENTS, fetchCaptureCounts } from "@/lead-engine/api";

const EnquiryTracker = dynamic(() => import("@/components/EnquiryTracker"), { ssr: false });
const QuickCapturePane = dynamic(() => import("@/components/lead-engine/QuickCapturePane"), { ssr: false });

type Pane = "capture" | "enquiries";

export default function LeadEnginePanel() {
  const [pane, setPane] = useState<Pane>("enquiries");
  const [leadCreate, setLeadCreate] = useState<{ prefill: import("@/components/enquiry-modal/lead-prefill").LeadPrefill; nonce: number } | null>(null);
  const [openEnquiryId, setOpenEnquiryId] = useState<string | null>(null);
  const counts = useLiveQuery(useCallback(() => fetchCaptureCounts(), []), { events: LEAD_EVENTS });
  const newCount = counts.data?.new ?? 0;

  const createFromLead = (lead: CaptureLead) => {
    setLeadCreate({
      prefill: {
        description: (lead.rawText || lead.productText || "").trim(),
        sourceName: lead.sourceName || undefined,
        captureLeadId: lead.id,
      },
      nonce: Date.now(),
    });
    setPane("enquiries");
  };
  const openEnquiry = (enquiryId: string) => {
    setOpenEnquiryId(enquiryId);
    setPane("enquiries");
  };

  return (
    <div className="space-y-3">
      <TabBar<Pane>
        size="sm"
        variant="segmented"
        items={[
          { key: "enquiries", label: "Enquiries" },
          {
            key: "capture",
            label: "Quick Capture",
            count: newCount,
            tone: "danger",
            title: newCount > 0 ? `${newCount} new lead${newCount === 1 ? "" : "s"} waiting in Quick Capture` : "Quick Capture",
          },
        ]}
        active={pane}
        onChange={setPane}
      />
      {pane === "capture" ? (
        <QuickCapturePane
          counts={counts.data}
          onRefreshCounts={counts.refresh}
          onCreateEnquiry={createFromLead}
          onOpenEnquiry={openEnquiry}
        />
      ) : (
        <EnquiryTracker
          createTrigger={leadCreate}
          externalOpenId={openEnquiryId}
          onExternalOpened={() => setOpenEnquiryId(null)}
        />
      )}
    </div>
  );
}
