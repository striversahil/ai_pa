// master-data/AccountRequestsPanel.tsx — new-account requests raised from the
// enquiry form (2026-12-08). A team lead decides the requests of the regions
// they cover; the sales head / root decide every region. Approve creates the
// Customer Master account (or links an existing one) and maps the enquiry;
// reject needs a note the agent sees on the enquiry.
import React, { useState } from "react";
import { useCampaignAccess } from "@/campaigns/api";
import { useAccountRequests, useClientSearch, useClientTypes } from "@/client-link/hooks";
import { approveAccountRequest, rejectAccountRequest, type AccountRequest } from "@/client-link/api";

const INPUT = "px-2.5 py-1.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg text-xs text-[var(--text-primary)] outline-none";

function RequestRow({ r, types }: { r: AccountRequest; types: string[] }) {
  const [type, setType] = useState(r.customerType);
  const [name, setName] = useState(r.name);
  const [mode, setMode] = useState<"" | "link" | "reject">("");
  const [q, setQ] = useState(r.name);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { hits } = useClientSearch(mode === "link" ? q : "");

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e: any) { setErr(e?.message || "Failed"); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-[var(--text-primary)]">{r.name}
          <span className="ml-2 text-[11px] font-normal text-[var(--text-tertiary)]">
            {[r.region || "no region", r.phone, r.pincode, r.district, r.state, r.contactName].filter(Boolean).join(" · ")}
          </span>
        </p>
        <span className="text-[11px] text-[var(--text-tertiary)]">by {r.requestedByName || "—"}{r.enquiryLabel ? ` · ${r.enquiryLabel}` : ""}</span>
      </div>
      {mode === "" && (
        <div className="flex flex-wrap items-center gap-2">
          <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} />
          <select className={INPUT} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Client type…</option>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button type="button" disabled={busy || !type} onClick={() => run(() => approveAccountRequest(r.id, { name, customerType: type }))}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Approve &amp; create</button>
          <button type="button" onClick={() => setMode("link")} className="text-xs font-bold text-brand-indigo">Link to existing</button>
          <button type="button" onClick={() => setMode("reject")} className="text-xs font-bold text-rose-500">Reject</button>
        </div>
      )}
      {mode === "link" && (
        <div className="space-y-1">
          <input className={`${INPUT} w-full`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Customer Master…" />
          {hits.map((h) => (
            <button key={h.id} type="button" disabled={busy} onClick={() => run(() => approveAccountRequest(r.id, { linkTo: h.id }))}
              className="block w-full rounded-lg px-2 py-1 text-left text-xs hover:bg-[var(--bg-input)]">
              <b>{h.name}</b> <span className="text-[var(--text-tertiary)]">{[h.district, h.state, h.zone, h.type].filter(Boolean).join(" · ")}</span>
            </button>
          ))}
          <button type="button" onClick={() => setMode("")} className="text-xs font-bold text-[var(--text-secondary)]">Back</button>
        </div>
      )}
      {mode === "reject" && (
        <div className="flex flex-wrap items-center gap-2">
          <input className={`${INPUT} flex-1 min-w-[200px]`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (the agent sees this)" />
          <button type="button" disabled={busy || !note.trim()} onClick={() => run(() => rejectAccountRequest(r.id, note))}
            className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Reject</button>
          <button type="button" onClick={() => setMode("")} className="text-xs font-bold text-[var(--text-secondary)]">Back</button>
        </div>
      )}
      {err && <p className="text-[11px] font-semibold text-rose-500">{err}</p>}
    </div>
  );
}

export default function AccountRequestsPanel() {
  const access = useCampaignAccess(true);
  const { data } = useAccountRequests(!!access?.canView);
  const types = useClientTypes();
  const requests = data?.requests ?? [];
  if (!access?.canView || requests.length === 0) return null;
  return (
    <section className="space-y-2 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4">
      <h3 className="text-sm font-bold text-amber-700 dark:text-amber-300">
        New account requests · {requests.length} waiting
      </h3>
      <p className="text-[11px] text-[var(--text-tertiary)]">
        Raised from new enquiries whose client is not in Customer Master. Approve to create the account, or link it to an existing one.
      </p>
      {requests.map((r) => <RequestRow key={r.id} r={r} types={types} />)}
    </section>
  );
}
