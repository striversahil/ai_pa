"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, KeyRound, Loader2, RefreshCw, RotateCcw, Send, Trash2, Webhook } from "lucide-react";
import { API_SCOPES } from "@/lib/api-scopes";
import { WEBHOOK_EVENT_TYPES } from "@/lib/webhook-event-types";
import { formatDate } from "@/lib/format";
import { cn } from "../ui";

interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  enabled: boolean;
  last_used_at: string | null;
  created_at: string;
  revoked_at: string | null;
}

interface SubscriptionRow {
  id: string;
  name: string;
  url: string;
  events: string[];
  channels: string[];
  enabled: boolean;
  last_success_at: string | null;
  last_failure_at: string | null;
  created_at: string;
}

interface DeliveryRow {
  id: string;
  subscription_id: string;
  event_type: string;
  status: string;
  attempts: number;
  response_status: number | null;
  response_body: string | null;
  created_at: string;
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-ghost h-8 px-2.5 text-[11px]"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard can be blocked by the browser.
        }
      }}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
    </button>
  );
}

export function ApiSettings() {
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [newSecret, setNewSecret] = useState<{ label: string; secret: string } | null>(null);
  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<string[]>([...API_SCOPES]);
  const [subName, setSubName] = useState("");
  const [subUrl, setSubUrl] = useState("");
  const [subEvents, setSubEvents] = useState<string[]>(["*"]);
  const [subChannels, setSubChannels] = useState("");

  const load = useCallback(async () => {
    try {
      const [keyRes, subRes, deliveryRes] = await Promise.all([
        fetch("/api/api-keys", { cache: "no-store" }),
        fetch("/api/webhook-subscriptions", { cache: "no-store" }),
        fetch("/api/webhook-deliveries?limit=50", { cache: "no-store" }),
      ]);
      const keyData = (await keyRes.json()) as { api_keys?: ApiKeyRow[] };
      const subData = (await subRes.json()) as { subscriptions?: SubscriptionRow[] };
      const deliveryData = (await deliveryRes.json()) as { deliveries?: DeliveryRow[] };
      if (keyData.api_keys) setKeys(keyData.api_keys);
      if (subData.subscriptions) setSubscriptions(subData.subscriptions);
      if (deliveryData.deliveries) setDeliveries(deliveryData.deliveries);
    } catch {
      setError("Could not load API settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function toggle(list: string[], value: string, setter: (next: string[]) => void) {
    setter(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  }

  async function createKey() {
    if (!keyName.trim()) return setError("Give the API key a name.");
    setBusy("key");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: keyName, scopes: keyScopes }),
      });
      const data = (await response.json()) as { apiKey?: ApiKeyRow; secret?: string; error?: string };
      if (!response.ok || !data.secret) return setError(data.error || "Could not create the key.");
      setNewSecret({ label: data.apiKey?.name || keyName, secret: data.secret });
      setKeyName("");
      await load();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  async function revokeKey(id: string) {
    if (!window.confirm("Revoke this API key? Requests using it will stop immediately.")) return;
    setBusy(id);
    try {
      await fetch("/api/api-keys/" + id, { method: "DELETE" });
      await load();
    } finally {
      setBusy("");
    }
  }

  async function createSubscription() {
    if (!subName.trim() || !subUrl.trim()) return setError("Name and URL are required.");
    setBusy("sub");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/webhook-subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: subName,
          url: subUrl,
          events: subEvents,
          channels: subChannels,
        }),
      });
      const data = (await response.json()) as { subscription?: SubscriptionRow; secret?: string; error?: string };
      if (!response.ok || !data.secret) return setError(data.error || "Could not create the subscription.");
      setNewSecret({ label: "Webhook secret · " + (data.subscription?.name || subName), secret: data.secret });
      setSubName("");
      setSubUrl("");
      setSubChannels("");
      setSubEvents(["*"]);
      await load();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  async function subscriptionAction(id: string, action: "delete" | "rotate" | "test") {
    const path = "/api/webhook-subscriptions/" + id + (action === "delete" ? "" : "/" + action);
    if (action === "delete" && !window.confirm("Delete this webhook subscription?")) return;
    setBusy(id + action);
    setError("");
    setNotice("");
    try {
      const response = await fetch(path, { method: action === "delete" ? "DELETE" : "POST" });
      const data = (await response.json()) as { secret?: string; delivery?: DeliveryRow; error?: string };
      if (!response.ok) return setError(data.error || "Webhook action failed.");
      if (action === "rotate" && data.secret) {
        setNewSecret({ label: "Rotated webhook secret", secret: data.secret });
      }
      if (action === "test") {
        setNotice("Test delivery: " + (data.delivery?.status || "sent") + " (HTTP " + (data.delivery?.response_status ?? "?") + ")");
      }
      await load();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  async function replayDelivery(id: string) {
    setBusy(id);
    try {
      const response = await fetch("/api/webhook-deliveries/" + id + "/replay", { method: "POST" });
      const data = (await response.json()) as { delivery?: DeliveryRow; error?: string };
      if (!response.ok) setError(data.error || "Could not replay delivery.");
      else setNotice("Delivery replay: " + (data.delivery?.status || "sent"));
      await load();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--line)] bg-white px-4 py-3 text-[11.5px] text-[var(--muted)]">
        <span className="flex-1">
          Complete API reference: every endpoint, schema, webhook receiver and event with curl examples.
        </span>
        <Link href="/api-docs" className="btn btn-ghost h-8 px-3 text-[11px]">
          <ExternalLink size={12} /> API docs
        </Link>
        <a href="/api/openapi.json" target="_blank" rel="noreferrer" className="btn btn-ghost h-8 px-3 text-[11px]">
          OpenAPI JSON
        </a>
      </div>

      {newSecret ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11.5px] font-semibold text-amber-900">
                {newSecret.label} — copy this secret now. It is shown only once.
              </p>
              <code className="mono mt-1.5 block break-all rounded-md bg-white/70 px-2 py-1.5 text-[10.5px] text-amber-900">
                {newSecret.secret}
              </code>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <CopyButton value={newSecret.secret} />
              <button type="button" className="btn btn-ghost h-8 px-2.5 text-[11px]" onClick={() => setNewSecret(null)}>
                Dismiss
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11.5px] text-rose-700">{error}</div>
      ) : null}
      {notice ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11.5px] text-emerald-800">{notice}</div>
      ) : null}

      <section className="app-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-slate-900"><KeyRound size={14} /> API keys</h2>
            <p className="mt-0.5 text-[10.5px] text-slate-400">Bearer keys for /api/v1. Secrets are stored hashed.</p>
          </div>
          <button type="button" onClick={() => void load()} className="btn btn-ghost h-8 px-3 text-[11px]">
            {loading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Refresh
          </button>
        </div>
        <div className="space-y-3 px-5 py-4">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_auto]">
            <input
              className="input"
              placeholder="Key name, e.g. Warehouse sync"
              value={keyName}
              onChange={(event) => setKeyName(event.target.value)}
            />
            <button type="button" className="btn btn-primary" disabled={busy === "key"} onClick={() => void createKey()}>
              {busy === "key" ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />} Create key
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {API_SCOPES.map((scope) => (
              <button
                key={scope}
                type="button"
                onClick={() => toggle(keyScopes, scope, setKeyScopes)}
                className={cn(
                  "rounded-md px-2 py-1 text-[10px] font-medium ring-1 transition",
                  keyScopes.includes(scope)
                    ? "bg-[#141412] text-white ring-[#141412]"
                    : "bg-white text-slate-500 ring-slate-200"
                )}
              >
                {scope}
              </button>
            ))}
          </div>
          {keys.length === 0 ? (
            <p className="text-[11.5px] text-slate-400">No API keys yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
              {keys.map((key) => (
                <li key={key.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] font-semibold text-slate-800">
                      {key.name}
                      {!key.enabled ? <span className="ml-2 text-[10px] font-medium text-rose-600">revoked</span> : null}
                    </p>
                    <p className="mono mt-0.5 text-[10px] text-slate-400">
                      {key.key_prefix}… · {key.scopes.join(", ")} · last used {key.last_used_at ? formatDate(key.last_used_at) : "never"}
                    </p>
                  </div>
                  {key.enabled ? (
                    <button
                      type="button"
                      onClick={() => void revokeKey(key.id)}
                      disabled={busy === key.id}
                      className="btn btn-ghost h-8 px-2.5 text-[11px] text-rose-600"
                    >
                      <Trash2 size={12} /> Revoke
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="app-card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-slate-900"><Webhook size={14} /> Outbound webhooks</h2>
          <p className="mt-0.5 text-[10.5px] text-slate-400">
            ap_flow POSTs signed events to your URL. Verify <code>X-Apflow-Signature</code> as HMAC-SHA256 of timestamp + &quot;.&quot; + body.
          </p>
        </div>
        <div className="space-y-3 px-5 py-4">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <input className="input" placeholder="Subscription name" value={subName} onChange={(event) => setSubName(event.target.value)} />
            <input className="input" placeholder="https://your-app.example/webhooks/apflow" value={subUrl} onChange={(event) => setSubUrl(event.target.value)} />
          </div>
          <input
            className="input"
            placeholder="Optional channel filter, comma separated (WHATSAPP, EMAIL, META_ADS...)"
            value={subChannels}
            onChange={(event) => setSubChannels(event.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSubEvents(subEvents.includes("*") ? [] : ["*"])}
              className={cn(
                "rounded-md px-2 py-1 text-[10px] font-medium ring-1",
                subEvents.includes("*") ? "bg-[#141412] text-white ring-[#141412]" : "bg-white text-slate-500 ring-slate-200"
              )}
            >
              * (all events)
            </button>
            {WEBHOOK_EVENT_TYPES.map((event) => (
              <button
                key={event}
                type="button"
                onClick={() => toggle(subEvents, event, setSubEvents)}
                className={cn(
                  "rounded-md px-2 py-1 text-[10px] font-medium ring-1",
                  subEvents.includes(event) ? "bg-[#141412] text-white ring-[#141412]" : "bg-white text-slate-500 ring-slate-200"
                )}
              >
                {event}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-primary" disabled={busy === "sub"} onClick={() => void createSubscription()}>
            {busy === "sub" ? <Loader2 size={14} className="animate-spin" /> : <Webhook size={14} />} Add subscription
          </button>

          {subscriptions.length === 0 ? (
            <p className="text-[11.5px] text-slate-400">No outbound webhook subscriptions yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
              {subscriptions.map((sub) => (
                <li key={sub.id} className="px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11.5px] font-semibold text-slate-800">
                        {sub.name}
                        {!sub.enabled ? <span className="ml-2 text-[10px] text-slate-400">disabled</span> : null}
                      </p>
                      <p className="mono mt-0.5 truncate text-[10px] text-slate-400">{sub.url}</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        {sub.events.join(", ")} · last ok {sub.last_success_at ? formatDate(sub.last_success_at) : "never"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => void subscriptionAction(sub.id, "test")} disabled={busy === sub.id + "test"} className="btn btn-ghost h-8 px-2 text-[10.5px]">
                        <Send size={11} /> Test
                      </button>
                      <button type="button" onClick={() => void subscriptionAction(sub.id, "rotate")} disabled={busy === sub.id + "rotate"} className="btn btn-ghost h-8 px-2 text-[10.5px]">
                        <RotateCcw size={11} /> Rotate
                      </button>
                      <button type="button" onClick={() => void subscriptionAction(sub.id, "delete")} disabled={busy === sub.id + "delete"} className="btn btn-ghost h-8 px-2 text-[10.5px] text-rose-600">
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="app-card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-[13px] font-semibold text-slate-900">Recent webhook deliveries</h2>
          <p className="mt-0.5 text-[10.5px] text-slate-400">Automatic retries run through the minute cron. Replay any delivery manually.</p>
        </div>
        {deliveries.length === 0 ? (
          <p className="px-5 py-8 text-center text-[11.5px] text-slate-400">No deliveries yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Event</th><th>Status</th><th>Attempts</th><th>Response</th><th>When</th><th /></tr>
              </thead>
              <tbody>
                {deliveries.map((delivery) => (
                  <tr key={delivery.id}>
                    <td className="mono text-[10.5px]">{delivery.event_type}</td>
                    <td className="text-[10.5px] font-semibold">{delivery.status}</td>
                    <td className="tabular-nums text-[10.5px]">{delivery.attempts}</td>
                    <td className="max-w-[220px] truncate text-[10.5px] text-slate-500">
                      {delivery.response_status ?? "—"} {delivery.response_body || ""}
                    </td>
                    <td className="whitespace-nowrap text-[10.5px] text-slate-400">{formatDate(delivery.created_at)}</td>
                    <td className="text-right">
                      <button type="button" onClick={() => void replayDelivery(delivery.id)} disabled={busy === delivery.id} className="btn btn-ghost h-7 px-2 text-[10px]">
                        <RotateCcw size={11} /> Replay
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
