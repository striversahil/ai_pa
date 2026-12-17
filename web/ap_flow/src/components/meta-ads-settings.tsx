"use client";

import { useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Megaphone,
  Plug,
  Save,
  XCircle,
} from "lucide-react";
import type { MetaAdsConnection, PublicMetaAdsSettings } from "@/lib/ads-types";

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

export function MetaAdsSettings({ initial }: { initial: PublicMetaAdsSettings }) {
  const [adAccountId, setAdAccountId] = useState(initial.adAccountId);
  const [pageId, setPageId] = useState(initial.pageId);
  const [pixelId, setPixelId] = useState(initial.pixelId);
  const [businessId, setBusinessId] = useState(initial.businessId);
  const [accessToken, setAccessToken] = useState("");
  const [hasToken, setHasToken] = useState(initial.hasToken);
  const [hasMainToken, setHasMainToken] = useState(initial.hasMainToken);
  const [tokenPreview, setTokenPreview] = useState(initial.tokenPreview);
  const [clearToken, setClearToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connection, setConnection] = useState<MetaAdsConnection | null>(null);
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
          metaAds: {
            adAccountId,
            pageId,
            pixelId,
            businessId,
            accessToken: accessToken.trim() || undefined,
            clearToken,
          },
        }),
      });
      const data = (await response.json()) as {
        settings?: { metaAds?: PublicMetaAdsSettings };
        error?: string;
      };
      if (!response.ok || !data.settings?.metaAds) {
        setError(data.error || "Could not save Meta Ads settings.");
        return;
      }
      const next = data.settings.metaAds;
      setAdAccountId(next.adAccountId);
      setPageId(next.pageId);
      setPixelId(next.pixelId);
      setBusinessId(next.businessId);
      setHasToken(next.hasToken);
      setHasMainToken(next.hasMainToken);
      setTokenPreview(next.tokenPreview);
      setAccessToken("");
      setClearToken(false);
      setNotice("Meta Ads settings saved and encrypted.");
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
      const response = await fetch("/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "ads" }),
      });
      const data = (await response.json()) as { connection?: MetaAdsConnection; error?: string };
      if (!response.ok || !data.connection) {
        setError(data.error || "Meta Ads connection test failed.");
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
    <section className="app-card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Megaphone size={13} className="text-slate-400" />
            <h2 className="text-[13px] font-semibold text-slate-900">Meta Ads manager</h2>
          </div>
          <p className="mt-0.5 text-[10.5px] text-slate-400">
            Used to create campaigns, mirror ad hierarchy, pull Lead Ad forms and report CTWA conversions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={test} disabled={testing} className="btn btn-ghost btn-sm">
            {testing ? <Loader2 size={12} className="animate-spin" /> : <Plug size={12} />}
            {testing ? "Testing..." : "Test ads connection"}
          </button>
          <button type="button" onClick={save} disabled={saving} className="btn btn-dark btn-sm">
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
            {saving ? "Saving..." : "Save Meta Ads"}
          </button>
        </div>
      </div>
      <div className="px-5 py-4">
        {error ? (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] text-rose-700">
            <span className="flex-1">{error}</span>
          </div>
        ) : null}
        {notice ? (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[11px] text-emerald-800">
            <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
            <span>{notice}</span>
          </div>
        ) : null}
        {connection ? (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
            <div className="flex items-center gap-2">
              {connection.ok ? (
                <CheckCircle2 size={14} className="text-emerald-600" />
              ) : (
                <XCircle size={14} className="text-rose-600" />
              )}
              <p className="text-[11.5px] font-semibold text-emerald-900">
                {connection.accountName || "Meta ad account"} · {connection.currency || "—"}
                {connection.pageName ? " · Page: " + connection.pageName : ""}
              </p>
            </div>
            <p className="mt-1 text-[10.5px] text-emerald-800/80">
              Account status {connection.accountStatus || "—"} · timezone {connection.timezone || "—"} · Graph{" "}
              {connection.graphVersion}
            </p>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <Field label="Ad account ID" hint="Digits only or act_123… from Meta Ads Manager.">
            <input
              value={adAccountId}
              onChange={(event) => setAdAccountId(event.target.value)}
              className="input mono"
              placeholder="act_1234567890"
            />
          </Field>
          <Field label="Facebook Page ID" hint="Required for Lead Ads, CTWA ads and lead forms.">
            <input
              value={pageId}
              onChange={(event) => setPageId(event.target.value)}
              className="input mono"
              placeholder="123456789012345"
            />
          </Field>
          <Field label="Dataset / Pixel ID" hint="Used for CTWA Conversions API events.">
            <input
              value={pixelId}
              onChange={(event) => setPixelId(event.target.value)}
              className="input mono"
              placeholder="123456789012345"
            />
          </Field>
          <Field label="Business ID" hint="Optional Meta Business Manager ID.">
            <input
              value={businessId}
              onChange={(event) => setBusinessId(event.target.value)}
              className="input mono"
              placeholder="1234567890"
            />
          </Field>
          <Field
            label="Dedicated ads token (optional)"
            hint={
              (hasToken
                ? "Dedicated token stored (ending " + tokenPreview + "). Leave blank to keep it."
                : hasMainToken
                  ? "No dedicated token — the WhatsApp system user token is used (ending " + tokenPreview + ")."
                  : "No token yet. Add a system user token with ads_management, ads_read, leads_retrieval, pages_show_list.")
            }
          >
            <div className="relative">
              <KeyRound size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                value={accessToken}
                onChange={(event) => setAccessToken(event.target.value)}
                className="input pl-8 mono"
                placeholder={tokenPreview ? "••••••••" + tokenPreview : "EAAG..."}
                autoComplete="new-password"
              />
            </div>
          </Field>
          <div className="flex items-end pb-1">
            {hasToken ? (
              <label className="flex cursor-pointer items-center gap-2 text-[10.5px] text-slate-500">
                <input
                  type="checkbox"
                  checked={clearToken}
                  onChange={(event) => setClearToken(event.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-rose-500"
                />
                Remove dedicated ads token (fall back to WhatsApp token)
              </label>
            ) : (
              <p className="text-[10px] text-slate-400">
                {hasMainToken ? "Falling back to the WhatsApp token." : "No ads token stored yet."}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
