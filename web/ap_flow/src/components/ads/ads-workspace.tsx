"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Eye,
  FileText,
  Link2,
  Loader2,
  Megaphone,
  MessageCircle,
  MousePointerClick,
  RefreshCw,
  Settings,
  Target,
} from "lucide-react";
import type { AdsOverview } from "@/lib/ads-types";
import { formatNumber, relativeTime } from "@/lib/format";
import { cn, PageHeader } from "../ui";
import { AdsDaily } from "./ads-daily";
import { AdsSetupForm } from "./ads-setup-form";
import { AdsHierarchy } from "./ads-hierarchy";
import { AdsResponses } from "./ads-responses";
import { AdsTracking } from "./ads-tracking";

type TabKey = "setup" | "campaigns" | "responses" | "tracking";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "setup", label: "Campaign setup" },
  { key: "campaigns", label: "Campaigns" },
  { key: "responses", label: "Responses" },
  { key: "tracking", label: "Tracking links" },
];

export function AdsWorkspace() {
  const [overview, setOverview] = useState<AdsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<TabKey>("setup");

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch("/api/ads", { cache: "no-store" });
      const data = (await response.json()) as { overview?: AdsOverview; error?: string };
      if (!response.ok || !data.overview) {
        setError(data.error || "Could not load Meta Ads.");
        return;
      }
      setOverview(data.overview);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function sync() {
    setSyncing(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/ads/sync", { method: "POST" });
      const data = (await response.json()) as {
        sync?: { campaigns: number; adsets: number; ads: number };
        error?: string;
      };
      if (!response.ok || !data.sync) {
        setError(data.error || "Could not sync Meta Ads.");
        return;
      }
      setNotice(
        "Synced " +
          formatNumber(data.sync.campaigns) +
          " campaigns, " +
          formatNumber(data.sync.adsets) +
          " ad sets and " +
          formatNumber(data.sync.ads) +
          " ads from Meta."
      );
      await load(true);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSyncing(false);
    }
  }

  const configured = Boolean(overview?.connection.configured);
  const stats = overview?.stats;

  const statCards = [
    { label: "Responses", value: stats?.responses || 0, hint: "All ad-attributed leads", icon: Target, tone: "bg-emerald-50 text-emerald-600" },
    { label: "Lead form leads", value: stats?.leadAds || 0, hint: "Meta instant forms", icon: FileText, tone: "bg-sky-50 text-sky-600" },
    { label: "Click-to-WhatsApp", value: stats?.ctwa || 0, hint: "Chats from WhatsApp ads", icon: MessageCircle, tone: "bg-lime-50 text-lime-700" },
    { label: "Landing forms", value: stats?.landingForms || 0, hint: "Tracked page submissions", icon: Eye, tone: "bg-violet-50 text-violet-600" },
    { label: "Link clicks", value: stats?.linkClicks || 0, hint: "Short /t links", icon: MousePointerClick, tone: "bg-amber-50 text-amber-600" },
    { label: "Page views", value: stats?.pageViews || 0, hint: "Tracked landing visits", icon: Link2, tone: "bg-slate-100 text-slate-600" },
  ];

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Acquisition"
        title="Meta Ads"
        description="Launch lead-form, click-to-WhatsApp and landing-page campaigns in Meta, then watch responses flow into your Global Inbox with first-party tracking."
        actions={
          <>
            <Link href="/settings/integrations/meta-ads" className="btn btn-ghost">
              <Settings size={14} /> Ads settings
            </Link>
            <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-ghost">
              {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Refresh
            </button>
            <button
              type="button"
              onClick={sync}
              disabled={syncing || !configured}
              className="btn btn-dark"
              title={configured ? "Mirror campaigns, ad sets and ads from Meta" : "Configure Meta Ads in Settings first"}
            >
              {syncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              {syncing ? "Syncing..." : "Sync from Meta"}
            </button>
          </>
        }
      />

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11.5px] text-rose-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss error">×</button>
        </div>
      ) : null}
      {notice ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11.5px] text-emerald-800">
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice">×</button>
        </div>
      ) : null}

      {!loading && overview && !configured ? (
        <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700">
              <Megaphone size={17} />
            </div>
            <div>
              <h2 className="text-[13px] font-semibold text-amber-900">Finish the Meta Ads connection</h2>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-amber-800">
                Add your ad account ID, Facebook Page ID and access token in Settings. A system user token with
                ads_management, ads_read, leads_retrieval and pages_show_list covers campaign creation and lead sync.
              </p>
            </div>
          </div>
          <Link href="/settings/integrations/meta-ads" className="btn btn-dark shrink-0">
            <Settings size={14} /> Open Settings
          </Link>
        </div>
      ) : null}

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {statCards.map((card) => (
          <div key={card.label} className="app-card px-4 py-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">{card.label}</p>
                <p className="mt-1.5 text-[21px] font-semibold tabular-nums tracking-[-0.04em] text-[var(--ink)]">
                  {formatNumber(card.value)}
                </p>
              </div>
              <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", card.tone)}>
                <card.icon size={15} />
              </span>
            </div>
            <p className="mt-1 text-[10px] text-slate-400">{card.hint}</p>
          </div>
        ))}
      </div>

      {overview ? <AdsDaily points={overview.daily} /> : null}

      <div className="mt-5 flex flex-wrap items-center gap-2 border-b border-[var(--line)] pb-3">
        {TABS.map((item) => {
          const count =
            item.key === "campaigns"
              ? overview?.campaigns.length
              : item.key === "responses"
                ? overview?.stats.responses
                : item.key === "tracking"
                  ? overview?.links.length
                  : null;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-medium transition",
                tab === item.key ? "bg-[#141412] text-white" : "text-slate-500 hover:bg-slate-100"
              )}
            >
              {item.label}
              {typeof count === "number" ? (
                <span className={cn("rounded-full px-1.5 text-[9.5px]", tab === item.key ? "bg-white/15 text-white" : "bg-slate-100 text-slate-500")}>
                  {formatNumber(count)}
                </span>
              ) : null}
            </button>
          );
        })}
        {overview?.lastSyncedAt ? (
          <span className="ml-auto text-[10px] text-slate-400">Last synced {relativeTime(overview.lastSyncedAt)}</span>
        ) : null}
      </div>

      <div className="mt-5">
        {loading && !overview ? (
          <div className="app-card flex items-center justify-center gap-2 px-5 py-16 text-[12px] text-slate-400">
            <Loader2 size={15} className="animate-spin" /> Loading Meta Ads workspace...
          </div>
        ) : null}
        {overview && tab === "setup" ? (
          <AdsSetupForm configured={configured} links={overview.links} onCreated={() => void load(true)} />
        ) : null}
        {overview && tab === "campaigns" ? (
          <AdsHierarchy overview={overview} onChanged={() => void load(true)} onSync={sync} syncing={syncing} />
        ) : null}
        {overview && tab === "responses" ? <AdsResponses responses={overview.responses} stats={overview.stats} /> : null}
        {overview && tab === "tracking" ? (
          <AdsTracking links={overview.links} events={overview.recentEvents} onChanged={() => void load(true)} />
        ) : null}
      </div>
    </div>
  );
}
