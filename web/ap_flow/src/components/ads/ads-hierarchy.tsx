"use client";

import { useState } from "react";
import { AlertTriangle, CalendarClock, ChevronDown, Loader2, Megaphone, Pause, Play, RefreshCw } from "lucide-react";
import type { AdsOverview, AdEntityLevel, AdStatus, StoredAd, StoredAdCampaign, StoredAdSet } from "@/lib/ads-types";
import { minorToMajor } from "@/lib/ads-utils";
import { formatDate, formatNumber, relativeTime } from "@/lib/format";
import { cn, EmptyState } from "../ui";
import { ScheduleDialog } from "../scheduler/schedule-dialog";

function statusTone(status: string | null | undefined): string {
  const value = String(status || "").toUpperCase();
  if (value === "ACTIVE") return "bg-emerald-50 text-emerald-700";
  if (["PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "DISABLED"].includes(value)) return "bg-amber-50 text-amber-700";
  if (value === "ARCHIVED") return "bg-slate-100 text-slate-500";
  return "bg-rose-50 text-rose-700";
}

function isActive(status: string | null | undefined): boolean {
  return String(status || "").toUpperCase() === "ACTIVE";
}

export function AdsHierarchy({
  overview,
  onChanged,
  onSync,
  syncing,
}: {
  overview: AdsOverview;
  onChanged: () => void;
  onSync: () => void;
  syncing: boolean;
}) {
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [scheduleTarget, setScheduleTarget] = useState<{
    level: AdEntityLevel;
    id: string;
    name: string;
    status: AdStatus;
  } | null>(null);

  const campaigns = overview.campaigns;
  const adsetsByCampaign = new Map<string, StoredAdSet[]>();
  for (const adset of overview.adsets) {
    const list = adsetsByCampaign.get(adset.campaign_meta_id) || [];
    list.push(adset);
    adsetsByCampaign.set(adset.campaign_meta_id, list);
  }
  const adsByAdSet = new Map<string, StoredAd[]>();
  for (const ad of overview.ads) {
    const list = adsByAdSet.get(ad.adset_meta_id) || [];
    list.push(ad);
    adsByAdSet.set(ad.adset_meta_id, list);
  }

  async function toggle(level: AdEntityLevel, id: string, current: string | null | undefined) {
    const nextStatus: AdStatus = isActive(current) ? "PAUSED" : "ACTIVE";
    const key = level + ":" + id;
    setBusy(key);
    setError("");
    try {
      const response = await fetch("/api/ads/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ level, id, status: nextStatus }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "Could not update the status in Meta.");
        return;
      }
      onChanged();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  if (campaigns.length === 0) {
    return (
      <div className="space-y-4">
        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11px] text-rose-700">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" /> <span>{error}</span>
          </div>
        ) : null}
        <EmptyState
          icon={Megaphone}
          title="No Meta campaigns mirrored yet"
          description="Create your first campaign in Campaign setup, or sync existing campaigns, ad sets and ads from your Meta ad account."
          action={
            <button type="button" onClick={onSync} disabled={syncing || !overview.connection.configured} className="btn btn-dark">
              {syncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Sync from Meta
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11px] text-rose-700">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" /> <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss error">×</button>
        </div>
      ) : null}
      {notice ? (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11px] text-emerald-800">
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice">×</button>
        </div>
      ) : null}

      {campaigns.map((campaign: StoredAdCampaign) => {
        const adsets = adsetsByCampaign.get(campaign.meta_id) || [];
        const expanded = open[campaign.id] !== false;
        const campaignBusy = busy === "campaign:" + campaign.meta_id;
        return (
          <section key={campaign.id} className="app-card overflow-hidden">
            <div className="flex flex-wrap items-start gap-3 px-5 py-4">
              <button
                type="button"
                onClick={() => setOpen((current) => ({ ...current, [campaign.id]: !expanded }))}
                aria-label={expanded ? "Collapse campaign" : "Expand campaign"}
                className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--brand-soft)] text-[#596b13]"
              >
                <ChevronDown size={15} className={cn("transition-transform", !expanded && "-rotate-90")} />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[14px] font-semibold tracking-[-0.02em] text-[var(--ink)]">{campaign.name}</h2>
                  <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide", statusTone(campaign.effective_status || campaign.status))}>
                    {campaign.effective_status || campaign.status || "UNKNOWN"}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-500">
                    {campaign.objective || "OBJECTIVE"}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  <span className="mono">ID {campaign.meta_id}</span>
                  {campaign.daily_budget !== null ? <span>Daily budget {formatNumber(minorToMajor(campaign.daily_budget))}</span> : null}
                  {campaign.created_time ? <span>Created {formatDate(campaign.created_time)}</span> : null}
                  <span>Synced {relativeTime(campaign.synced_at)}</span>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => toggle("campaign", campaign.meta_id, campaign.effective_status || campaign.status)}
                  disabled={campaignBusy}
                  className="btn btn-ghost btn-sm shrink-0"
                >
                  {campaignBusy ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : isActive(campaign.effective_status || campaign.status) ? (
                    <Pause size={12} />
                  ) : (
                    <Play size={12} />
                  )}
                  {isActive(campaign.effective_status || campaign.status) ? "Pause" : "Activate"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setScheduleTarget({
                      level: "campaign",
                      id: campaign.meta_id,
                      name: campaign.name,
                      status: isActive(campaign.effective_status || campaign.status) ? "PAUSED" : "ACTIVE",
                    })
                  }
                  className="btn btn-ghost btn-sm px-2"
                  title="Schedule campaign status change"
                >
                  <CalendarClock size={12} />
                </button>
              </div>
            </div>

            {expanded ? (
              <div className="space-y-3 border-t border-[var(--line)] bg-[#fafaf7] px-5 py-4">
                {adsets.length === 0 ? (
                  <p className="text-[11px] text-slate-400">No ad sets mirrored for this campaign yet. Run Sync from Meta.</p>
                ) : null}
                {adsets.map((adset) => {
                  const ads = adsByAdSet.get(adset.meta_id) || [];
                  const adsetBusy = busy === "adset:" + adset.meta_id;
                  const targeting = adset.targeting || {};
                  const geo = (targeting.geo_locations as { countries?: string[] } | undefined)?.countries || [];
                  return (
                    <div key={adset.id} className="rounded-xl border border-[var(--line)] bg-white px-4 py-3">
                      <div className="flex flex-wrap items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-[12px] font-semibold text-slate-800">{adset.name}</h3>
                            <span className={cn("rounded-full px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide", statusTone(adset.effective_status || adset.status))}>
                              {adset.effective_status || adset.status || "UNKNOWN"}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[9.5px] text-slate-400">
                            <span className="mono">ID {adset.meta_id}</span>
                            {adset.optimization_goal ? <span>{adset.optimization_goal}</span> : null}
                            {adset.destination_type ? <span>Destination {adset.destination_type}</span> : null}
                            {adset.daily_budget !== null ? <span>Budget {formatNumber(minorToMajor(adset.daily_budget))}</span> : null}
                            {geo.length > 0 ? <span>Geo {geo.join(", ")}</span> : null}
                            {targeting.age_min ? <span>Age {String(targeting.age_min)}–{String(targeting.age_max)}</span> : null}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => toggle("adset", adset.meta_id, adset.effective_status || adset.status)}
                            disabled={adsetBusy}
                            className="btn btn-ghost btn-sm shrink-0"
                          >
                            {adsetBusy ? <Loader2 size={11} className="animate-spin" /> : isActive(adset.effective_status || adset.status) ? <Pause size={11} /> : <Play size={11} />}
                            {isActive(adset.effective_status || adset.status) ? "Pause" : "Activate"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setScheduleTarget({
                                level: "adset",
                                id: adset.meta_id,
                                name: adset.name,
                                status: isActive(adset.effective_status || adset.status) ? "PAUSED" : "ACTIVE",
                              })
                            }
                            className="btn btn-ghost btn-sm px-2"
                            title="Schedule ad set status change"
                          >
                            <CalendarClock size={11} />
                          </button>
                        </div>
                      </div>

                      {ads.length > 0 ? (
                        <div className="mt-2.5 space-y-1.5 border-t border-dashed border-[var(--line)] pt-2.5">
                          {ads.map((ad) => {
                            const adBusy = busy === "ad:" + ad.meta_id;
                            return (
                              <div key={ad.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-[#fafaf7] px-2.5 py-2">
                                <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-slate-700">{ad.name}</span>
                                <span className="mono text-[9px] text-slate-400">{ad.meta_id}</span>
                                <span className={cn("rounded-full px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide", statusTone(ad.effective_status || ad.status))}>
                                  {ad.effective_status || ad.status || "UNKNOWN"}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => toggle("ad", ad.meta_id, ad.effective_status || ad.status)}
                                  disabled={adBusy}
                                  className="btn btn-ghost btn-sm px-2 py-1"
                                  title={isActive(ad.effective_status || ad.status) ? "Pause ad" : "Activate ad"}
                                >
                                  {adBusy ? <Loader2 size={11} className="animate-spin" /> : isActive(ad.effective_status || ad.status) ? <Pause size={11} /> : <Play size={11} />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setScheduleTarget({
                                      level: "ad",
                                      id: ad.meta_id,
                                      name: ad.name,
                                      status: isActive(ad.effective_status || ad.status) ? "PAUSED" : "ACTIVE",
                                    })
                                  }
                                  className="btn btn-ghost btn-sm px-2 py-1"
                                  title="Schedule ad status change"
                                >
                                  <CalendarClock size={11} />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="mt-2 border-t border-dashed border-[var(--line)] pt-2 text-[10px] text-slate-400">No ads mirrored for this ad set.</p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>
        );
      })}

      {scheduleTarget ? (
        <ScheduleDialog
          open={Boolean(scheduleTarget)}
          onClose={() => setScheduleTarget(null)}
          title="Schedule Meta Ads status"
          kind="ads.status"
          payload={{ level: scheduleTarget.level, id: scheduleTarget.id, status: scheduleTarget.status }}
          defaultName={scheduleTarget.status.toLowerCase() + " · " + scheduleTarget.name}
          allowRecurrence={false}
          onCreated={() => setNotice("Meta Ads status change scheduled. Manage it in Schedules.")}
        />
      ) : null}
    </div>
  );
}
