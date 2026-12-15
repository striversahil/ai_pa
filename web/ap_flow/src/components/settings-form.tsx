"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clipboard,
  ExternalLink,
  Globe2,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Plug,
  Save,
  ShieldCheck,
  Webhook,
  X,
  XCircle,
} from "lucide-react";
import type { ConnectionInfo, PublicSettings } from "@/lib/types";
import { PageHeader, cn } from "./ui";
import { WebhookStatus } from "./webhook-status";

const COUNTRIES = [
  ["IN", "India (+91)"],
  ["US", "United States (+1)"],
  ["GB", "United Kingdom (+44)"],
  ["AE", "United Arab Emirates (+971)"],
  ["SA", "Saudi Arabia (+966)"],
  ["ID", "Indonesia (+62)"],
  ["BR", "Brazil (+55)"],
  ["MX", "Mexico (+52)"],
  ["SG", "Singapore (+65)"],
  ["AU", "Australia (+61)"],
  ["ZA", "South Africa (+27)"],
  ["NG", "Nigeria (+234)"],
  ["DE", "Germany (+49)"],
  ["FR", "France (+33)"],
  ["ES", "Spain (+34)"],
];

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <span className="label">{label}</span>
      {children}
      {hint ? <p className="hint mt-1">{hint}</p> : null}
    </div>
  );
}

export function SettingsForm({ initial }: { initial: PublicSettings }) {
  const [wabaId, setWabaId] = useState(initial.meta.wabaId);
  const [phoneNumberId, setPhoneNumberId] = useState(initial.meta.phoneNumberId);
  const [appId, setAppId] = useState(initial.meta.appId);
  const [graphVersion, setGraphVersion] = useState(initial.meta.graphVersion);
  const [verifyToken, setVerifyToken] = useState(initial.meta.verifyToken);
  const [accessToken, setAccessToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [hasToken, setHasToken] = useState(initial.meta.hasToken);
  const [hasAppSecret, setHasAppSecret] = useState(initial.meta.hasAppSecret);
  const [tokenPreview, setTokenPreview] = useState(initial.meta.tokenPreview);
  const [clearToken, setClearToken] = useState(false);
  const [defaultCountry, setDefaultCountry] = useState(initial.sending.defaultCountry);
  const [maxRate, setMaxRate] = useState(initial.sending.maxRate);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connection, setConnection] = useState<ConnectionInfo | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const webhookUrl = (origin || "https://your-domain.com") + "/api/webhook";

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      setError("Clipboard access was blocked by the browser.");
    }
  }

  async function save() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meta: {
            wabaId,
            phoneNumberId,
            appId,
            graphVersion,
            verifyToken,
            accessToken: accessToken.trim() || undefined,
            appSecret: appSecret.trim() || undefined,
            clearToken,
          },
          sending: { defaultCountry, maxRate },
        }),
      });
      const data = (await response.json()) as { settings?: PublicSettings; error?: string };
      if (!response.ok || !data.settings) {
        setError(data.error || "Could not save settings.");
        return;
      }
      setHasToken(data.settings.meta.hasToken);
      setHasAppSecret(data.settings.meta.hasAppSecret);
      setTokenPreview(data.settings.meta.tokenPreview);
      setAccessToken("");
      setAppSecret("");
      setClearToken(false);
      setNotice("Settings saved and encrypted.");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    setTesting(true);
    setError("");
    setConnection(null);
    try {
      const response = await fetch("/api/settings/test", { method: "POST" });
      const data = (await response.json()) as { connection?: ConnectionInfo; error?: string };
      if (!response.ok || !data.connection) {
        setError(data.error || "Connection test failed.");
        return;
      }
      setConnection(data.connection);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        description="Connect your official WhatsApp Cloud API account, then choose how ap_flow sends."
        actions={
          <button type="button" onClick={save} disabled={saving} className="btn btn-primary">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {saving ? "Saving..." : "Save changes"}
          </button>
        }
      />

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11.5px] text-rose-700">
          <Info size={14} className="mt-0.5 shrink-0" /><span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss"><X size={13} /></button>
        </div>
      ) : null}
      {notice ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11.5px] text-emerald-800">
          <CheckCircle2 size={14} className="mt-0.5 shrink-0" /><span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss"><X size={13} /></button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_350px]">
        <div className="space-y-4">
          <section className="app-card overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-[13px] font-semibold text-slate-900">Connection</h2>
                <p className="mt-0.5 text-[10.5px] text-slate-400">Official Meta WhatsApp Cloud API · Graph {graphVersion}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-current" /> Live
                </span>
                <button type="button" onClick={test} disabled={testing} className="btn btn-ghost btn-sm">
                  {testing ? <Loader2 size={12} className="animate-spin" /> : <Plug size={12} />}
                  {testing ? "Testing..." : "Test connection"}
                </button>
              </div>
            </div>
            <div className="px-5 py-4">
              {connection ? (
                <div className={cn("mb-4 rounded-xl border px-4 py-3", connection.ok ? "border-emerald-200 bg-emerald-50/70" : "border-rose-200 bg-rose-50")}>
                  <div className="flex items-center gap-2">
                    {connection.ok ? <CheckCircle2 size={14} className="text-emerald-600" /> : <XCircle size={14} className="text-rose-600" />}
                    <p className={cn("text-[11.5px] font-semibold", connection.ok ? "text-emerald-900" : "text-rose-900")}>
                      {connection.ok ? "Connected to " + connection.wabaName : "Connection failed"}
                    </p>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                    {[["Phone", connection.phone || "—"], ["Verified name", connection.verifiedName || "—"], ["Quality", connection.quality || "—"], ["Messaging tier", connection.tier || "—"]].map(([label, value]) => (
                      <div key={label} className="rounded-lg bg-white/70 px-2.5 py-1.5">
                        <p className="text-[9px] uppercase tracking-wide text-slate-400">{label}</p>
                        <p className="mt-0.5 truncate font-medium text-slate-700">{value}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <Field label="WhatsApp Business Account ID" hint="Found in Meta Business Suite → WhatsApp Accounts.">
                  <input value={wabaId} onChange={(event) => setWabaId(event.target.value)} className="input mono" placeholder="102290129340398" />
                </Field>
                <Field label="Phone number ID" hint="Not the phone number itself — the ID under API Setup.">
                  <input value={phoneNumberId} onChange={(event) => setPhoneNumberId(event.target.value)} className="input mono" placeholder="106540352242922" />
                </Field>
                <Field label="Meta app ID">
                  <input value={appId} onChange={(event) => setAppId(event.target.value)} className="input mono" placeholder="123456789012345" />
                </Field>
                <Field label="Graph API version">
                  <input value={graphVersion} onChange={(event) => setGraphVersion(event.target.value)} className="input mono" placeholder="v27.0" />
                </Field>
              </div>
            </div>
          </section>

          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <Lock size={13} className="text-slate-400" />
                <h2 className="text-[13px] font-semibold text-slate-900">Credentials</h2>
              </div>
              <p className="mt-0.5 text-[10.5px] text-slate-400">Encrypted at rest with AES-256-GCM. Tokens are never shown again after saving.</p>
            </div>
            <div className="grid grid-cols-1 gap-3.5 px-5 py-4 sm:grid-cols-2">
              <Field label="System user access token" hint={hasToken ? "A token is stored (ending " + tokenPreview + "). Leave blank to keep it." : "Create a permanent token with whatsapp_business_messaging."}>
                <div className="relative">
                  <KeyRound size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input type="password" value={accessToken} onChange={(event) => setAccessToken(event.target.value)} className="input pl-8 mono" placeholder={hasToken ? "••••••••" + tokenPreview : "EAAG..."} autoComplete="new-password" />
                </div>
              </Field>
              <Field label="App secret" hint={hasAppSecret ? "Stored. Used to verify webhook HMAC signatures." : "Required to verify webhook signatures in live mode."}>
                <input type="password" value={appSecret} onChange={(event) => setAppSecret(event.target.value)} className="input mono" placeholder={hasAppSecret ? "••••••••••••" : "App secret"} autoComplete="new-password" />
              </Field>
              <Field label="Webhook verify token" hint="You choose this string; enter the same value in Meta's webhook setup.">
                <div className="relative">
                  <Webhook size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input value={verifyToken} onChange={(event) => setVerifyToken(event.target.value)} className="input pl-8 mono" />
                </div>
              </Field>
              <div className="flex items-end pb-1">
                {hasToken ? (
                  <label className="flex cursor-pointer items-center gap-2 text-[10.5px] text-slate-500">
                    <input type="checkbox" checked={clearToken} onChange={(event) => setClearToken(event.target.checked)} className="h-3.5 w-3.5 rounded border-slate-300 accent-rose-500" />
                    Remove stored access token
                  </label>
                ) : (
                  <p className="text-[10px] text-slate-400">No token stored yet.</p>
                )}
              </div>
            </div>
          </section>

          <section className="app-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <div className="flex items-center gap-2"><Globe2 size={13} className="text-slate-400" /><h2 className="text-[13px] font-semibold text-slate-900">Sending defaults</h2></div>
                <p className="mt-0.5 text-[10.5px] text-slate-400">Applied to new campaigns and Excel imports.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3.5 px-5 py-4 sm:grid-cols-2">
              <Field label="Default country" hint="Numbers without a country code are normalised to this region.">
                <div className="relative">
                  <select value={defaultCountry} onChange={(event) => setDefaultCountry(event.target.value)} className="select appearance-none pr-8">
                    {COUNTRIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                </div>
              </Field>
              <Field label="Maximum sending rate" hint="Messages per second per campaign. Meta's default throughput is 80/s.">
                <div className="flex items-center gap-3">
                  <input type="range" min={1} max={80} value={maxRate} onChange={(event) => setMaxRate(Number(event.target.value))} className="w-full accent-emerald-500" />
                  <span className="w-14 shrink-0 rounded-md bg-slate-100 px-2 py-1 text-center text-[10.5px] font-semibold text-slate-600">{maxRate}/s</span>
                </div>
              </Field>
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5">
              <div className="flex items-center gap-2"><Webhook size={13} className="text-slate-400" /><h2 className="text-[12px] font-semibold text-slate-900">Webhook endpoint</h2></div>
            </div>
            <div className="space-y-3 px-4 py-4">
              <div>
                <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Callback URL</p>
                <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                  <code className="mono flex-1 truncate text-[9.5px] text-slate-600">{webhookUrl}</code>
                  <button type="button" onClick={() => copy(webhookUrl, "url")} aria-label="Copy webhook URL" className="grid h-6 w-6 shrink-0 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700">
                    {copied === "url" ? <Check size={11} className="text-emerald-600" /> : <Clipboard size={11} />}
                  </button>
                </div>
              </div>
              <div>
                <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Verify token</p>
                <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                  <code className="mono flex-1 truncate text-[9.5px] text-slate-600">{verifyToken}</code>
                  <button type="button" onClick={() => copy(verifyToken, "token")} aria-label="Copy verify token" className="grid h-6 w-6 shrink-0 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700">
                    {copied === "token" ? <Check size={11} className="text-emerald-600" /> : <Clipboard size={11} />}
                  </button>
                </div>
              </div>
              <p className="text-[10px] leading-relaxed text-slate-400">
                Subscribe to <span className="mono text-slate-600">messages</span>, <span className="mono text-slate-600">message_template_status_update</span> and <span className="mono text-slate-600">phone_number_quality_update</span>.
              </p>
            </div>
          </section>

          <WebhookStatus />

          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5">
              <div className="flex items-center gap-2"><ShieldCheck size={13} className="text-emerald-600" /><h2 className="text-[12px] font-semibold text-slate-900">Live setup checklist</h2></div>
            </div>
            <ul className="space-y-2.5 px-4 py-4">
              {[
                "WhatsApp Business Platform app created in Meta for Developers",
                "WhatsApp product added and a test number verified",
                "Permanent system user token with messaging permission",
                "Webhook subscribed and callback verified",
                "Payment method attached to the WhatsApp Business Account",
                "Template approved by Meta before the first campaign",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2 text-[10px] leading-relaxed text-slate-500">
                  <span className="mt-0.5 grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border border-slate-300 text-slate-300"><Check size={8} /></span>
                  {item}
                </li>
              ))}
            </ul>
            <div className="border-t border-slate-100 px-4 py-3">
              <a href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 hover:text-emerald-800">
                Meta Cloud API documentation <ExternalLink size={9} />
              </a>
            </div>
          </section>

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <div className="flex items-start gap-2">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-500" />
              <p className="text-[10px] leading-relaxed text-slate-500">
                These credentials are live. Send a test template to your own number before the first real campaign.
              </p>
            </div>
          </div>
        </aside>
      </div>

      <div className="sticky bottom-4 z-10 mt-5 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
        <p className="text-[10.5px] text-slate-400">
          Live mode — messages are billed by Meta.
        </p>
        <button type="button" onClick={save} disabled={saving} className="btn btn-primary">
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          {saving ? "Saving..." : "Save changes"}
        </button>
      </div>
    </div>
  );
}
