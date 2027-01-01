"use client";

// sales/tabs.ts — ONE home for the Sales tab definitions (extracted verbatim
// from SalesWorkspace; both it and the Sales Head dashboard render these).
// Same gates, same order, same persisted pick — add a section once here and
// both surfaces gain it. No panels; the one fetch is the team-lead check for
// Campaigns (team leads are roster rows, not a scope) (hosts map keys to
// their own dynamic imports, so chunks stay split per surface).
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/auth/AuthContext";
import { canView } from "@/auth/permissions";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { masterCapabilities } from "@/master-data/permissions";
import { hasSalesManagerAccess } from "@/components/sales-controller-panel/helpers";
import { useCampaignAccess } from "@/campaigns/api";
import { useDelegatedToMeCount } from "@/core-quote/useDelegatedToMeCount";

export type SalesTab = "quotation" | "lms" | "quick-capture" | "leaderboard" | "campaigns" | "master" | "dispatch" | "field" | "objections" | "controller";

export interface SalesTabDef {
  key: SalesTab;
  label: string;
  icon: string;
  /** Live count badge on the main tab (Quotes = active escalations to me). */
  count?: number;
  /** Frequently-used agent tabs highlighted in the Sales tab bar. */
  emphasis?: boolean;
}

export const SALES_TAB_STORAGE_KEY = "sales_tab";

/** One-time rename (2026-12-09): a pick stored under the old keys lands on the renamed tab. */
export const LEGACY_SALES_TABS: Record<string, SalesTab> = { followup: "quotation", enquiries: "quick-capture", analyzer: "quotation", products: "lms" };

/** Tabs this viewer may open (controller sits last so agent tabs never shift).
 *  LMS is a full-screen workspace dialog: selecting it opens the overlay
 *  instead of switching the underlying Sales panel, and closing it returns
 *  to the tab the user was already on. */
export function useSalesTabs(): {
  tabs: SalesTabDef[];
  active: SalesTab;
  setActive: (t: SalesTab) => void;
  lmsOpen: boolean;
  closeLms: () => void;
} {
  const { me } = useAuth();
  const caps = masterCapabilities(me);
  const canManage = hasSalesManagerAccess(me);
  const [rawTab, setStoredTab] = useLocalStorage<SalesTab>(SALES_TAB_STORAGE_KEY, "leaderboard");
  const [lmsOpen, setLmsOpen] = useState(false);
  const storedTab = (LEGACY_SALES_TABS[rawTab as string] ?? rawTab) as SalesTab;
  const campaignAccess = useCampaignAccess(!canManage && canView(me, "telecalling"));
  const canCampaigns = canManage || !!campaignAccess?.canView;
  const delegatedToMe = useDelegatedToMeCount(canView(me, "telecalling"));

  const tabs = useMemo<SalesTabDef[]>(() => {
    const out: SalesTabDef[] = [];
    // Leaderboard leads (founder order 2026-12-10), then the three
    // most-frequently-used desks: Lead Engine, Quotes and Dispatch.
    if (canView(me, "telecalling")) out.push({ key: "leaderboard", label: "Leaderboard", icon: "🏆" });
    if (canView(me, "enquiry-tracker") || canView(me, "telecalling")) {
      out.push({ key: "quick-capture", label: "Lead Engine", icon: "⚡", emphasis: true });
    }
    if (canView(me, "telecalling")) out.push({ key: "quotation", label: "Quotes", icon: "🧾", emphasis: true, count: delegatedToMe || undefined });
    // Dispatch sits next to Quotes — the sales agent's third frequent desk.
    if (canView(me, "crm") || canView(me, "telecalling") || canView(me, "dispatch")) {
      out.push({ key: "dispatch", label: "Dispatch", icon: "🚚", emphasis: true });
    }
    // Sales Academy (LMS): learning modules, progress, leaderboard and the
    // product knowledge library (the old Products tab now lives inside LMS).
    if (canView(me, "telecalling")) out.push({ key: "lms", label: "LMS", icon: "🎓", emphasis: false });
    // Campaigns: timed dialer campaigns — sales head / root and team leads only.
    if (canCampaigns) out.push({ key: "campaigns", label: "Campaigns", icon: "🎯" });
    if (caps.canView) out.push({ key: "master", label: "Customer Master", icon: "👥" });
    // Field Staff: daily visit tracking for the field force (mobile-web
    // check-in + mill rows + expenses + follow-ups). Same audience as the
    // leaderboard — agents log visits for field staff like field enquiries.
    if (canView(me, "telecalling") || canManage) {
      out.push({ key: "field", label: "Field Staff", icon: "🧑‍🌾" });
    }
    // Objections: what the field is hearing — same audience as the
    // leaderboard, every agent sees every objection. Controller stays last.
    if (canView(me, "telecalling") || canManage) {
      out.push({ key: "objections", label: "Objections", icon: "🛡️" });
    }
    // Controller is root/sales-head only and sits LAST so agents' tabs never shift.
    if (canManage) out.push({ key: "controller", label: "Controller", icon: "🎛️" });
    return out;
  }, [me, caps.canView, canManage, canCampaigns, delegatedToMe]);

  // Migrate one-time renames and legacy stored "lms" picks. A stored LMS pick
  // opens the full-screen dialog once (when the viewer may open it) and moves
  // the persisted pick to the first regular tab so closing has somewhere to go.
  useEffect(() => {
    // Wait for the viewer's tabs to resolve before migrating the stored pick.
    if (!tabs.length) return;
    if (storedTab === "lms") {
      if (tabs.some((t) => t.key === "lms")) setLmsOpen(true);
      setStoredTab(tabs.find((t) => t.key !== "lms")?.key ?? "leaderboard");
      return;
    }
    if (storedTab !== rawTab) setStoredTab(storedTab);
  }, [storedTab, rawTab, tabs, setStoredTab]);

  // Never land on a tab this user cannot open (or on the LMS overlay tab).
  // The pick persists across reloads so the highlight matches the view.
  const active = tabs.find((t) => t.key === storedTab && t.key !== "lms")?.key
    ?? tabs.find((t) => t.key !== "lms")?.key
    ?? "leaderboard";
  function setActive(t: SalesTab) {
    if (t === "lms") { setLmsOpen(true); return; }
    setStoredTab(t);
  }
  return { tabs, active, setActive, lmsOpen, closeLms: () => setLmsOpen(false) };
}
