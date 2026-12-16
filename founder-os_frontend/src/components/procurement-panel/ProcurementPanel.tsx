"use client";

// ProcurementPanel — the merged procurement workspace (2026-12-16).
//
// Two panels behind one tab bar (the Sales-workspace pattern):
//   Sourcing Queue — the vendor-rate queue (was `enquiry-procurement`), items
//                    awaiting rates with client PII hidden.
//   Product Line   — products, specs, vendors and rates. Procurement may edit
//                    a product's definition until management CONCLUDES it, then
//                    raises a change request; vendors and rates stay editable.
import React from "react";
import dynamic from "next/dynamic";
import { SectionTabs } from "@/components/ui";
import { useLocalStorage } from "@/hooks/useLocalStorage";

const SourcingQueue = dynamic(() => import("@/components/ProcurementQueue"), { ssr: false });
const ProductLinePanel = dynamic(() => import("@/components/product-line/ProductLinePanel"), { ssr: false });

type Tab = "sourcing" | "product-line";

export default function ProcurementPanel() {
  const [tab, setTab] = useLocalStorage<Tab>("procurement_panel_tab", "sourcing");

  return (
    <SectionTabs
      title="Procurement Panel"
      subtitle="Source vendor rates and maintain the product line you quote against."
      tabs={[
        { key: "sourcing", label: "Sourcing Queue", icon: "📥" },
        { key: "product-line", label: "Product Line", icon: "📦" },
      ]}
      active={tab}
      onChange={setTab}
    >
      {tab === "sourcing" ? <SourcingQueue /> : <ProductLinePanel mode="procurement" />}
    </SectionTabs>
  );
}
