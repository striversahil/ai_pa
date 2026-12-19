"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Download,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  StopCircle,
  Users,
} from "lucide-react";
import type { CampaignRecord, CampaignRecipient, TemplateRecord } from "@/lib/types";
import { formatCurrency, formatDate, formatNumber, percent, relativeTime } from "@/lib/format";
import { PageHeader, ProgressBar, cn } from "./ui";
import { StatusBadge } from "./status";
import { TemplatePreview } from "./template-preview";
import { ScheduleDialog } from "./scheduler/schedule-dialog";

type CampaignDetail = CampaignRecord & { template_name: string; category: string };

const FILTERS = ["ALL", "PENDING", "SENT", "DELIVERED", "READ", "FAILED", "SKIPPED"];

function mask(phone: string): string {
  if (!phone || phone.length < 7) return phone;
  return phone.slice(0, 4) + " •••• " + phone.slice(-4);
}

export function CampaignLive({
  initialCampaign,
  initialStats,
  initialRecipients,
  initialTotal,
  template,
}: {
  initialCampaign: CampaignDetail;
  initialStats: Record<string, number>;
  initialRecipients: CampaignRecipient[];
  initialTotal: number;
  template: TemplateRecord;
}) {
  const [campaign, setCampaign] = useState<CampaignDetail>(initialCampaign);
  const [stats, setStats] = useState(initialStats);
  const [recipients, setRecipients] = useState(initialRecipients);
  const [total, setTotal] = useState(initialTotal);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("ALL");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleNotice, setScheduleNotice] = useState("");
  const [scheduleAction, setScheduleAction] = useState<"start" | "pause" | "resume" | "cancel">(
    campaign.status === "RUNNING" || campaign.status === "QUEUED"
      ? "pause"
      : campaign.status === "PAUSED"
        ? "resume"
        : "start"
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        setRefreshing(true);
        const response = await fetch("/api/campaigns/" + campaign.id + "?page=" + page + "&status=" + filter);
        if (!response.ok) return;
        const data = (await response.json()) as {
          campaign: CampaignDetail;
          stats: Record<string, number>;
          recipients: CampaignRecipient[];
          total: number;
        };
        if (cancelled) return;
        setCampaign(data.campaign);
        setStats(data.stats);
        setRecipients(data.recipients);
        setTotal(data.total);
      } catch {
        // Keep the last known state; the next poll will retry.
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    }
    load();
    if (["RUNNING", "QUEUED"].includes(campaign.status)) {
      const timer = setInterval(load, 3000);
      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }
    return () => {
      cancelled = true;
    };
  }, [campaign.id, campaign.status, page, filter, tick]);

  async function act(action: "start" | "pause" | "resume" | "cancel") {
    if (action === "cancel" && !window.confirm("Cancel this campaign? Pending recipients will be skipped.")) return;
    setBusy(action);
    setError("");
    try {
      const response = await fetch("/api/campaigns/" + campaign.id + "/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await response.json()) as { campaign?: CampaignDetail; error?: string };
      if (!response.ok || !data.campaign) setError(data.error || "Could not update the campaign.");
      else {
        setCampaign(data.campaign);
        setTick((value) => value + 1);
      }
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  const processed = campaign.sent_count + campaign.failed_count + campaign.skipped_count;
  const progress = percent(processed, campaign.total_count);
  const sent = campaign.sent_count;
  const deliveredOnly = Math.max(0, campaign.delivered_count - campaign.read_count);
  const sentOnly = Math.max(0, sent - campaign.delivered_count);
  const pending = Math.max(0, campaign.total_count - processed);
  const segments = [
    { label: "Read", value: campaign.read_count, color: "bg-violet-500" },
    { label: "Delivered", value: deliveredOnly, color: "bg-emerald-500" },
    { label: "Sent", value: sentOnly, color: "bg-sky-400" },
    { label: "Failed", value: campaign.failed_count, color: "bg-rose-400" },
    { label: "Pending", value: pending, color: "bg-slate-200" },
  ];
  const isLive = ["RUNNING", "QUEUED"].includes(campaign.status);

  return (
    <div className="fade-up">
      <Link href="/campaigns" className="mb-5 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft size={13} /> Campaigns
      </Link>

      <PageHeader
        eyebrow="Campaign detail"
        title={campaign.name}
        description={template.name + " · created " + relativeTime(campaign.created_at) + (campaign.total_count ? " · " + formatNumber(campaign.total_count) + " recipients" : "")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {campaign.total_count > 0 ? (
              <a href={"/api/campaigns/" + campaign.id + "/export"} className="btn btn-ghost"><Download size={14} /> Export report</a>
            ) : null}
            {["DRAFT", "RUNNING", "QUEUED", "PAUSED"].includes(campaign.status) ? (
              <>
                <select
                  className="select h-10 w-[104px] text-[11px]"
                  value={scheduleAction}
                  onChange={(event) => setScheduleAction(event.target.value as "start" | "pause" | "resume" | "cancel")}
                  aria-label="Scheduled campaign action"
                >
                  <option value="start">Start</option>
                  <option value="pause">Pause</option>
                  <option value="resume">Resume</option>
                  <option value="cancel">Cancel</option>
                </select>
                <button type="button" onClick={() => setScheduleOpen(true)} className="btn btn-ghost">
                  <CalendarClock size={14} /> Schedule
                </button>
              </>
            ) : null}
            {campaign.status === "DRAFT" ? (
              <button type="button" onClick={() => act("start")} disabled={Boolean(busy)} className="btn btn-primary">
                {busy === "start" ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} Start campaign
              </button>
            ) : null}
            {["RUNNING", "QUEUED"].includes(campaign.status) ? (
              <button type="button" onClick={() => act("pause")} disabled={Boolean(busy)} className="btn btn-ghost">
                {busy === "pause" ? <Loader2 size={14} className="animate-spin" /> : <Pause size={14} />} Pause
              </button>
            ) : null}
            {campaign.status === "PAUSED" ? (
              <button type="button" onClick={() => act("resume")} disabled={Boolean(busy)} className="btn btn-primary">
                {busy === "resume" ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Resume
              </button>
            ) : null}
            {["DRAFT", "RUNNING", "QUEUED", "PAUSED"].includes(campaign.status) ? (
              <button type="button" onClick={() => act("cancel")} disabled={Boolean(busy)} className="btn btn-danger">
                {busy === "cancel" ? <Loader2 size={14} className="animate-spin" /> : <StopCircle size={14} />} Cancel
              </button>
            ) : null}
            {["COMPLETED", "FAILED", "CANCELLED"].includes(campaign.status) ? (
              <Link href="/campaigns/new" className="btn btn-primary"><Send size={14} /> New campaign</Link>
            ) : null}
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <StatusBadge status={campaign.status} />
        <span className="rounded-md bg-white px-2 py-1 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">{campaign.template_name}</span>
        <span className="rounded-md bg-white px-2 py-1 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">{formatNumber(campaign.rate)} msg/sec</span>
        {isLive ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">
            <span className="live-dot" /> Live · updates every 3s
          </span>
        ) : null}
        {refreshing && !isLive ? <Loader2 size={12} className="animate-spin text-slate-400" /> : null}
      </div>

      {campaign.error ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11.5px] text-rose-700">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">The worker stopped this campaign</p>
            <p className="mt-0.5 leading-relaxed opacity-90">{campaign.error}</p>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11.5px] text-rose-700">{error}</div>
      ) : null}
      {scheduleNotice ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11.5px] text-emerald-800">
          <span className="flex-1">{scheduleNotice}</span>
          <button type="button" onClick={() => setScheduleNotice("")} aria-label="Dismiss notice">×</button>
        </div>
      ) : null}
      {scheduleOpen ? (
        <ScheduleDialog
          open={scheduleOpen}
          onClose={() => setScheduleOpen(false)}
          title="Schedule campaign action"
          kind="whatsapp.campaign.action"
          targetId={campaign.id}
          payload={{ action: scheduleAction }}
          defaultName={scheduleAction + " · " + campaign.name}
          allowRecurrence={false}
          onCreated={() => setScheduleNotice("Campaign action scheduled. Manage it in Schedules.")}
        />
      ) : null}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {[
          { label: "Audience", value: campaign.total_count, icon: Users, tone: "bg-slate-100 text-slate-500" },
          { label: "Sent", value: campaign.sent_count, icon: Send, tone: "bg-sky-50 text-sky-600" },
          { label: "Delivered", value: campaign.delivered_count, icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-600" },
          { label: "Read", value: campaign.read_count, icon: CheckCircle2, tone: "bg-violet-50 text-violet-600" },
          { label: "Failed", value: campaign.failed_count, icon: AlertTriangle, tone: "bg-rose-50 text-rose-600" },
        ].map((item) => (
          <div key={item.label} className="app-card px-4 py-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.07em] text-slate-400">{item.label}</p>
              <div className={cn("grid h-6 w-6 place-items-center rounded-md", item.tone)}><item.icon size={12} /></div>
            </div>
            <p className="mt-1.5 text-[22px] font-semibold tabular-nums tracking-[-0.03em] text-slate-900">{formatNumber(item.value)}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <section className="app-card p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">Delivery progress</p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[32px] font-semibold tracking-[-0.04em] text-slate-900">{progress}%</span>
                  <span className="text-[11px] text-slate-400">{formatNumber(processed)} of {formatNumber(campaign.total_count)} processed</span>
                </div>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-violet-500" /> Read {formatNumber(campaign.read_count)}</span>
                <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> Failed {formatNumber(campaign.failed_count)}</span>
              </div>
            </div>
            <div className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              {segments.map((segment) => (
                <div
                  key={segment.label}
                  title={segment.label + ": " + formatNumber(segment.value)}
                  className={cn("h-full transition-all duration-500", segment.color)}
                  style={{ width: percent(segment.value, campaign.total_count) + "%" }}
                />
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                { label: "Delivery rate", value: percent(campaign.delivered_count, sent) + "%" },
                { label: "Read rate", value: percent(campaign.read_count, sent) + "%" },
                { label: "Failure rate", value: percent(campaign.failed_count, campaign.total_count) + "%" },
                { label: "Est. spend", value: formatCurrency(campaign.estimated_cost) },
              ].map((item) => (
                <div key={item.label} className="rounded-lg bg-slate-50 px-2.5 py-2">
                  <p className="text-[9px] uppercase tracking-wide text-slate-400">{item.label}</p>
                  <p className="mt-0.5 text-[12.5px] font-semibold text-slate-700">{item.value}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="app-card overflow-hidden">
            <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-[13px] font-semibold text-slate-900">Recipients</h2>
                <p className="mt-0.5 text-[10.5px] text-slate-400">{formatNumber(total)} in this view · newest statuses from webhooks</p>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {FILTERS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => { setFilter(item); setPage(1); }}
                    className={cn(
                      "shrink-0 rounded-md px-2 py-1 text-[9.5px] font-semibold transition",
                      filter === item ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                    )}
                  >
                    {item === "ALL" ? "All" : item.charAt(0) + item.slice(1).toLowerCase()}
                    {item !== "ALL" ? <span className="ml-1 opacity-60">{stats[item] || 0}</span> : null}
                  </button>
                ))}
              </div>
            </div>
            {recipients.length === 0 ? (
              <div className="px-5 py-12 text-center text-[11.5px] text-slate-400">No recipients with this status.</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Row</th><th>Recipient</th><th>Status</th><th>Detail</th><th>Updated</th></tr></thead>
                  <tbody>
                    {recipients.map((recipient) => (
                      <tr key={recipient.id}>
                        <td className="text-[10px] text-slate-400">{recipient.row_number}</td>
                        <td>
                          <p className="mono text-[10.5px] text-slate-700">{mask(recipient.phone)}</p>
                          <p className="mt-0.5 max-w-[180px] truncate text-[9.5px] text-slate-400">
                            {Object.values(recipient.params || {}).slice(0, 2).join(" · ") || "No variables"}
                          </p>
                        </td>
                        <td><StatusBadge status={recipient.status} dot={false} /></td>
                        <td className="max-w-[210px]">
                          {recipient.error_message ? (
                            <span className="text-[10px] text-rose-600">{recipient.error_code ? recipient.error_code + " · " : ""}{recipient.error_message}</span>
                          ) : recipient.wamid ? (
                            <span className="mono text-[9px] text-slate-400">{recipient.wamid.slice(0, 20)}…</span>
                          ) : (
                            <span className="text-[10px] text-slate-300">Waiting</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap text-[9.5px] text-slate-400">{relativeTime(recipient.updated_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3">
              <p className="text-[10px] text-slate-400">Page {page} · {Math.max(1, Math.ceil(total / 25))}</p>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1} className="btn btn-ghost btn-sm">Previous</button>
                <button type="button" onClick={() => setPage((value) => value + 1)} disabled={page * 25 >= total} className="btn btn-ghost btn-sm">Next</button>
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          <div className="app-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div>
                <p className="text-[11.5px] font-semibold text-slate-800">Template sent</p>
                <p className="mt-0.5 text-[10px] text-slate-400">{template.name}</p>
              </div>
              <Link href={"/templates/" + template.id} className="text-[10px] font-semibold text-emerald-700 hover:text-emerald-800">Open</Link>
            </div>
            <div className="flex justify-center bg-[#e9edf2] px-3 py-5">
              <TemplatePreview template={template} />
            </div>
          </div>

          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5"><h2 className="text-[11.5px] font-semibold text-slate-900">Campaign details</h2></div>
            <dl className="divide-y divide-slate-100 text-[10.5px]">
              {[
                ["Status", campaign.status],
                ["Rate", campaign.rate + " msg/sec"],
                ["Estimated cost", formatCurrency(campaign.estimated_cost)],
                ["Created", formatDate(campaign.created_at)],
                ["Started", campaign.started_at ? formatDate(campaign.started_at) : "—"],
                ["Completed", campaign.completed_at ? formatDate(campaign.completed_at) : "—"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <dt className="text-slate-400">{label}</dt>
                  <dd className="text-right font-medium text-slate-700">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5"><h2 className="text-[11.5px] font-semibold text-slate-900">Delivery funnel</h2></div>
            <div className="space-y-3 px-4 py-4">
              {[
                { label: "Accepted by Meta", value: sent, color: "bg-sky-400" },
                { label: "Delivered to device", value: campaign.delivered_count, color: "bg-emerald-500" },
                { label: "Opened by recipient", value: campaign.read_count, color: "bg-violet-500" },
              ].map((item) => (
                <div key={item.label}>
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-slate-500">{item.label}</span>
                    <span className="font-semibold tabular-nums text-slate-700">{formatNumber(item.value)}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={cn("h-full rounded-full", item.color)} style={{ width: percent(item.value, Math.max(1, campaign.total_count)) + "%" }} />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {campaign.failed_count > 0 ? (
            <section className="rounded-xl border border-rose-200/80 bg-rose-50/70 px-4 py-3.5">
              <div className="flex items-start gap-2">
                <AlertTriangle size={14} className="mt-0.5 shrink-0 text-rose-600" />
                <div>
                  <p className="text-[11px] font-semibold text-rose-900">{formatNumber(campaign.failed_count)} message{campaign.failed_count === 1 ? "" : "s"} failed</p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-rose-700">
                    Common causes are numbers not on WhatsApp or marketing frequency limits. Export the report for row-level detail.
                  </p>
                  <a href={"/api/campaigns/" + campaign.id + "/export"} className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-rose-800 underline-offset-2 hover:underline">
                    <Download size={10} /> Download failure report
                  </a>
                </div>
              </div>
            </section>
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-4 py-3.5">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-600" />
              <p className="text-[10px] leading-relaxed text-emerald-800">
                No failures reported yet. Statuses update automatically from WhatsApp delivery webhooks.
              </p>
            </div>
          )}

          {campaign.status === "DRAFT" ? (
            <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3.5">
              <Clock3 size={14} className="mt-0.5 shrink-0 text-slate-400" />
              <p className="text-[10px] leading-relaxed text-slate-500">
                This campaign is a draft. Start it when you are ready; you can pause at any time.
              </p>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
