"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Info,
  Loader2,
  PhoneOff,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { formatNumber, relativeTime } from "@/lib/format";
import { PageHeader, EmptyState, cn } from "./ui";

interface Suppression {
  id: string;
  phone: string;
  reason: string;
  source: string;
  created_at: string;
}

interface Metrics {
  contacts: number;
  suppressed_imports: number;
  failed: number;
  sent: number;
}

export function AudienceManager({
  initialSuppressions,
  metrics,
  defaultCountry,
  embedded = false,
}: {
  initialSuppressions: Suppression[];
  metrics: Metrics;
  defaultCountry: string;
  embedded?: boolean;
}) {
  const [suppressions, setSuppressions] = useState(initialSuppressions);
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("Customer requested opt-out");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return suppressions;
    return suppressions.filter((item) => item.phone.includes(query) || item.reason.toLowerCase().includes(query));
  }, [suppressions, search]);

  async function add() {
    if (!phone.trim()) return setError("Enter a phone number with country code.");
    setBusy("add");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/suppressions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, reason }),
      });
      const data = (await response.json()) as { phone?: string; error?: string };
      if (!response.ok) {
        setError(data.error || "Could not add this number.");
        return;
      }
      const listResponse = await fetch("/api/suppressions");
      if (listResponse.ok) {
        const list = (await listResponse.json()) as { suppressions: Suppression[] };
        setSuppressions(list.suppressions);
      }
      setPhone("");
      setNotice((data.phone || "Number") + " is now blocked from all campaigns.");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  async function remove(item: Suppression) {
    if (!window.confirm("Allow messages to " + item.phone + " again? Only do this with documented consent.")) return;
    setBusy(item.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/suppressions?phone=" + encodeURIComponent(item.phone), { method: "DELETE" });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        setError(data.error || "Could not remove this opt-out.");
        return;
      }
      setSuppressions((list) => list.filter((row) => row.id !== item.id));
      setNotice(item.phone + " can receive messages again.");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className={embedded ? "" : "fade-up"}>
      {embedded ? null : (
        <PageHeader
          eyebrow="Contacts & consent"
          title="Audience"
          description="Everyone who has opted out is removed before a campaign is queued. Add or review opt-outs here."
        />
      )}

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Unique contacts reached", value: metrics.contacts, icon: Users, tone: "bg-sky-50 text-sky-600" },
          { label: "Messages delivered", value: metrics.sent, icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-600" },
          { label: "Opt-outs on file", value: suppressions.length, icon: PhoneOff, tone: "bg-amber-50 text-amber-600" },
        ].map((item) => (
          <div key={item.label} className="app-card flex items-center gap-3 px-4 py-3.5">
            <div className={cn("grid h-9 w-9 place-items-center rounded-xl", item.tone)}><item.icon size={16} /></div>
            <div>
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.07em] text-slate-400">{item.label}</p>
              <p className="mt-0.5 text-[18px] font-semibold tabular-nums text-slate-900">{formatNumber(item.value)}</p>
            </div>
          </div>
        ))}
      </div>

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

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_340px]">
        <section className="app-card overflow-hidden">
          <div className="flex flex-col gap-2.5 border-b border-slate-100 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[13px] font-semibold text-slate-900">Opt-out list</h2>
              <p className="mt-0.5 text-[10.5px] text-slate-400">{formatNumber(suppressions.length)} numbers blocked across all campaigns</p>
            </div>
            <div className="relative w-full sm:w-56">
              <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} className="input h-8 pl-8 text-[11px]" placeholder="Search number or reason" />
            </div>
          </div>
          {filtered.length === 0 ? (
            <div className="px-5 py-10">
              <EmptyState
                icon={ShieldCheck}
                title={suppressions.length === 0 ? "No opt-outs yet" : "No matches"}
                description={suppressions.length === 0 ? "When a customer replies STOP or asks to be removed, add their number here. Campaign audiences are filtered automatically." : "Try a different number or reason."}
              />
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Number</th><th>Reason</th><th>Source</th><th>Added</th><th /></tr></thead>
                <tbody>
                  {filtered.map((item) => (
                    <tr key={item.id}>
                      <td className="mono text-[10.5px] font-medium text-slate-700">{item.phone}</td>
                      <td className="max-w-[180px] truncate text-[10.5px] text-slate-500">{item.reason}</td>
                      <td><span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-slate-500">{item.source}</span></td>
                      <td className="whitespace-nowrap text-[9.5px] text-slate-400">{relativeTime(item.created_at)}</td>
                      <td className="text-right">
                        <button type="button" onClick={() => remove(item)} disabled={Boolean(busy)} aria-label="Remove opt-out" className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40">
                          {busy === item.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3">
            <p className="text-[10px] text-slate-400">Suppressed import rows: {formatNumber(metrics.suppressed_imports)}</p>
            <a href="/api/suppressions" className="hidden" aria-hidden="true">Download</a>
          </div>
        </section>

        <aside className="space-y-4">
          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5">
              <h2 className="text-[12px] font-semibold text-slate-900">Add an opt-out</h2>
              <p className="mt-0.5 text-[10px] text-slate-400">Default region: {defaultCountry}</p>
            </div>
            <div className="space-y-3 px-4 py-4">
              <div>
                <label className="label" htmlFor="optout-phone">Phone number</label>
                <input id="optout-phone" value={phone} onChange={(event) => setPhone(event.target.value)} className="input" placeholder={defaultCountry === "IN" ? "+919876543210" : "+14155550123"} />
              </div>
              <div>
                <label className="label" htmlFor="optout-reason">Reason</label>
                <input id="optout-reason" value={reason} onChange={(event) => setReason(event.target.value)} className="input" />
              </div>
              <button type="button" onClick={add} disabled={busy === "add"} className="btn btn-dark w-full">
                {busy === "add" ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Add to opt-out list
              </button>
              <p className="hint">Numbers are normalised to E.164 and matched exactly. Removing an opt-out should only happen with fresh, documented consent.</p>
            </div>
          </section>

          <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-3.5">
            <div className="flex items-start gap-2">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />
              <div>
                <p className="text-[11px] font-semibold text-amber-900">Consent is your responsibility</p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-amber-800">
                  Only message people who opted in to hear from your business. Meta can restrict your number for high block or report rates.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <div className="flex items-start gap-2">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-600" />
              <div>
                <p className="text-[11px] font-semibold text-slate-800">Inbound STOP handling</p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
                  The webhook records opt-out keywords and suppresses that number automatically. You can also add numbers manually here.
                </p>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
