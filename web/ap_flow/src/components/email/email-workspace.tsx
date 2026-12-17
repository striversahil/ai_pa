"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock3,
  Loader2,
  Mail,
  MailCheck,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { EmailOverview } from "@/lib/email-types";
import { formatNumber, percent, relativeTime } from "@/lib/format";
import { cn, PageHeader } from "../ui";
import { EmailCampaigns } from "./email-campaigns";
import { EmailDeliverability } from "./email-deliverability";

type TabKey = "campaigns" | "deliverability" | "activity";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "campaigns", label: "Campaigns" },
  { key: "deliverability", label: "Deliverability" },
  { key: "activity", label: "Activity" },
];

export function EmailWorkspace() {
  const [overview, setOverview] = useState<EmailOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<TabKey>("campaigns");
  const [composerOpen, setComposerOpen] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch("/api/email", { cache: "no-store" });
      const data = (await response.json()) as { overview?: EmailOverview; error?: string };
      if (!response.ok || !data.overview) {
        setError(data.error || "Could not load Email Marketing.");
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

  const settings = overview?.settings;
  const stats = overview?.stats;
  const configured = Boolean(settings?.fromEmail && settings?.domain);
  const deliveryRate = stats && stats.sent > 0 ? percent(stats.delivered, stats.sent) : 0;

  const statCards = [
    { label: "Email audience", value: overview?.audience.eligible || 0, hint: (overview?.audience.suppressed || 0) + " suppressed", icon: Users, tone: "bg-emerald-50 text-emerald-600" },
    { label: "Campaigns", value: stats?.campaigns || 0, hint: (stats?.active || 0) + " active · " + (stats?.completed || 0) + " done", icon: Mail, tone: "bg-sky-50 text-sky-600" },
    { label: "Emails sent", value: stats?.sent || 0, hint: "Accepted by provider", icon: Send, tone: "bg-indigo-50 text-indigo-600" },
    { label: "Delivered", value: stats?.delivered || 0, hint: deliveryRate + "% of sent", icon: MailCheck, tone: "bg-lime-50 text-lime-700" },
    { label: "Bounced", value: stats?.bounced || 0, hint: "Auto-suppressed", icon: Ban, tone: "bg-rose-50 text-rose-600" },
    { label: "Complaints", value: stats?.complained || 0, hint: (stats?.unsubscribed || 0) + " unsubscribed", icon: ShieldCheck, tone: "bg-amber-50 text-amber-600" },
  ];

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Email Marketing"
        title="Email"
        description="Write and send email campaigns to your unified contact audience with one-click unsubscribe, automatic bounce and complaint suppression, DNS authentication checks and warmup throttling."
        actions={
          <>
            <Link href="/audience?tab=email" className="btn btn-ghost">
              <Users size={14} /> Audience
            </Link>
            <Link href="/settings/integrations/email" className="btn btn-ghost">
              <Settings size={14} /> Email settings
            </Link>
            <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-ghost">
              {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("campaigns");
                setComposerOpen(true);
              }}
              className="btn btn-primary"
            >
              <Plus size={15} /> New campaign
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

      {!loading && overview && !configured ? (
        <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700">
              <Mail size={17} />
            </div>
            <div>
              <h2 className="text-[13px] font-semibold text-amber-900">Set your sending domain</h2>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-amber-800">
                Add your from email, sending domain and warmup limits in Settings. You can build drafts and audiences
                now; live sending starts once the domain is onboarded in Cloudflare Email Service.
              </p>
            </div>
          </div>
          <Link href="/settings/integrations/email" className="btn btn-dark shrink-0">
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

      <div className="mb-5 flex flex-wrap items-center gap-2 border-b border-[var(--line)] pb-3">
        {TABS.map((item) => {
          const count =
            item.key === "campaigns"
              ? overview?.campaigns.length
              : item.key === "activity"
                ? overview?.events.length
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
                <span
                  className={cn(
                    "rounded-full px-1.5 text-[9.5px]",
                    tab === item.key ? "bg-white/15 text-white" : "bg-slate-100 text-slate-500"
                  )}
                >
                  {formatNumber(count)}
                </span>
              ) : null}
            </button>
          );
        })}
        {overview?.warmup ? (
          <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] text-slate-400">
            <Clock3 size={11} />
            Warmup today {formatNumber(overview.warmup.sentToday)} / {formatNumber(overview.warmup.todayLimit)}
          </span>
        ) : null}
      </div>

      {loading && !overview ? (
        <div className="app-card flex items-center justify-center gap-2 px-5 py-16 text-[12px] text-slate-400">
          <Loader2 size={15} className="animate-spin" /> Loading Email Marketing...
        </div>
      ) : null}

      {overview && tab === "campaigns" ? (
        <EmailCampaigns
          campaigns={overview.campaigns}
          defaults={overview.settings}
          composerOpen={composerOpen}
          onCloseComposer={() => setComposerOpen(false)}
          onChanged={() => load(true)}
        />
      ) : null}
      {overview && tab === "deliverability" ? <EmailDeliverability /> : null}
      {overview && tab === "activity" ? (
        <section className="app-card overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={14} className="text-slate-400" />
              <h2 className="text-[13px] font-semibold text-slate-900">Recent email activity</h2>
            </div>
            <p className="mt-0.5 text-[10.5px] text-slate-400">
              Sends, retries, deliveries, bounces, complaints and unsubscribes.
            </p>
          </div>
          {overview.events.length === 0 ? (
            <p className="px-5 py-10 text-center text-[12px] text-slate-400">No email activity yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {overview.events.map((event) => (
                <li key={event.id} className="flex items-start gap-3 px-5 py-3">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-slate-600">
                        {event.type}
                      </span>
                      {event.email ? <span className="mono truncate text-[10.5px] text-slate-600">{event.email}</span> : null}
                      <span className="ml-auto text-[10px] text-slate-400">{relativeTime(event.created_at)}</span>
                    </div>
                    {event.detail ? <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">{event.detail}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
