"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Loader2,
  MailCheck,
  RefreshCw,
  Send,
  ShieldCheck,
  ThermometerSun,
} from "lucide-react";
import type { EmailDeliverabilityCheck, EmailDeliverabilityReport } from "@/lib/email-types";
import { formatNumber, relativeTime } from "@/lib/format";
import { ProgressBar, cn } from "../ui";

const CHECK_TONES: Record<EmailDeliverabilityCheck["status"], string> = {
  pass: "bg-emerald-50 text-emerald-700 ring-emerald-200/70",
  warn: "bg-amber-50 text-amber-700 ring-amber-200/70",
  fail: "bg-rose-50 text-rose-700 ring-rose-200/70",
  missing: "bg-rose-50 text-rose-700 ring-rose-200/70",
};

const CHECK_LABELS: Record<EmailDeliverabilityCheck["status"], string> = {
  pass: "Passing",
  warn: "Needs attention",
  fail: "Failing",
  missing: "Missing",
};

export function EmailDeliverability() {
  const [report, setReport] = useState<EmailDeliverabilityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");
  const [testTo, setTestTo] = useState("");
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/email/deliverability", { cache: "no-store" });
      const data = (await response.json()) as { deliverability?: EmailDeliverabilityReport; error?: string };
      if (!response.ok || !data.deliverability) {
        setError(data.error || "Could not check email deliverability.");
        return;
      }
      setReport(data.deliverability);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      setError("Clipboard access was blocked by the browser.");
    }
  }

  async function sendTest() {
    setTesting(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/email/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: testTo }),
      });
      const data = (await response.json()) as { messageId?: string | null; error?: string };
      if (!response.ok) {
        setError(data.error || "Could not send the test email.");
        return;
      }
      setNotice(
        "Test email accepted by the provider" + (data.messageId ? " · message " + data.messageId : "") + "."
      );
      await load();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setTesting(false);
    }
  }

  const warmup = report?.warmup;
  const warmupPct = warmup && warmup.todayLimit > 0 ? (warmup.sentToday / warmup.todayLimit) * 100 : 0;

  return (
    <div className="space-y-4">
      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11.5px] text-rose-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      ) : null}
      {notice ? (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11.5px] text-emerald-800">
          <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{notice}</span>
        </div>
      ) : null}

      <section className="app-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck size={14} className="text-emerald-600" />
              <h2 className="text-[13px] font-semibold text-slate-900">SPF · DKIM · DMARC</h2>
            </div>
            <p className="mt-0.5 text-[10.5px] text-slate-400">
              Live DNS-over-HTTPS checks for {report?.domain ? report.domain : "your sending domain"} (DKIM selector{" "}
              <span className="mono">{report?.dkimSelector || "cf-bounce"}</span>).
            </p>
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-ghost btn-sm">
            {loading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            Re-check DNS
          </button>
        </div>
        <div className="px-5 py-4">
          {!report?.domain ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-[11.5px] leading-relaxed text-amber-900">
              Add a sending domain and from email in Settings first. DNS authentication checks run against that domain.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              {(report.checks || []).map((check) => (
                <div key={check.key} className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[12px] font-semibold text-slate-900">{check.label}</h3>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[9.5px] font-semibold ring-1 ring-inset",
                        CHECK_TONES[check.status]
                      )}
                    >
                      {CHECK_LABELS[check.status]}
                    </span>
                  </div>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-slate-500">{check.message}</p>
                  {check.records.length > 0 ? (
                    <ul className="mt-2 space-y-1">
                      {check.records.map((record) => (
                        <li key={record} className="mono break-all rounded bg-slate-50 px-2 py-1 text-[9.5px] text-slate-600">
                          {record}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {check.advice ? (
                    <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-600">
                      {check.advice}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          {report?.checkedAt ? (
            <p className="mt-3 text-[10px] text-slate-400">Checked {relativeTime(report.checkedAt)}.</p>
          ) : null}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="app-card overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
            <ThermometerSun size={14} className="text-amber-500" />
            <div>
              <h2 className="text-[13px] font-semibold text-slate-900">Warmup &amp; throttling</h2>
              <p className="mt-0.5 text-[10.5px] text-slate-400">
                Ramp daily volume slowly, then send within a per-minute cap.
              </p>
            </div>
          </div>
          <div className="space-y-3 px-5 py-4">
            {warmup ? (
              <>
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">Sent today</p>
                    <p className="mt-0.5 text-[21px] font-semibold tabular-nums text-slate-900">
                      {formatNumber(warmup.sentToday)}
                      <span className="text-[12px] font-normal text-slate-400"> / {formatNumber(warmup.todayLimit)}</span>
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
                    {warmup.enabled ? "Warmup day " + warmup.day : "Warmup off"}
                  </span>
                </div>
                <ProgressBar value={warmupPct} tone={warmupPct >= 100 ? "amber" : "emerald"} />
                <div className="grid grid-cols-2 gap-2 text-[10.5px] sm:grid-cols-4">
                  {[
                    ["Remaining today", formatNumber(warmup.remainingToday)],
                    ["Per minute", formatNumber(warmup.minuteLimit)],
                    ["Daily cap", formatNumber(warmup.dailyLimit)],
                    ["Start · ramp", formatNumber(warmup.startLimit) + " · +" + formatNumber(warmup.increment) + "/day"],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg bg-slate-50 px-2.5 py-2">
                      <p className="text-[9px] uppercase tracking-wide text-slate-400">{label}</p>
                      <p className="mt-0.5 font-semibold text-slate-700">{value}</p>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-[11.5px] text-slate-400">Loading warmup state...</p>
            )}
          </div>
        </section>

        <section className="app-card overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
            <MailCheck size={14} className="text-emerald-600" />
            <div>
              <h2 className="text-[13px] font-semibold text-slate-900">Provider events &amp; suppression webhook</h2>
              <p className="mt-0.5 text-[10.5px] text-slate-400">
                Point provider bounce, complaint and delivery webhooks here. Bounces and complaints suppress automatically.
              </p>
            </div>
          </div>
          <div className="space-y-3 px-5 py-4">
            <div>
              <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Webhook URL (secret included)</p>
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                <code className="mono flex-1 truncate text-[9.5px] text-slate-600">
                  {report?.webhookUrl || "Set your domain first"}
                </code>
                <button
                  type="button"
                  onClick={() => void copy(report?.webhookUrl || "", "webhook")}
                  aria-label="Copy email webhook URL"
                  className="grid h-6 w-6 shrink-0 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                >
                  {copied === "webhook" ? (
                    <CheckCircle2 size={11} className="text-emerald-600" />
                  ) : (
                    <Copy size={11} />
                  )}
                </button>
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
                Accepted JSON: <span className="mono">{"{ email, type, campaignId?, recipientId?, reason? }"}</span>{" "}
                where type is bounce, complaint, unsubscribe or delivered. Send an array or{" "}
                <span className="mono">{"{ events: [...] }"}</span>.
              </p>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Send a test email</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={testTo}
                  onChange={(event) => setTestTo(event.target.value)}
                  className="input mono flex-1"
                  placeholder="you@yourdomain.com"
                />
                <button
                  type="button"
                  onClick={() => void sendTest()}
                  disabled={testing || !testTo.trim()}
                  className="btn btn-dark shrink-0"
                >
                  {testing ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                  {testing ? "Sending..." : "Send test"}
                </button>
              </div>
              <p className="mt-1.5 text-[10px] leading-relaxed text-slate-400">
                Uses the Cloudflare <span className="mono">EMAIL</span> binding. Sending requires your domain to be
                onboarded in Cloudflare Email Service and an approved sender address.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
