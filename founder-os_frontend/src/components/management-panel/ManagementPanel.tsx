"use client";

// ManagementPanel — the merged management workspace (2026-12-16).
//
// Four panels behind one tab bar (the Sales-workspace pattern):
//   Review Queue — the rate-review queues (was `enquiry-management`): Active /
//                  Queries / Pending from Sales / Pending from Procurement /
//                  History (sortable + date-filtered).
//   Quotes       — the SAME quotes board the sales team uses.
//   Product Line — full catalogue authority: products, specs, vendors, rates,
//                  Sales Rate and procurement change requests.
//   Dispatch     — the same read-focused region dispatch view Sales uses.
import React from "react";
import dynamic from "next/dynamic";
import { SectionTabs } from "@/components/ui";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { useDelegatedToMeCount } from "@/core-quote/useDelegatedToMeCount";

const ReviewQueue = dynamic(() => import("@/components/ManagementReview"), { ssr: false });
const QuotationBoard = dynamic(() => import("@/components/core-quote/QuotationBoard"), { ssr: false });
const ProductLinePanel = dynamic(() => import("@/components/product-line/ProductLinePanel"), { ssr: false });
const DispatchPanel = dynamic(() => import("@/components/SalesDispatchPanel"), { ssr: false });

type Tab = "review" | "quotes" | "product-line" | "dispatch";

export default function ManagementPanel() {
  const [tab, setTab] = useLocalStorage<Tab>("management_panel_tab", "review");
  const delegatedToMe = useDelegatedToMeCount();

  return (
    <SectionTabs
      title="Management Panel"
      subtitle="Rate review, quotes, the product line and dispatch — one place."
      tabs={[
        { key: "review", label: "Review Queue", icon: "🧭" },
        { key: "quotes", label: "Quotes", icon: "🧾", count: delegatedToMe || undefined },
        { key: "product-line", label: "Product Line", icon: "📦" },
        { key: "dispatch", label: "Dispatch", icon: "🚚" },
      ]}
      active={tab}
      onChange={setTab}
    >
      {tab === "review" && <ReviewQueue />}
      {tab === "quotes" && <QuotationBoard preferEscalated />}
      {tab === "product-line" && <ProductLinePanel mode="management" />}
      {tab === "dispatch" && <DispatchPanel />}
    </SectionTabs>
  );
}
