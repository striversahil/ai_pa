"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Radio, RefreshCw, Webhook } from "lucide-react";
import { cn } from "./ui";

type Health = {
  endpoint: string;
  subscribed: boolean;
  apps: Array<{ id: string; name: string }>;
  checkError: string | null;
  eventCount: number;
  lastEventAt: string | null;
};

function timeAgo(value: string | null): string {
  if (!value) return "never";
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return "never";
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return seconds + "s ago";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + "m ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + "h ago";
  return Math.floor(hours / 24) + "d ago";
}

export function WebhookStatus() {
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/settings/webhook");
      const data = (await response.json()) as Health & { error?: string };
      if (response.ok) setHealth(data);
      else setMessage(data.error || "Could not check the webhook.");
    } catch {
      setMessage("Could not check the webhook.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function subscribe() {
    setWorking(true);
    setMessage(null);
    try {
      const response = await fetch("/api/settings/webhook", { method: "POST" });
      const data = (await response.json()) as Health & { error?: string };
      if (!response.ok) {
        setMessage(data.error || "Meta did not accept the subscription.");
        return;
      }
      setHealth(data);
      setMessage(data.subscribed ? "App subscribed. Send a WhatsApp message to your number to test." : "Subscription request sent.");
    } catch {
      setMessage("Could not reach Meta.");
    } finally {
      setWorking(false);
    }
  }

  const subscribed = Boolean(health?.subscribed);
  const hasEvents = Boolean(health?.lastEventAt);

  return (
    <section className="app-card overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <Webhook size={13} className="text-slate-400" />
          <h2 className="text-[12px] font-semibold text-slate-900">Incoming message health</h2>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || working}
          aria-label="Refresh webhook status"
          className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-[var(--ink)]"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : undefined} />
        </button>
      </div>

      <div className="space-y-3 px-4 py-4">
        {loading && !health ? (
          <div className="flex items-center gap-2 text-[10.5px] text-[var(--muted)]">
            <Loader2 size={12} className="animate-spin" /> Checking Meta subscription…
          </div>
        ) : (
          <>
            <div className={cn("flex items-start gap-2 rounded-xl border px-3 py-2.5", subscribed ? "border-emerald-200 bg-emerald-50/70" : "border-amber-200 bg-amber-50")}>
              {subscribed ? (
                <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-600" />
              )}
              <div className="min-w-0 flex-1">
                <p className={cn("text-[10.5px] font-semibold", subscribed ? "text-emerald-900" : "text-amber-900")}>
                  {subscribed ? "App subscribed to this WABA" : "App is not subscribed"}
                </p>
                <p className={cn("mt-0.5 text-[10px] leading-relaxed", subscribed ? "text-emerald-800" : "text-amber-800")}>
                  {subscribed && health?.apps.length
                    ? health.apps.map((app) => app.name).join(", ")
                    : "Meta will not deliver incoming messages until this WABA has your app subscribed."}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-[var(--line)] bg-[#fbfbf7] px-3 py-2">
                <p className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-slate-400">Last event</p>
                <p className={cn("mt-1 text-[10.5px] font-semibold", hasEvents ? "text-slate-700" : "text-amber-700")}>
                  {hasEvents ? timeAgo(health?.lastEventAt || null) : "None yet"}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--line)] bg-[#fbfbf7] px-3 py-2">
                <p className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-slate-400">Events stored</p>
                <p className="mt-1 text-[10.5px] font-semibold text-slate-700">{health?.eventCount || 0}</p>
              </div>
            </div>

            {health?.checkError ? (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[10px] leading-relaxed text-rose-700">
                {health.checkError}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {!subscribed ? (
                <button type="button" onClick={() => void subscribe()} disabled={working} className="btn btn-primary h-8 text-[10.5px]">
                  {working ? <Loader2 size={12} className="animate-spin" /> : <Radio size={12} />}
                  {working ? "Subscribing…" : "Subscribe in Meta"}
                </button>
              ) : (
                <button type="button" onClick={() => void subscribe()} disabled={working} className="btn btn-ghost h-8 text-[10.5px]">
                  {working ? <Loader2 size={12} className="animate-spin" /> : <Radio size={12} />}
                  Re-check subscription
                </button>
              )}
            </div>

            <p className="text-[9.5px] leading-relaxed text-slate-400">
              The callback must be saved in Meta with the verify token above. If messages still don&apos;t arrive, use
              Meta&apos;s <span className="mono">messages</span> webhook test button.
            </p>
          </>
        )}

        {message ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[10px] leading-relaxed text-slate-600">
            {message}
          </p>
        ) : null}
      </div>
    </section>
  );
}
