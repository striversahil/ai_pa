import Link from "next/link";
import {
  ArrowUpRight,
  Inbox,
  Mail,
  Megaphone,
  MessageCircle,
  Plus,
  Send,
  Webhook,
} from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { getMarketingOverview } from "@/lib/marketing-overview";
import { getPublicSettings } from "@/lib/settings";
import { formatNumber, percent, relativeTime } from "@/lib/format";
import { PageHeader, cn } from "@/components/ui";
import { StatusBadge } from "@/components/status";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const [user, overview, settings] = await Promise.all([
    getCurrentUser(),
    getMarketingOverview(),
    getPublicSettings(),
  ]);
  if (!user) return null;

  const whatsappConnected = Boolean(settings.meta.wabaId && settings.meta.hasToken);
  const emailConfigured = Boolean(settings.email.fromEmail && settings.email.domain);
  const adsConfigured = Boolean(settings.metaAds.adAccountId && settings.metaAds.hasToken);
  const deliveryRate = percent(overview.whatsapp.delivered, overview.whatsapp.sent);
  const maxWeekly = Math.max(1, ...overview.whatsapp.weekly.map((day) => day.count));
  const maxSource = Math.max(1, ...overview.leads.topSources.map((source) => source.count));

  const channels = [
    {
      href: "/campaigns",
      label: "WhatsApp",
      icon: MessageCircle,
      tone: "bg-emerald-50 text-emerald-600",
      status: whatsappConnected ? "Connected" : "Not connected",
      ready: whatsappConnected,
      headline: formatNumber(overview.whatsapp.sent),
      headlineLabel: "messages sent",
      details: [
        deliveryRate + "% delivered",
        overview.whatsapp.activeCampaigns + " active campaigns",
        overview.whatsapp.templates.approved + " approved templates",
      ],
      action: "Open WhatsApp campaigns",
    },
    {
      href: "/email",
      label: "Email",
      icon: Mail,
      tone: "bg-sky-50 text-sky-600",
      status: emailConfigured ? "Configured" : "Set up sender",
      ready: emailConfigured,
      headline: formatNumber(overview.email.sent),
      headlineLabel: "emails sent",
      details: [
        formatNumber(overview.email.audienceEligible) + " eligible contacts",
        overview.email.campaigns + " campaigns",
        formatNumber(overview.email.warmup.remainingToday) + " left in today's warmup",
      ],
      action: "Open Email Marketing",
    },
    {
      href: "/ads",
      label: "Meta Ads",
      icon: Megaphone,
      tone: "bg-violet-50 text-violet-600",
      status: adsConfigured ? "Connected" : "Not connected",
      ready: adsConfigured,
      headline: formatNumber(overview.ads.responses),
      headlineLabel: "ad responses",
      details: [
        formatNumber(overview.ads.leadAds) + " lead forms",
        formatNumber(overview.ads.ctwa) + " CTWA chats",
        formatNumber(overview.ads.landingForms) + " landing leads",
      ],
      action: "Open Meta Ads",
    },
    {
      href: "/lead-sources",
      label: "Lead capture",
      icon: Webhook,
      tone: "bg-amber-50 text-amber-600",
      status: overview.leads.topSources.length + " sources with leads",
      ready: overview.leads.total > 0,
      headline: formatNumber(overview.leads.total),
      headlineLabel: "leads captured",
      details: [
        "+" + formatNumber(overview.leads.newThisWeek) + " this week",
        overview.leads.byChannel.length + " channels",
        "Website forms, marketplaces, ads",
      ],
      action: "Open Lead Sources",
    },
  ];

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Workspace"
        title={"Good to see you, " + user.name.split(" ")[0] + "."}
        description="What every channel captured and sent. Each channel has its own workspace; connections live in Integrations."
        actions={
          <>
            <Link href="/lead-sources?new=1" className="btn btn-ghost">
              <Webhook size={15} /> New lead source
            </Link>
            <Link href="/campaigns/new" className="btn btn-primary">
              <Plus size={16} /> New WhatsApp campaign
            </Link>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {channels.map((channel) => (
          <Link key={channel.href} href={channel.href} className="app-card group flex flex-col px-4 py-4 transition hover:-translate-y-0.5">
            <div className="flex items-start justify-between gap-2">
              <span className={cn("grid h-9 w-9 place-items-center rounded-xl", channel.tone)}>
                <channel.icon size={16} />
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-semibold ring-1 ring-inset",
                  channel.ready
                    ? "bg-emerald-50 text-emerald-700 ring-emerald-200/70"
                    : "bg-slate-100 text-slate-500 ring-slate-200"
                )}
              >
                <span className={cn("h-1.5 w-1.5 rounded-full", channel.ready ? "bg-current" : "bg-slate-400")} />
                {channel.status}
              </span>
            </div>
            <div className="mt-3 flex items-end justify-between gap-2">
              <div>
                <p className="text-[20px] font-semibold tabular-nums tracking-[-0.04em] text-[var(--ink)]">
                  {channel.headline}
                </p>
                <p className="text-[10px] text-slate-400">{channel.headlineLabel}</p>
              </div>
              <ArrowUpRight size={14} className="mb-1 text-slate-300 transition group-hover:text-slate-500" />
            </div>
            <ul className="mt-3 space-y-1 text-[10px] text-slate-500">
              {channel.details.map((detail) => (
                <li key={detail} className="flex items-center gap-1.5">
                  <span className="h-1 w-1 rounded-full bg-slate-300" /> {detail}
                </li>
              ))}
            </ul>
            <p className="mt-3 border-t border-slate-100 pt-2 text-[10px] font-semibold text-emerald-700">
              {channel.action}
            </p>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.5fr_1fr]">
        <section className="app-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-[14px] font-semibold text-slate-900">Latest leads</h2>
              <p className="mt-0.5 text-[11.5px] text-slate-400">Every channel, newest first</p>
            </div>
            <Link href="/inbox" className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800">
              <Inbox size={12} /> Open inbox
            </Link>
          </div>
          {overview.leads.recent.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-[12px] text-slate-500">No leads captured yet.</p>
              <Link href="/lead-sources?new=1" className="btn btn-primary mt-3">
                <Webhook size={14} /> Add a lead source
              </Link>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Source</th>
                    <th>Channel</th>
                    <th>Stage</th>
                    <th>Captured</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.leads.recent.map((lead) => (
                    <tr key={lead.id}>
                      <td>
                        <Link href={lead.conversation_id ? "/inbox?c=" + lead.conversation_id : "/inbox"} className="block max-w-[220px] truncate text-[12px] font-semibold text-slate-800 hover:text-emerald-700">
                          {lead.contact_name || lead.title || "Untitled lead"}
                        </Link>
                        {lead.contact_name && lead.title ? (
                          <p className="mt-0.5 max-w-[220px] truncate text-[10px] text-slate-400">{lead.title}</p>
                        ) : null}
                      </td>
                      <td className="text-[10.5px] text-slate-500">{lead.source_name || "—"}</td>
                      <td>
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-500">
                          {lead.channel}
                        </span>
                      </td>
                      <td><StatusBadge status={lead.status} dot={false} /></td>
                      <td className="text-[10px] text-slate-400">{relativeTime(lead.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="space-y-4">
          <section className="app-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-[13px] font-semibold text-slate-900">Lead capture by source</h2>
                <p className="mt-0.5 text-[10.5px] text-slate-400">Where this week&apos;s conversations start</p>
              </div>
              <Link href="/lead-sources" className="text-[10px] font-semibold text-emerald-700 hover:text-emerald-800">
                Manage
              </Link>
            </div>
            {overview.leads.topSources.length === 0 ? (
              <p className="px-5 py-8 text-center text-[11.5px] text-slate-400">No source activity yet.</p>
            ) : (
              <ul className="space-y-3 px-5 py-4">
                {overview.leads.topSources.map((source) => (
                  <li key={source.id}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="truncate text-[11px] font-medium text-slate-700">{source.name}</span>
                      <span className="shrink-0 text-[10px] tabular-nums text-slate-400">
                        {formatNumber(source.count)} · {source.channel}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: Math.max(3, (source.count / maxSource) * 100) + "%" }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="app-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-[13px] font-semibold text-slate-900">WhatsApp activity</h2>
                <p className="mt-0.5 text-[10.5px] text-slate-400">Messages over the last 7 days</p>
              </div>
              <Link href="/campaigns" className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 hover:text-emerald-800">
                <Send size={11} /> Campaigns
              </Link>
            </div>
            <div className="px-5 pb-4 pt-5">
              <div className="flex h-[112px] items-end gap-2">
                {overview.whatsapp.weekly.map((day, index) => {
                  const height = day.count === 0 ? 4 : Math.max(10, (day.count / maxWeekly) * 92);
                  const today = index === overview.whatsapp.weekly.length - 1;
                  return (
                    <div key={day.label + index} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                      <span className="text-[8.5px] tabular-nums text-slate-400">{day.count || ""}</span>
                      <div
                        title={day.count + " messages"}
                        className={cn(
                          "w-full max-w-[28px] rounded-t-[5px]",
                          today ? "bg-gradient-to-t from-[#b6e83b] to-[#d9ff57]" : "bg-gradient-to-t from-slate-200 to-slate-100"
                        )}
                        style={{ height: height + "px" }}
                      />
                      <span className={cn("text-[9px]", today ? "font-semibold text-slate-700" : "text-slate-400")}>
                        {day.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}