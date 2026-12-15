"use client";

// LeadEnginePanel — Sales → Lead Engine (2026-12-15; was Quick Capture).
// Three panes, one bar: Quick Capture (the lead pipeline: New / Qualified /
// Unqualified) · Enquiries (the tracker; its own board toggle stays hidden so
// there is exactly one set of tabs) · Queries (this desk's thread inbox).
//
// Quick Capture → Enquiries bridge: creating/linking a lead opens the
// enquiry in the tracker (the tracker owns selection + the modal).
import React, { useState } from "react";
import dynamic from "next/dynamic";
import { TabBar } from "@/components/ui";
import { useDeskInbox } from "@/enquiry-threads/useThreads";
import ThreadInbox from "@/components/enquiry-threads/ThreadInbox";
import type { CaptureLead } from "@/lead-engine/types";

const EnquiryTracker = dynamic(() => import("@/components/EnquiryTracker"), { ssr: false });
const QuickCapturePane = dynamic(() => import("@/components/lead-engine/QuickCapturePane"), { ssr: false });

type Pane = "capture" | "enquiries" | "queries";

function SalesQueriesPane() {
  const inbox = useDeskInbox("sales");
  return <ThreadInbox desk="sales" inbox={inbox} />;
}

export default function LeadEnginePanel() {
  const [pane, setPane] = useState<Pane>("capture");
  const [leadCreate, setLeadCreate] = useState<{ prefill: import("@/components/enquiry-modal/lead-prefill").LeadPrefill; nonce: number } | null>(null);
  const [openEnquiryId, setOpenEnquiryId] = useState<string | null>(null);

  const createFromLead = (lead: CaptureLead) => {
    setLeadCreate({
      prefill: {
        clientCompany: lead.clientCompany,
        contactName: lead.contactName,
        contactEmail: lead.contactEmail,
        contactPhone: lead.contactPhone,
        description: lead.productText || lead.specText,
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
          { key: "capture", label: "Quick Capture" },
          { key: "enquiries", label: "Enquiries" },
          { key: "queries", label: "Queries" },
        ]}
        active={pane}
        onChange={setPane}
      />
      {pane === "capture" ? (
        <QuickCapturePane onCreateEnquiry={createFromLead} onOpenEnquiry={openEnquiry} />
      ) : pane === "queries" ? (
        <SalesQueriesPane />
      ) : (
        <EnquiryTracker
          showBoardTabs={false}
          createTrigger={leadCreate}
          externalOpenId={openEnquiryId}
          onExternalOpened={() => setOpenEnquiryId(null)}
        />
      )}
    </div>
  );
}
