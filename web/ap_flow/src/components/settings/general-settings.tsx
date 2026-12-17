"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Globe2, Loader2, Mail, Save, Webhook } from "lucide-react";
import type { PublicSettings } from "@/lib/types";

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

export function GeneralSettings({ initial }: { initial: PublicSettings }) {
  const [defaultCountry, setDefaultCountry] = useState(initial.sending.defaultCountry);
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
        body: JSON.stringify({ sending: { defaultCountry } }),
      });
      const data = (await response.json()) as { settings?: PublicSettings; error?: string };
      if (!response.ok || !data.settings) {
        setError(data.error || "Could not save settings.");
        return;
      }
      setDefaultCountry(data.settings.sending.defaultCountry);
      setNotice("Workspace settings saved.");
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
          <h2 className="text-[13px] font-semibold text-slate-900">Workspace defaults</h2>
          <p className="mt-0.5 text-[10.5px] text-slate-400">
            Shared across WhatsApp, email, marketplaces and website forms.
          </p>
        </div>
        <button type="button" onClick={save} disabled={saving} className="btn btn-primary btn-sm shrink-0">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
          {saving ? "Saving..." : "Save workspace"}
        </button>
      </div>

      {error ? (
        <p className="mx-5 mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[11px] text-rose-700">{error}</p>
      ) : null}
      {notice ? (
        <p className="mx-5 mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[11px] text-emerald-800">{notice}</p>
      ) : null}

      <div className="grid grid-cols-1 gap-3.5 px-5 py-4 sm:grid-cols-2">
        <div>
          <span className="label">Default country</span>
          <div className="relative">
            <Globe2 size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <select
              value={defaultCountry}
              onChange={(event) => setDefaultCountry(event.target.value)}
              className="select appearance-none pl-8 pr-8"
            >
              {COUNTRIES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
          <p className="hint mt-1">Numbers without a country code are normalised to this region.</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
          <p className="text-[11px] font-semibold text-slate-700">Looking for a channel setting?</p>
          <div className="mt-2 flex flex-col gap-1.5 text-[10.5px]">
            <Link href="/settings/integrations/whatsapp" className="inline-flex items-center gap-1.5 text-emerald-700 hover:text-emerald-800">
              <Webhook size={11} /> WhatsApp credentials and webhook
            </Link>
            <Link href="/settings/integrations/email" className="inline-flex items-center gap-1.5 text-emerald-700 hover:text-emerald-800">
              <Mail size={11} /> Email sender, domain and warmup
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
