import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  FileSpreadsheet,
  Inbox,
  LayoutTemplate,
  MessageCircle,
  Plus,
  Send,
  ShieldCheck,
  Users,
  Zap,
} from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { getDashboardData } from "@/lib/dashboard";
import { getPublicSettings } from "@/lib/settings";
import { formatCurrency, formatNumber, percent } from "@/lib/format";
import { PageHeader, ProgressBar, StatCard } from "@/components/ui";
import { StatusBadge } from "@/components/status";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const [user, data, settings] = await Promise.all([
    getCurrentUser(),
    getDashboardData(),
    getPublicSettings(),
  ]);
  if (!user) return null;

  const sent = data.totals.sent;
  const deliveryRate = percent(data.totals.delivered, sent);
  const readRate = percent(data.totals.read, sent);
  const maxWeekly = Math.max(1, ...data.weekly.map((day) => day.count));
  const live = Boolean(settings.meta.wabaId && settings.meta.hasToken);

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow={live ? "Live workspace" : "Test workspace"}
        title={"Good to see you, " + user.name.split(" ")[0] + "."}
        description="Here is what your WhatsApp channel is doing right now."
        actions={
          <>
            <Link href="/templates/new" className="btn btn-ghost">
              <LayoutTemplate size={15} /> New template
            </Link>
            <Link href="/campaigns/new" className="btn btn-primary">
              <Plus size={16} /> New campaign
            </Link>
          </>
        }
      />

      <section className="relative mb-5 overflow-hidden rounded-[22px] bg-[#141412] px-5 py-5 text-white shadow-[0_26px_60px_-38px_rgba(20,20,18,0.7)] sm:px-6 sm:py-6">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-[#d9ff57]/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 left-1/3 h-56 w-56 rounded-full bg-[#d9ff57]/[0.05] blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-[430px]">
            <p className="flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.18em] text-[#d9ff57]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#d9ff57]" /> Send pipeline
            </p>
            <h2 className="mt-2.5 text-[21px] font-semibold leading-[1.15] tracking-[-0.04em] sm:text-[24px]">
              One calm path from approved copy to delivered messages.
            </h2>
            <p className="mt-2 text-[11.5px] leading-relaxed text-slate-400">
              Each step is validated before the next one starts, so nothing reaches a customer by accident.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-3 lg:w-[510px]">
            {[
              { href: "/templates", number: "01", label: "Choose a template", note: "Approved and ready", icon: LayoutTemplate },
              { href: "/audience", number: "02", label: "Clean the audience", note: "Validated and opted in", icon: Users },
              { href: "/campaigns/new", number: "03", label: "Launch the send", note: "Track it live", icon: Send },
            ].map((step, index) => (
              <Link key={step.href} href={step.href} className="group flex flex-col rounded-xl border border-white/[0.08] bg-white/[0.045] p-3 transition hover:border-[#d9ff57]/30 hover:bg-white/[0.075]">
                <div className="flex items-center justify-between">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-white/[0.06] text-slate-300 transition group-hover:bg-[#d9ff57] group-hover:text-[#141412]">
                    <step.icon size={14} />
                  </span>
                  <span className="text-[8.5px] font-semibold tracking-[0.16em] text-slate-500 group-hover:text-[#d9ff57]">{step.number}</span>
                </div>
                <p className="mt-3 text-[11.5px] font-semibold text-slate-100">{step.label}</p>
                <p className="mt-0.5 text-[9.5px] text-slate-500">{step.note}</p>
                {index < 2 ? <ArrowRight size={11} className="mt-2 text-slate-600 transition group-hover:text-[#d9ff57]" /> : null}
              </Link>
            ))}
          </div>
        </div>
      </section>

      <div className="mb-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Messages sent"
          value={formatNumber(sent)}
          hint={<span><span className="font-semibold text-emerald-600">{formatNumber(data.totals.activeCampaigns)}</span> active campaigns</span>}
          icon={Send}
          tone="emerald"
          spark={data.weekly.map((day) => 8 + (day.count / maxWeekly) * 20)}
        />
        <StatCard
          label="Delivery rate"
          value={deliveryRate + "%"}
          hint={formatNumber(data.totals.delivered) + " delivered of " + formatNumber(sent)}
          icon={CheckCircle2}
          tone="blue"
          spark={[10, 14, 11, 18, 16, 22, 24]}
        />
        <StatCard
          label="Read rate"
          value={readRate + "%"}
          hint={formatNumber(data.totals.read) + " customers opened the message"}
          icon={BarChart3}
          tone="violet"
          spark={[8, 11, 9, 13, 17, 15, 20]}
        />
        <StatCard
          label="Estimated spend"
          value={formatCurrency(data.totals.spend)}
          hint="Based on Meta per-message rates"
          icon={CircleDollarSign}
          tone="amber"
          spark={[18, 14, 20, 13, 16, 11, 9]}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.55fr_1fr]">
        <section className="app-card overflow-hidden">
          <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-[14px] font-semibold text-slate-900">Message activity</h2>
              <p className="mt-0.5 text-[11.5px] text-slate-400">Successful deliveries and failures over the last 7 days</p>
            </div>
            <div className="flex items-center gap-1.5 rounded-full bg-[var(--brand-soft)] px-2.5 py-1 text-[10px] font-semibold text-[#596b13]">
              <span className="live-dot" /> This week
            </div>
          </div>
          <div className="px-5 pb-5 pt-6">
            <div className="flex h-[184px] items-end gap-2 sm:gap-4">
              {data.weekly.map((day, index) => {
                const height = day.count === 0 ? 4 : Math.max(10, (day.count / maxWeekly) * 150);
                const today = index === data.weekly.length - 1;
                return (
                  <div key={day.label + index} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                    <span className="text-[9.5px] font-medium tabular-nums text-slate-400">{day.count || ""}</span>
                    <div
                      title={day.count + " messages"}
                      className={
                        "w-full max-w-[38px] rounded-t-[7px] transition-all " +
                        (today
                          ? "bg-gradient-to-t from-[#b6e83b] to-[#d9ff57]"
                          : "bg-gradient-to-t from-slate-200 to-slate-100 hover:from-[#d9ff57]/70 hover:to-[#f4ffd6]")
                      }
                      style={{ height: height + "px" }}
                    />
                    <span className={"text-[10px] " + (today ? "font-semibold text-slate-700" : "text-slate-400")}>{day.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-3 divide-x divide-slate-100 border-t border-slate-100">
            <div className="px-5 py-3.5">
              <p className="text-[10px] uppercase tracking-wide text-slate-400">Contacts reached</p>
              <p className="mt-1 text-[15px] font-semibold text-slate-900">{formatNumber(data.totals.contacts)}</p>
            </div>
            <div className="px-5 py-3.5">
              <p className="text-[10px] uppercase tracking-wide text-slate-400">Failures</p>
              <p className="mt-1 text-[15px] font-semibold text-slate-900">{formatNumber(data.totals.failed)}</p>
            </div>
            <div className="px-5 py-3.5">
              <p className="text-[10px] uppercase tracking-wide text-slate-400">Opt-outs</p>
              <p className="mt-1 text-[15px] font-semibold text-slate-900">{formatNumber(data.totals.suppressions)}</p>
            </div>
          </div>
        </section>

        <section className="app-card flex flex-col overflow-hidden">
          <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-[14px] font-semibold text-slate-900">Template health</h2>
              <p className="mt-0.5 text-[11.5px] text-slate-400">Meta review status at a glance</p>
            </div>
            <Link href="/templates" className="text-[11px] font-semibold text-emerald-600 hover:text-emerald-700">
              View all
            </Link>
          </div>
          <div className="space-y-2.5 px-5 py-4">
            <div className="flex items-center justify-between rounded-xl bg-emerald-50/70 px-3.5 py-3">
              <div className="flex items-center gap-2 text-[12px] font-medium text-emerald-800">
                <CheckCircle2 size={14} /> Approved
              </div>
              <span className="text-[17px] font-semibold text-emerald-800">{data.templates.APPROVED || 0}</span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-amber-50/70 px-3.5 py-3">
              <div className="flex items-center gap-2 text-[12px] font-medium text-amber-800">
                <Clock3 size={14} /> In review
              </div>
              <span className="text-[17px] font-semibold text-amber-800">{data.templates.PENDING || 0}</span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-rose-50/70 px-3.5 py-3">
              <div className="flex items-center gap-2 text-[12px] font-medium text-rose-800">
                <MessageCircle size={14} /> Need attention
              </div>
              <span className="text-[17px] font-semibold text-rose-800">{data.templates.REJECTED || 0}</span>
            </div>
          </div>
          <div className="mt-auto border-t border-slate-100 px-5 py-3.5">
            <div className="flex items-start gap-2 text-[10.5px] leading-relaxed text-slate-400">
              <ShieldCheck size={13} className="mt-0.5 shrink-0 text-emerald-500" />
              Templates are reviewed by Meta. Most clear in minutes; utility templates are usually fastest.
            </div>
          </div>
        </section>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.55fr_1fr]">
        <section className="app-card overflow-hidden">
          <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-[14px] font-semibold text-slate-900">Recent campaigns</h2>
              <p className="mt-0.5 text-[11.5px] text-slate-400">Latest sends and their delivery progress</p>
            </div>
            <Link href="/campaigns" className="btn btn-ghost btn-sm">
              All campaigns <ArrowRight size={13} />
            </Link>
          </div>
          {data.campaigns.length === 0 ? (
            <div className="px-5 py-12 text-center text-[12px] text-slate-400">
              No campaigns yet. Create your first one from an approved template.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Status</th>
                    <th>Audience</th>
                    <th>Progress</th>
                    <th className="text-right">Open</th>
                  </tr>
                </thead>
                <tbody>
                  {data.campaigns.map((campaign) => {
                    const progress = percent(
                      campaign.sent_count + campaign.failed_count,
                      campaign.total_count
                    );
                    return (
                      <tr key={campaign.id}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500">
                              <Send size={13} />
                            </div>
                            <div className="min-w-0">
                              <p className="max-w-[190px] truncate text-[12.5px] font-medium text-slate-800">{campaign.name}</p>
                              <p className="mt-0.5 text-[10px] text-slate-400">{campaign.template_name}</p>
                            </div>
                          </div>
                        </td>
                        <td><StatusBadge status={campaign.status} /></td>
                        <td className="text-[11.5px] tabular-nums text-slate-500">{formatNumber(campaign.total_count)}</td>
                        <td>
                          <div className="w-[86px]">
                            <ProgressBar value={progress} tone={campaign.status === "FAILED" ? "rose" : "emerald"} />
                            <p className="mt-1 text-[9.5px] tabular-nums text-slate-400">{progress}%</p>
                          </div>
                        </td>
                        <td className="text-right">
                          <Link href={"/campaigns/" + campaign.id} className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                            <ArrowUpRight size={14} />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="space-y-4">
          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="text-[14px] font-semibold text-slate-900">Quick actions</h2>
              <p className="mt-0.5 text-[11.5px] text-slate-400">The fastest path to your next send</p>
            </div>
            <div className="divide-y divide-slate-100">
              {[
                { href: "/inbox", icon: Inbox, title: "Open the inbox", note: "Reply, take over, or send a template" },
                { href: "/campaigns/new", icon: Zap, title: "Launch a campaign", note: "Pick a template, upload numbers, send" },
                { href: "/templates/new", icon: LayoutTemplate, title: "Create a template", note: "Build once, reuse for every campaign" },
                { href: "/audience", icon: Users, title: "Review opt-outs", note: "Keep your audience clean and compliant" },
              ].map((item) => (
                <Link key={item.href} href={item.href} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-slate-50/70">
                  <div className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-slate-500">
                    <item.icon size={14} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-medium text-slate-800">{item.title}</p>
                    <p className="mt-0.5 truncate text-[10.5px] text-slate-400">{item.note}</p>
                  </div>
                  <ArrowRight size={13} className="text-slate-300" />
                </Link>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-[#d9ff57]/60 bg-gradient-to-br from-[var(--brand-soft)] to-white p-5">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#596b13]">
              <FileSpreadsheet size={13} /> Import tip
            </div>
            <p className="mt-2 text-[12.5px] font-medium text-slate-800">One column per variable. One row per person.</p>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-500">
              ap_flow maps your sheet automatically, normalises numbers and removes duplicates before anything is sent.
            </p>
            <Link href="/api/sample-excel" className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-[#596b13] hover:text-[#3f4b0d]">
              Download sample Excel <ArrowUpRight size={12} />
            </Link>
          </section>

          {!live ? (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200/80 bg-amber-50/80 px-4 py-3.5">
              <ShieldCheck size={15} className="mt-0.5 shrink-0 text-amber-600" />
              <p className="text-[11px] leading-relaxed text-amber-800">
                <span className="font-semibold">Meta is not connected yet.</span> Templates, campaigns and the inbox
                stay read-only until you add your WhatsApp Cloud API credentials.
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
