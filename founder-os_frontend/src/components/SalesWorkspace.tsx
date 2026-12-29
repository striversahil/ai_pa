"use client";

// SalesWorkspace — the ONE sales surface.
//
// Leaderboard, analyzer, enquiry pipeline, customer book, region dispatch and the
// Root/sales-head Controller behind a single sticky horizontal tab bar.
// Enquiries and Customer Master stay global (the whole book is visible to
// sales); only Dispatch is region-owned (server-enforced from the roster row).
//
// Tabs live in sales/tabs.ts (shared with the Sales Head dashboard) — this
// file only maps tab keys to its lazy panels.
import React from "react";
import dynamic from "next/dynamic";
import { useSalesTabs } from "@/sales/tabs";
import { SectionTabs } from "@/components/ui";

// Lazy panels: opening Sales must not parse the leaderboard + customer book +
// dispatch bundle at once. Next dynamic() keeps each in its own chunk.
const TelecallingDashboard = dynamic(() => import("./TelecallingDashboard"), { ssr: false });
const Analyzer = dynamic(() => import("./QuoteAnalyzer"), { ssr: false });
const CampaignsPanel = dynamic(() => import("./campaigns/CampaignsPanel"), { ssr: false });
const QuotationBoard = dynamic(() => import("./core-quote/QuotationBoard"), { ssr: false });
const SalesProductsTab = dynamic(() => import("./sales-products/SalesProductsTab"), { ssr: false });
const LeadEnginePanel = dynamic(() => import("./lead-engine/LeadEnginePanel"), { ssr: false });
const DigitalLeadAlert = dynamic(() => import("./lead-engine/DigitalLeadAlert"), { ssr: false });
const MasterDataView = dynamic(() => import("./master-data/MasterDataView"), { ssr: false });
const SalesDispatchPanel = dynamic(() => import("./SalesDispatchPanel"), { ssr: false });
const FieldStaffPanel = dynamic(() => import("./FieldStaffPanel"), { ssr: false });
const SalesObjectionsPanel = dynamic(() => import("./SalesObjectionsPanel"), { ssr: false });
const SalesControllerPanel = dynamic(() => import("./SalesControllerPanel"), { ssr: false });

export default function SalesWorkspace() {
  const { tabs, active, setActive } = useSalesTabs();
  const [leadCaptureSignal, setLeadCaptureSignal] = React.useState(0);

  if (tabs.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-8 text-center">
        <p className="text-sm font-semibold text-[var(--text-primary)]">No sales panels are available to this login</p>
        <p className="mx-auto mt-1 max-w-md text-xs text-[var(--text-secondary)]">
          Ask root for the telecalling scope (Sales workspace) or the dispatch scope.
        </p>
      </div>
    );
  }

  return (
    <SectionTabs
      title="Sales"
      subtitle="Leaderboard, analyzer, enquiry pipeline, customer book, region dispatch, field objections — one place."
      tabs={tabs.map((t) => ({ key: t.key, label: t.label, icon: t.icon }))}
      active={active}
      onChange={(k) => setActive(k)}
    >
      {active === "quotation" && <QuotationBoard />}
      {active === "products" && <SalesProductsTab />}
      {active === "quick-capture" && (
        <LeadEnginePanel
          openCaptureSignal={leadCaptureSignal}
          onCaptureSignalHandled={() => setLeadCaptureSignal(0)}
        />
      )}
      {active === "leaderboard" && <TelecallingDashboard />}
      {active === "campaigns" && <CampaignsPanel />}
      {active === "analyzer" && <Analyzer />}
      {active === "master" && <MasterDataView />}
      {active === "dispatch" && <SalesDispatchPanel />}
      {active === "field" && <FieldStaffPanel />}
      {active === "objections" && <SalesObjectionsPanel />}
      {active === "controller" && <SalesControllerPanel />}
      <DigitalLeadAlert onOpen={() => { setLeadCaptureSignal((n) => n + 1); setActive("quick-capture"); }} />
    </SectionTabs>
  );
}
