"use client";

import { useState } from "react";
import { CheckCircle2, Info, Loader2, Mail, Save, X } from "lucide-react";
import type { PublicEmailSettings } from "@/lib/email-types";
import type { PublicSettings } from "@/lib/types";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="label">{label}</span>
      {children}
      {hint ? <p className="hint mt-1">{hint}</p> : null}
    </div>
  );
}

export function EmailSettings({ initial }: { initial: PublicEmailSettings }) {
  const [fromName, setFromName] = useState(initial.fromName);
  const [fromEmail, setFromEmail] = useState(initial.fromEmail);
  const [replyTo, setReplyTo] = useState(initial.replyTo);
  const [domain, setDomain] = useState(initial.domain);
  const [dkimSelector, setDkimSelector] = useState(initial.dkimSelector);
  const [footerAddress, setFooterAddress] = useState(initial.footerAddress);
  const [minuteLimit, setMinuteLimit] = useState(initial.minuteLimit);
  const [dailyLimit, setDailyLimit] = useState(initial.dailyLimit);
  const [warmupEnabled, setWarmupEnabled] = useState(initial.warmupEnabled);
  const [warmupStartAt, setWarmupStartAt] = useState(initial.warmupStartAt);
  const [warmupStartLimit, setWarmupStartLimit] = useState(initial.warmupStartLimit);
  const [warmupIncrement, setWarmupIncrement] = useState(initial.warmupIncrement);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function save() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: {
            fromName,
            fromEmail,
            replyTo,
            domain,
            dkimSelector,
            footerAddress,
            minuteLimit: Number(minuteLimit),
            dailyLimit: Number(dailyLimit),
            warmupEnabled,
            warmupStartAt,
            warmupStartLimit: Number(warmupStartLimit),
            warmupIncrement: Number(warmupIncrement),
          },
        }),
      });
      const data = (await response.json()) as { settings?: PublicSettings; error?: string };
      if (!response.ok || !data.settings) {
        setError(data.error || "Could not save email settings.");
        return;
      }
      const next = data.settings.email;
      setFromName(next.fromName);
      setFromEmail(next.fromEmail);
      setReplyTo(next.replyTo);
      setDomain(next.domain);
      setDkimSelector(next.dkimSelector);
      setFooterAddress(next.footerAddress);
      setMinuteLimit(next.minuteLimit);
      setDailyLimit(next.dailyLimit);
      setWarmupEnabled(next.warmupEnabled);
      setWarmupStartAt(next.warmupStartAt);
      setWarmupStartLimit(next.warmupStartLimit);
      setWarmupIncrement(next.warmupIncrement);
      setNotice("Email settings saved.");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="app-card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Mail size={13} className="text-slate-400" />
            <h2 className="text-[13px] font-semibold text-slate-900">Email Marketing</h2>
          </div>
          <p className="mt-0.5 text-[10.5px] text-slate-400">
            Sender identity, authentication domain and warmup throttling for email campaigns.
          </p>
        </div>
        <button type="button" onClick={save} disabled={saving} className="btn btn-primary btn-sm shrink-0">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
          {saving ? "Saving..." : "Save email settings"}
        </button>
      </div>

      {error ? (
        <div className="mx-5 mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[11px] text-rose-700">
          <X size={13} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      ) : null}
      {notice ? (
        <div className="mx-5 mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[11px] text-emerald-800">
          <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
          <span className="flex-1">{notice}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3.5 px-5 py-4 sm:grid-cols-2">
        <Field label="From name">
          <input value={fromName} onChange={(event) => setFromName(event.target.value)} className="input" placeholder="ap_flow" />
        </Field>
        <Field label="From email" hint="Must be an approved sender on the sending domain.">
          <input value={fromEmail} onChange={(event) => setFromEmail(event.target.value)} className="input mono" placeholder="hello@yourdomain.com" />
        </Field>
        <Field label="Reply-to email">
          <input value={replyTo} onChange={(event) => setReplyTo(event.target.value)} className="input mono" placeholder="sales@yourdomain.com" />
        </Field>
        <Field label="Sending domain" hint="DKIM and SPF DNS checks run against this hostname.">
          <input value={domain} onChange={(event) => setDomain(event.target.value)} className="input mono" placeholder="yourdomain.com" />
        </Field>
        <Field label="DKIM selector" hint="Cloudflare Email Service publishes the DKIM key at <selector>._domainkey.<domain>.">
          <input value={dkimSelector} onChange={(event) => setDkimSelector(event.target.value)} className="input mono" placeholder="cf-bounce" />
        </Field>
        <Field label="Footer postal address" hint="Shown in the unsubscribe footer of every email.">
          <input value={footerAddress} onChange={(event) => setFooterAddress(event.target.value)} className="input" placeholder="Company name, street, city" />
        </Field>
        <Field label="Per-minute send limit" hint="Maximum emails attempted per cron slice.">
          <input type="number" min={1} max={300} value={minuteLimit} onChange={(event) => setMinuteLimit(Number(event.target.value))} className="input mono" />
        </Field>
        <Field label="Daily send limit" hint="Hard cap across all campaigns per UTC day.">
          <input type="number" min={1} max={100000} value={dailyLimit} onChange={(event) => setDailyLimit(Number(event.target.value))} className="input mono" />
        </Field>
        <Field label="Warmup start date" hint="YYYY-MM-DD. Day 1 starts at the start limit and ramps daily.">
          <input value={warmupStartAt} onChange={(event) => setWarmupStartAt(event.target.value)} className="input mono" placeholder="2026-12-16" />
        </Field>
        <Field label="Warmup day-1 limit">
          <input type="number" min={1} value={warmupStartLimit} onChange={(event) => setWarmupStartLimit(Number(event.target.value))} className="input mono" />
        </Field>
        <Field label="Daily warmup increment" hint="Added to the daily limit each day until the daily cap is reached.">
          <input type="number" min={1} value={warmupIncrement} onChange={(event) => setWarmupIncrement(Number(event.target.value))} className="input mono" />
        </Field>
        <div className="flex items-end pb-2">
          <label className="flex cursor-pointer items-center gap-2 text-[10.5px] text-slate-600">
            <input
              type="checkbox"
              checked={warmupEnabled}
              onChange={(event) => setWarmupEnabled(event.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-emerald-500"
            />
            Enable gradual warmup ramp
          </label>
        </div>
      </div>

      <div className="flex items-start gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">
        <Info size={13} className="mt-0.5 shrink-0 text-slate-400" />
        <p className="text-[10px] leading-relaxed text-slate-500">
          Live delivery uses the Cloudflare <span className="mono">EMAIL</span> binding, which requires onboarding this
          domain in Cloudflare Email Service. Content linting is advisory and never blocks sending; every email carries
          one-click unsubscribe headers and a visible unsubscribe link.
        </p>
      </div>
    </section>
  );
}
