"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Info,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Webhook,
  X,
} from "lucide-react";
import type { PublicConnector, PublicConnectorField } from "@/lib/marketplace-types";
import { formatDate, formatNumber, relativeTime } from "@/lib/format";
import { cn } from "../ui";

interface ConnectorCardProps {
  initial: PublicConnector;
  leadCount: number;
  onUpdated?: (connector: PublicConnector) => void;
}

function initialCredentials(fields: PublicConnectorField[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of fields) {
    values[field.key] = field.secret ? "" : field.value || "";
  }
  return values;
}

export function ConnectorCard({ initial, leadCount, onUpdated }: ConnectorCardProps) {
  const [connector, setConnector] = useState(initial);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [allowedIps, setAllowedIps] = useState(initial.allowedIps.join("\n"));
  const [credentials, setCredentials] = useState<Record<string, string>>(
    initialCredentials(initial.pull?.fields || [])
  );
  const [pollEnabled, setPollEnabled] = useState(initial.pull?.pollEnabled ?? true);
  const [everyMinutes, setEveryMinutes] = useState(String(initial.pull?.everyMinutes ?? 5));
  const [backfillDays, setBackfillDays] = useState(String(initial.pull?.backfillDays ?? 1));
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);

  const hasPush = connector.modes.includes("PUSH");
  const pull = connector.pull;

  function apply(next: PublicConnector) {
    setConnector(next);
    setEnabled(next.enabled);
    setAllowedIps(next.allowedIps.join("\n"));
    setCredentials(initialCredentials(next.pull?.fields || []));
    setPollEnabled(next.pull?.pollEnabled ?? true);
    setEveryMinutes(String(next.pull?.everyMinutes ?? 5));
    setBackfillDays(String(next.pull?.backfillDays ?? 1));
    onUpdated?.(next);
  }

  async function copyWebhook() {
    if (!connector.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(connector.webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Clipboard access was blocked by the browser.");
    }
  }

  async function save(extra: Record<string, unknown> = {}) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const body: Record<string, unknown> = {
        enabled,
        allowedIps,
        ...extra,
      };
      if (pull) {
        const cleanCreds: Record<string, string> = {};
        for (const field of pull.fields) {
          const value = (credentials[field.key] || "").trim();
          if (value) cleanCreds[field.key] = value;
        }
        body.credentials = cleanCreds;
        body.pollEnabled = pollEnabled;
        body.everyMinutes = Number(everyMinutes);
        body.backfillDays = Number(backfillDays);
      }
      const response = await fetch("/api/connectors/" + connector.provider, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as { connector?: PublicConnector; error?: string };
      if (!response.ok || !data.connector) {
        setError(data.error || "Could not save " + connector.name + ".");
        return;
      }
      apply(data.connector);
      setNotice(extra.rotateSecret ? "Webhook URL rotated. Update it with the provider." : "Connector saved.");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSaving(false);
    }
  }

  async function syncNow() {
    setSyncing(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/connectors/" + connector.provider, { method: "POST" });
      const data = (await response.json()) as {
        result?: { received: number; created: number; duplicates: number; errors: string[] };
        connector?: PublicConnector;
        error?: string;
      };
      if (!response.ok) {
        setError(data.error || "Could not sync " + connector.name + ".");
        return;
      }
      if (data.connector) apply(data.connector);
      const result = data.result;
      if (result) {
        const skipped = result.errors.length > 0 ? " · " + result.errors.length + " skipped" : "";
        setNotice(
          "Synced " + formatNumber(result.received) + " inquiries · " +
          formatNumber(result.created) + " new, " + formatNumber(result.duplicates) + " already in inbox" + skipped + "."
        );
      } else {
        setNotice("Sync complete.");
      }
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <section className="app-card flex flex-col overflow-hidden">
      <div className="flex items-start gap-3 border-b border-[var(--line)] px-5 py-4">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--brand-soft)] text-[#596b13]">
          <Webhook size={17} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--ink)]">{connector.name}</h2>
            {connector.approvalGated ? (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-700">Approval gated</span>
            ) : null}
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide",
                connector.enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
              )}
            >
              {connector.enabled ? "Enabled" : "Disabled"}
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--muted)]">{connector.description}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {connector.modes.map((mode) => (
              <span key={mode} className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-500">{mode}</span>
            ))}
            <span className="ml-1 text-[10px] text-slate-400">{formatNumber(leadCount)} leads captured</span>
          </div>
        </div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[11px] font-medium text-slate-600">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} className="h-4 w-4 accent-[#141412]" />
          On
        </label>
      </div>

      <div className="flex-1 space-y-4 px-5 py-4">
        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] text-rose-700">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss error"><X size={12} /></button>
          </div>
        ) : null}
        {notice ? (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[11px] text-emerald-800">
            <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
            <span className="flex-1">{notice}</span>
            <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice"><X size={12} /></button>
          </div>
        ) : null}
        {connector.lastError ? (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-800">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">Last provider message</p>
              <p className="mt-0.5 break-words">{connector.lastError}</p>
            </div>
          </div>
        ) : null}

        {hasPush ? (
          <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[#fafaf7] p-3.5">
            <div>
              <p className="label mb-1">Inbound webhook URL</p>
              <div className="flex items-center gap-2">
                <code className="mono min-w-0 flex-1 truncate rounded-lg border border-[var(--line)] bg-white px-2.5 py-2 text-[10px] text-slate-600">
                  {connector.webhookUrl || "Save once to generate the webhook URL"}
                </code>
                <button type="button" onClick={copyWebhook} disabled={!connector.webhookUrl} aria-label="Copy webhook URL" className="btn btn-ghost px-2.5">
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                </button>
                <button type="button" onClick={() => {
                  if (window.confirm("Rotate the webhook URL for " + connector.name + "? The old URL stops working immediately.")) void save({ rotateSecret: true });
                }} disabled={saving} className="btn btn-ghost px-2.5" title="Rotate webhook secret">
                  <RefreshCw size={13} />
                </button>
              </div>
              <p className="hint mt-1">The URL carries a secret path. Treat it like a password and use HTTPS.</p>
            </div>
            <div>
              <label className="label" htmlFor={"ips-" + connector.id}>IP allowlist (optional)</label>
              <textarea
                id={"ips-" + connector.id}
                value={allowedIps}
                onChange={(event) => setAllowedIps(event.target.value)}
                rows={2}
                placeholder={"One IP or CIDR per line, e.g. 203.0.113.10\nEmpty accepts any IP with the secret URL"}
                className="input mono h-auto py-2 text-[10.5px]"
              />
              <p className="hint mt-1">Reject webhook calls that do not come from these addresses.</p>
            </div>
          </div>
        ) : null}

        {pull ? (
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              <KeyRound size={12} /> Pull API credentials
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {pull.fields.map((field) => {
                const id = "field-" + connector.id + "-" + field.key;
                return (
                  <div key={field.key} className={field.secret ? "" : "sm:col-span-1"}>
                    <label className="label" htmlFor={id}>
                      {field.label}{field.required ? " *" : ""}
                    </label>
                    <input
                      id={id}
                      type={field.secret ? "password" : "text"}
                      value={credentials[field.key] || ""}
                      onChange={(event) => setCredentials((current) => ({ ...current, [field.key]: event.target.value }))}
                      placeholder={field.hasValue && field.secret ? "Saved — leave blank to keep" : field.placeholder}
                      autoComplete="off"
                      className="input text-[11.5px]"
                    />
                    {field.help ? <p className="hint mt-1">{field.help}</p> : null}
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <label className="label" htmlFor={"every-" + connector.id}>Poll every (minutes)</label>
                <input
                  id={"every-" + connector.id}
                  type="number"
                  min={pull.minMinutes}
                  max={1440}
                  value={everyMinutes}
                  onChange={(event) => setEveryMinutes(event.target.value)}
                  className="input text-[11.5px]"
                />
                <p className="hint mt-1">Minimum {pull.minMinutes} min between calls.</p>
              </div>
              <div>
                <label className="label" htmlFor={"backfill-" + connector.id}>Backfill (days)</label>
                <input
                  id={"backfill-" + connector.id}
                  type="number"
                  min={1}
                  max={pull.historyDays}
                  value={backfillDays}
                  onChange={(event) => setBackfillDays(event.target.value)}
                  className="input text-[11.5px]"
                />
                <p className="hint mt-1">Up to {pull.historyDays} days of history.</p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-[11.5px] font-medium text-slate-600">
                <input
                  type="checkbox"
                  checked={pollEnabled}
                  onChange={(event) => setPollEnabled(event.target.checked)}
                  className="h-4 w-4 accent-[#141412]"
                />
                Poll automatically
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={syncNow} disabled={syncing || saving || !connector.enabled} className="btn btn-ghost text-[11.5px]">
                {syncing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Sync now
              </button>
              <span className="text-[10px] text-slate-400">
                {pull.lastAttemptAt ? "Last attempt " + relativeTime(pull.lastAttemptAt) : "No pull attempted yet"}
              </span>
            </div>
          </div>
        ) : null}

        <div className="rounded-xl border border-[var(--line)] bg-white px-3.5 py-3">
          <div className="flex items-start gap-2 text-[10.5px] leading-relaxed text-slate-500">
            <Info size={13} className="mt-0.5 shrink-0 text-slate-400" />
            <ul className="space-y-1">
              {connector.notes.map((note) => <li key={note}>{note}</li>)}
            </ul>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-5 py-3.5">
        <button type="button" onClick={() => void save()} disabled={saving} className="btn btn-dark text-[11.5px]">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Save changes
        </button>
        <span className="ml-auto text-[10px] text-slate-400" title={connector.lastSyncedAt ? formatDate(connector.lastSyncedAt) : undefined}>
          {connector.lastSyncedAt ? "Last synced " + relativeTime(connector.lastSyncedAt) : "Not synced yet"}
        </span>
      </div>
    </section>
  );
}
