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
import { TabBar } from "@/components/ui";

// Lazy panels: opening Sales must not parse the leaderboard + customer book +
// dispatch bundle at once. Next dynamic() keeps each in its own chunk.
const TelecallingDashboard = dynamic(() => import("./TelecallingDashboard"), { ssr: false });
const Analyzer = dynamic(() => import("./ZohoEstimates"), { ssr: false });
const CampaignsPanel = dynamic(() => import("./campaigns/CampaignsPanel"), { ssr: false });
const QuotationBoard = dynamic(() => import("./core-quote/QuotationBoard"), { ssr: false });
const QuickCapturePanel = dynamic(() => import("./core-quote/QuickCapturePanel"), { ssr: false });
const MasterDataView = dynamic(() => import("./master-data/MasterDataView"), { ssr: false });
const SalesDispatchPanel = dynamic(() => import("./SalesDispatchPanel"), { ssr: false });
const FieldStaffPanel = dynamic(() => import("./FieldStaffPanel"), { ssr: false });
const SalesObjectionsPanel = dynamic(() => import("./SalesObjectionsPanel"), { ssr: false });
const SalesControllerPanel = dynamic(() => import("./SalesControllerPanel"), { ssr: false });

export default function SalesWorkspace() {
  const { tabs, active, setActive } = useSalesTabs();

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
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-[var(--text-primary)]">Sales</h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Leaderboard, analyzer, enquiry pipeline, customer book, region dispatch, field objections — one place.
          </p>
        </div>
      </header>

      {/* Sticky section switch: one left-pinned segmented track on an OPAQUE
          full-bleed strip. A translucent bar let the scrolled board peek
          through the padding; the portal-based Modal owns every overlay. */}
      <div className="sticky top-[57px] z-20 -mx-4 border-b border-[var(--border-card)]/70 bg-[var(--bg-app)] px-4 py-2.5 md:top-0 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
        <div className="flex min-w-0 justify-start">
          <TabBar
            ariaLabel="Sales sections"
            variant="segmented"
            items={tabs.map((t) => ({ key: t.key, label: t.label, icon: t.icon }))}
            active={active}
            onChange={(k) => setActive(k as typeof active)}
            className="w-fit max-w-full"
          />
        </div>
      </div>

      <div>
        {active === "quotation" && <QuotationBoard />}
        {active === "quick-capture" && <QuickCapturePanel />}
        {active === "leaderboard" && <TelecallingDashboard />}
        {active === "campaigns" && <CampaignsPanel />}
        {active === "analyzer" && <Analyzer />}
        {active === "master" && <MasterDataView />}
        {active === "dispatch" && <SalesDispatchPanel />}
        {active === "field" && <FieldStaffPanel />}
        {active === "objections" && <SalesObjectionsPanel />}
        {active === "controller" && <SalesControllerPanel />}
      </div>
    </div>
  );
}
