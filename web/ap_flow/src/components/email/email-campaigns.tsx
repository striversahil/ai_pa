"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Loader2,
  Pause,
  Play,
  Send,
  Square,
  Trash2,
} from "lucide-react";
import type {
  EmailCampaignRecord,
  EmailLintWarning,
  EmailRecipientRecord,
  PublicEmailSettings,
} from "@/lib/email-types";
import { formatDate, formatNumber, percent, relativeTime } from "@/lib/format";
import { StatusBadge } from "../status";
import { cn } from "../ui";
import { EmailComposer } from "./email-composer";
import { ScheduleDialog } from "../scheduler/schedule-dialog";

export function EmailCampaigns({
  campaigns,
  defaults,
  composerOpen,
  onCloseComposer,
  onChanged,
}: {
  campaigns: EmailCampaignRecord[];
  defaults: PublicEmailSettings;
  composerOpen: boolean;
  onCloseComposer: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ campaign: EmailCampaignRecord; recipients: EmailRecipientRecord[] } | null>(
    null
  );
  const [detailLoading, setDetailLoading] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [scheduleTarget, setScheduleTarget] = useState<{
    id: string;
    name: string;
    action: "start" | "pause" | "resume" | "cancel";
    status: string;
  } | null>(null);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setError("");
    try {
      const response = await fetch("/api/email/campaigns/" + id, { cache: "no-store" });
      const data = (await response.json()) as {
        campaign?: EmailCampaignRecord;
        recipients?: EmailRecipientRecord[];
        error?: string;
      };
      if (!response.ok || !data.campaign || !data.recipients) {
        setError(data.error || "Could not load the email campaign.");
        return;
      }
      setDetail({ campaign: data.campaign, recipients: data.recipients });
    } catch {
      setError("Could not reach the server.");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (expandedId) void loadDetail(expandedId);
    else setDetail(null);
  }, [expandedId, loadDetail]);

  async function act(id: string, action: "start" | "pause" | "resume" | "cancel" | "delete") {
    setBusyId(id);
    setError("");
    try {
      const response =
        action === "delete"
          ? await fetch("/api/email/campaigns/" + id, { method: "DELETE" })
          : await fetch("/api/email/campaigns/" + id + "/action", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action }),
            });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "Could not update the email campaign.");
        return;
      }
      if (action === "delete" && expandedId === id) setExpandedId(null);
      await onChanged();
      if (expandedId === id && action !== "delete") await loadDetail(id);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusyId("");
    }
  }

  async function afterCreated(campaign: EmailCampaignRecord) {
    onCloseComposer();
    setExpandedId(campaign.id);
    await onChanged();
  }

  return (
    <div className="space-y-4">
      {composerOpen ? (
        <EmailComposer defaults={defaults} onClose={onCloseComposer} onCreated={afterCreated} />
      ) : null}

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11.5px] text-rose-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      ) : null}
      {notice ? (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11.5px] text-emerald-800">
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice">×</button>
        </div>
      ) : null}

      {campaigns.length === 0 && !composerOpen ? (
        <div className="app-card px-6 py-14 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[var(--brand-soft)] text-[#596b13]">
            <Send size={21} />
          </div>
          <h3 className="mt-4 text-[15px] font-semibold text-slate-900">No email campaigns yet</h3>
          <p className="mx-auto mt-1.5 max-w-sm text-[12px] leading-relaxed text-slate-500">
            Draft a campaign, add email contacts, and start sending once your sending domain is configured in
            Settings.
          </p>
        </div>
      ) : null}

      {campaigns.map((campaign) => {
        const expanded = expandedId === campaign.id;
        const busy = busyId === campaign.id;
        const sent = campaign.sent_count || 0;
        const total = campaign.total_count || 0;
        const eligibleTotal = Math.max(0, total - campaign.skipped_count);
        const linter = (campaign.linter || []) as EmailLintWarning[];
        return (
          <section key={campaign.id} className="app-card overflow-hidden">
            <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate text-[13px] font-semibold text-slate-900">{campaign.name}</h3>
                  <StatusBadge status={campaign.status} />
                  {linter.length > 0 ? (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9.5px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200/70">
                      {linter.length} advisory {linter.length === 1 ? "note" : "notes"}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 truncate text-[11px] text-slate-500">{campaign.subject}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-slate-400">
                  <span>{formatNumber(total)} recipients</span>
                  <span>Sent {formatNumber(sent)}</span>
                  <span>Delivered {formatNumber(campaign.delivered_count)}</span>
                  <span>Bounced {formatNumber(campaign.bounced_count)}</span>
                  <span>Complaints {formatNumber(campaign.complained_count)}</span>
                  <span>Unsubs {formatNumber(campaign.unsubscribed_count)}</span>
                  <span>Created {relativeTime(campaign.created_at)}</span>
                </div>
                {eligibleTotal > 0 && ["RUNNING", "QUEUED", "PAUSED"].includes(campaign.status) ? (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 w-44 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: percent(sent + campaign.failed_count, eligibleTotal) + "%" }}
                      />
                    </div>
                    <span className="text-[10px] tabular-nums text-slate-400">
                      {percent(sent + campaign.failed_count, eligibleTotal)}%
                    </span>
                  </div>
                ) : null}
                {campaign.error ? (
                  <p className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-[10.5px] text-rose-700">
                    {campaign.error}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {campaign.status === "DRAFT" ? (
                  <button
                    type="button"
                    onClick={() => void act(campaign.id, "start")}
                    disabled={busy}
                    className="btn btn-primary btn-sm"
                  >
                    {busy ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />} Start
                  </button>
                ) : null}
                {["QUEUED", "RUNNING"].includes(campaign.status) ? (
                  <button
                    type="button"
                    onClick={() => void act(campaign.id, "pause")}
                    disabled={busy}
                    className="btn btn-ghost btn-sm"
                  >
                    {busy ? <Loader2 size={12} className="animate-spin" /> : <Pause size={12} />} Pause
                  </button>
                ) : null}
                {campaign.status === "PAUSED" ? (
                  <button
                    type="button"
                    onClick={() => void act(campaign.id, "resume")}
                    disabled={busy}
                    className="btn btn-primary btn-sm"
                  >
                    {busy ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />} Resume
                  </button>
                ) : null}
                {["DRAFT", "QUEUED", "RUNNING", "PAUSED"].includes(campaign.status) ? (
                  <button
                    type="button"
                    onClick={() => void act(campaign.id, "cancel")}
                    disabled={busy}
                    className="btn btn-ghost btn-sm text-rose-600"
                  >
                    <Square size={11} /> Cancel
                  </button>
                ) : null}
                {campaign.status === "DRAFT" ? (
                  <button
                    type="button"
                    onClick={() => void act(campaign.id, "delete")}
                    disabled={busy}
                    className="btn btn-ghost btn-sm text-rose-600"
                    title="Delete draft"
                  >
                    <Trash2 size={12} />
                  </button>
                ) : null}
                {["DRAFT", "QUEUED", "RUNNING", "PAUSED"].includes(campaign.status) ? (
                  <button
                    type="button"
                    onClick={() =>
                      setScheduleTarget({
                        id: campaign.id,
                        name: campaign.name,
                        action:
                          campaign.status === "DRAFT"
                            ? "start"
                            : ["QUEUED", "RUNNING"].includes(campaign.status)
                              ? "pause"
                              : "resume",
                        status: campaign.status,
                      })
                    }
                    className="btn btn-ghost btn-sm"
                    title="Schedule an email campaign action"
                  >
                    <CalendarClock size={12} /> Schedule
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : campaign.id)}
                  className="btn btn-ghost btn-sm"
                >
                  {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  {expanded ? "Hide" : "Details"}
                </button>
              </div>
            </div>

            {expanded ? (
              <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-4">
                {linter.length > 0 ? (
                  <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-3">
                    <div className="flex items-center gap-2">
                      <AlertTriangle size={13} className="text-amber-600" />
                      <p className="text-[11px] font-semibold text-amber-900">
                        Content linter notes — advisory only, sending is never blocked
                      </p>
                    </div>
                    <ul className="mt-2 space-y-1">
                      {linter.map((warning) => (
                        <li key={warning.code} className="flex items-start gap-2 text-[10.5px] leading-relaxed text-amber-900/90">
                          <span
                            className={cn(
                              "mt-0.5 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase",
                              warning.level === "warning" ? "bg-amber-200/80 text-amber-900" : "bg-sky-100 text-sky-700"
                            )}
                          >
                            {warning.level}
                          </span>
                          {warning.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {detailLoading && !detail ? (
                  <div className="flex items-center gap-2 text-[11.5px] text-slate-400">
                    <Loader2 size={13} className="animate-spin" /> Loading recipients...
                  </div>
                ) : null}

                {detail && detail.campaign.id === campaign.id ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                      {[
                        ["Total", detail.campaign.total_count],
                        ["Sent", detail.campaign.sent_count],
                        ["Delivered", detail.campaign.delivered_count],
                        ["Bounced", detail.campaign.bounced_count],
                        ["Complaints", detail.campaign.complained_count],
                        ["Unsubs", detail.campaign.unsubscribed_count],
                        ["Skipped", detail.campaign.skipped_count],
                      ].map(([label, value]) => (
                        <div key={label} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                          <p className="text-[9px] uppercase tracking-wide text-slate-400">{label}</p>
                          <p className="mt-0.5 text-[13px] font-semibold tabular-nums text-slate-800">
                            {formatNumber(value as number)}
                          </p>
                        </div>
                      ))}
                    </div>
                    {detail.recipients.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        No recipients enrolled yet. Starting the campaign snapshots the current email audience.
                      </p>
                    ) : (
                      <div className="table-wrap max-h-[320px] overflow-y-auto rounded-xl border border-slate-200 bg-white">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Email</th>
                              <th>Name</th>
                              <th>Status</th>
                              <th>Attempts</th>
                              <th>Detail</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.recipients.map((recipient) => (
                              <tr key={recipient.id}>
                                <td className="mono text-[10.5px] text-slate-700">{recipient.email}</td>
                                <td className="text-slate-500">{recipient.name || "—"}</td>
                                <td><StatusBadge status={recipient.status} /></td>
                                <td className="tabular-nums text-slate-500">{recipient.attempts}</td>
                                <td className="text-[10px] text-slate-400">
                                  {recipient.error_code || recipient.error_message
                                    ? (recipient.error_code || "") + " " + (recipient.error_message || "")
                                    : recipient.sent_at
                                      ? "Sent " + formatDate(recipient.sent_at)
                                      : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
        );
      })}

      {scheduleTarget ? (
        <ScheduleDialog
          open={Boolean(scheduleTarget)}
          onClose={() => setScheduleTarget(null)}
          title="Schedule email campaign action"
          kind="email.campaign.action"
          targetId={scheduleTarget.id}
          payload={{ action: scheduleTarget.action }}
          defaultName={scheduleTarget.action + " · " + scheduleTarget.name}
          allowRecurrence={scheduleTarget.action === "start" && scheduleTarget.status === "DRAFT"}
          onCreated={() => setNotice("Email campaign action scheduled. Manage it in Schedules.")}
        />
      ) : null}
    </div>
  );
}
