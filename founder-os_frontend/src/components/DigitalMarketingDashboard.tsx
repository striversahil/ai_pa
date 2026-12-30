"use client";

// DigitalMarketingDashboard — live digital lead dashboard.
//
// Tabs: Dashboard (live from Sales Quick Capture) · Lead Capture · ADS ·
// Open Tasks. The old recurring taskbar / KPI charts / Controller are retired.
// The date-range filter is the same shared Sales period picker.
import React, { useCallback, useState } from "react";
import { useLiveDashboard } from "@/hooks/useLiveData";
import { TabBar } from "@/components/ui/TabBar";
import PeriodRangePicker, { type PeriodOption } from "@/components/ui/PeriodRangePicker";
import { workspaceDataUrl } from "@/workspaces/api";
import type { DmLeadDashboard } from "@/digital-marketing/types";
import LeadDashboard from "./digital-marketing-dashboard/LeadDashboard";
import LeadCaptureTab from "./digital-marketing-dashboard/LeadCaptureTab";
import DigitalMarketingAds from "./DigitalMarketingAds";
import DigitalMarketingOpenTasks from "./DigitalMarketingOpenTasks";
import { ProductDatabaseTab } from "./digital-marketing/ProductDatabaseTab";

type DmView = "dashboard" | "capture" | "database" | "ads" | "open";

const PERIODS: PeriodOption[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "This Week" },
  { key: "lastweek", label: "Last Week" },
  { key: "month", label: "This Month" },
  { key: "lastmonth", label: "Last Month" },
  { key: "year", label: "This Year" },
  { key: "lastyear", label: "Last Year" },
];

const TABS: { key: DmView; label: string; icon: string }[] = [
  { key: "dashboard", label: "Dashboard", icon: "📊" },
  { key: "capture", label: "Lead Capture", icon: "➕" },
  { key: "database", label: "Product Database", icon: "📦" },
  { key: "ads", label: "ADS", icon: "📢" },
  { key: "open", label: "Open Tasks", icon: "🗂️" },
];

function istToday(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).slice(0, 10);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export default function DigitalMarketingDashboard() {
  const [view, setView] = useState<DmView>("dashboard");
  const [period, setPeriod] = useState("week");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const periodQuery = range ? `from=${range.from}&to=${range.to}` : `period=${period}`;

  const dash = useLiveDashboard<DmLeadDashboard>(
    useCallback(async () => {
      const res = await fetch(`${workspaceDataUrl("digital-marketing")}?${periodQuery}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Load failed (HTTP ${res.status})`);
      return res.json();
    }, [periodQuery]),
    { events: ["leads", "digital-marketing"], deps: [periodQuery], pollMs: 60000 },
  );
  const data = dash.data;

  return (
    <div className="space-y-4 text-zinc-900 dark:text-zinc-100">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Digital Marketing <span className="text-xs font-medium text-zinc-500">· live lead pipeline</span></h2>
          {data ? (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
              <span className="font-bold text-zinc-800 dark:text-zinc-100">📅 {data.meta.from} → {data.meta.to}</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">✓ {data.counts.qualified} qualified</span>
              <span className="font-bold text-amber-600 dark:text-amber-400">◷ {data.counts.new} unattended</span>
              <span className="font-bold text-rose-600 dark:text-rose-400">✕ {data.counts.unqualified} unqualified</span>
            </div>
          ) : null}
        </div>
        {view === "dashboard" ? (
          <PeriodRangePicker
            period={period}
            periods={PERIODS}
            onPeriod={(p) => { setPeriod(p); setRange(null); }}
            today={data?.meta.today || istToday()}
            custom={range}
            seed={range ?? (data?.meta.from && data?.meta.to ? { from: data.meta.from, to: data.meta.to } : null)}
            customClamped={!!(range && data?.meta.clamped)}
            onCustom={(from, to) => setRange({ from, to })}
            onClearCustom={() => setRange(null)}
          />
        ) : null}
      </div>

      <TabBar<DmView>
        items={TABS}
        active={view}
        onChange={setView}
      />

      {dash.loading && !data && view === "dashboard" ? (
        <div className="py-16 text-center text-sm text-zinc-500 animate-pulse">Loading digital lead dashboard…</div>
      ) : null}
      {Boolean((dash as any).error) && view === "dashboard" ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm text-rose-400">
          Failed to load: {String((dash as any).error)}{" "}
          <button onClick={() => dash.refresh()} className="ml-2 underline cursor-pointer">Retry</button>
        </div>
      ) : null}
      {view === "dashboard" && data ? <LeadDashboard data={data} onChanged={() => dash.refresh()} /> : null}
      {view === "capture" ? <LeadCaptureTab onSaved={() => dash.refresh()} /> : null}
      {view === "database" ? <ProductDatabaseTab /> : null}
      {view === "ads" ? <DigitalMarketingAds /> : null}
      {view === "open" ? <DigitalMarketingOpenTasks /> : null}
    </div>
  );
}
