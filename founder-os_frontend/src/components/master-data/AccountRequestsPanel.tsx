// master-data/AccountRequestsPanel.tsx — new-account requests raised from the
// enquiry form (2026-12-08). A team lead decides the requests of the regions
// they cover; the sales head / root decide every region. Approve creates the
// Customer Master account (or links an existing one) and maps the enquiry;
// reject needs a note the agent sees on the enquiry.
import React, { useState } from "react";
import { useClientSearch } from "@/client-link/hooks";
import { approveAccountRequest, fetchCustomerUnits, rejectAccountRequest, type AccountRequest, type ClientUnitOption } from "@/client-link/api";
import { mergeDistrictOptions, mergeStateOptions } from "@/master-data/locations";
import { useLocationOptions } from "@/master-data/useLocationOptions";

const INPUT = "px-2.5 py-1.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg text-xs text-[var(--text-primary)] outline-none";
const CELL = "space-y-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]";

function RequestRow({ r, types }: { r: AccountRequest; types: string[] }) {
  const [type, setType] = useState(r.customerType);
  const [name, setName] = useState(r.name);
  const [contactName, setContactName] = useState(r.contactName);
  const [designation, setDesignation] = useState(r.designation);
  const [phone, setPhone] = useState(r.phone);
  const [state, setState] = useState(r.state);
  const [district, setDistrict] = useState(r.district);
  const [pincode, setPincode] = useState(r.pincode);
  const [mode, setMode] = useState<"" | "link" | "reject">("");
  const [q, setQ] = useState(r.name);
  const [linkTarget, setLinkTarget] = useState<{ id: string; name: string } | null>(null);
  const [linkUnits, setLinkUnits] = useState<ClientUnitOption[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { hits } = useClientSearch(mode === "link" ? q : "");
  const locations = useLocationOptions("India", state);
  const stateOptions = mergeStateOptions("India", locations.states, state);
  const districtOptions = mergeDistrictOptions(locations.districts, district);
  const districtOptional = !locations.districtRequired;

  const changeState = (next: string) => {
    setState(next);
    if (next !== state) { setDistrict(""); setPincode(""); }
  };

  const canApprove = !!type
    && name.trim().length >= 2
    && !!contactName.trim()
    && !!designation.trim()
    && phone.replace(/\D/g, "").length >= 10
    && !!state.trim()
    && (districtOptional || !!district.trim());

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e: any) { setErr(e?.message || "Failed"); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-[var(--text-primary)]">{r.name}
          <span className="ml-2 text-[11px] font-normal text-[var(--text-tertiary)]">
            {[r.region || "no region", r.phone, r.pincode, r.district, r.state, r.contactName, r.designation].filter(Boolean).join(" · ")}
          </span>
        </p>
        <span className="text-[11px] text-[var(--text-tertiary)]">by {r.requestedByName || "—"}{r.enquiryLabel ? ` · ${r.enquiryLabel}` : ""}</span>
      </div>
      {mode === "" && (
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className={CELL}>Company
              <input className={`${INPUT} mt-0.5 w-full normal-case`} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className={CELL}>Contact person *
              <input className={`${INPUT} mt-0.5 w-full normal-case`} value={contactName} onChange={(e) => setContactName(e.target.value)} />
            </label>
            <label className={CELL}>Designation *
              <input className={`${INPUT} mt-0.5 w-full normal-case`} value={designation} onChange={(e) => setDesignation(e.target.value)} />
            </label>
            <label className={CELL}>Phone *
              <input className={`${INPUT} mt-0.5 w-full normal-case`} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label className={CELL}>Client type *
              <select className={`${INPUT} mt-0.5 w-full normal-case`} value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">Client type…</option>
                {types.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label className={CELL}>State *
              <select className={`${INPUT} mt-0.5 w-full normal-case`} value={state} onChange={(e) => changeState(e.target.value)}>
                <option value="">{locations.loading ? "Loading states…" : "Select state"}</option>
                {stateOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className={CELL}>District / city {districtOptional ? "(optional)" : "*"}
              <select className={`${INPUT} mt-0.5 w-full normal-case`} value={district} disabled={!state} onChange={(e) => setDistrict(e.target.value)}>
                <option value="">{state ? (locations.loading ? "Loading districts…" : districtOptional ? "Select district (optional)" : "Select district") : "Pick a state first"}</option>
                {districtOptions.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label className={CELL}>Pincode
              <input className={`${INPUT} mt-0.5 w-full normal-case`} inputMode="numeric" maxLength={6} value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
            </label>
          </div>
          {r.payload && (
            <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
              <p><span className="font-semibold">Request payload:</span> {[
                (r.payload.customerTypes ?? []).join(" + "),
                (r.payload.emails ?? []).join(", "),
                r.payload.gstin,
                [r.payload.shippingAddress, r.payload.billingAddress, r.payload.officeAddress, r.payload.factoryAddress].filter(Boolean).join(" | "),
              ].filter(Boolean).join(" · ") || "Contact + location only"}</p>
              {(r.payload.units?.length ?? 0) > 0 && (
                <p className="mt-1"><span className="font-semibold">Units:</span> {(r.payload.units ?? []).map((u) => [u.name, u.district, u.state].filter(Boolean).join(" — ")).join(" | ")}
                  {r.payload.enquiryUnitName ? ` · Enquiry unit: ${r.payload.enquiryUnitName}` : ""}</p>
              )}
              {r.payload.notes && <p className="mt-1 whitespace-pre-line"><span className="font-semibold">Notes:</span> {r.payload.notes}</p>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || !canApprove}
              onClick={() => run(() => approveAccountRequest(r.id, {
                name, contactName, designation, phone, state, district, pincode, customerType: type,
                email: r.payload?.email || r.email,
              }))}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Approve &amp; create</button>
            <button type="button" onClick={() => setMode("link")} className="text-xs font-bold text-brand-indigo">Link to existing</button>
            <button type="button" onClick={() => setMode("reject")} className="text-xs font-bold text-rose-500">Reject</button>
            {!canApprove && <span className="text-[11px] text-amber-600 dark:text-amber-400">Complete contact person, designation, phone, state and district / city before approving.</span>}
          </div>
        </div>
      )}
      {mode === "link" && (
        <div className="space-y-1">
          <input className={`${INPUT} w-full`} value={q} onChange={(e) => { setQ(e.target.value); setLinkTarget(null); setLinkUnits([]); }} placeholder="Search Customer Master…" />
          {!linkTarget && hits.map((h) => (
            <button key={h.id} type="button" disabled={busy} onClick={async () => {
              setLinkTarget({ id: h.id, name: h.name });
              const res = await fetchCustomerUnits(h.id).catch(() => ({ units: [] }));
              const units = res.units ?? [];
              setLinkUnits(units);
              if (units.length <= 1) {
                await run(() => approveAccountRequest(r.id, { linkTo: h.id, unitId: units[0]?.id ?? "" }));
                setMode("");
              }
            }}
              className="block w-full rounded-lg px-2 py-1 text-left text-xs hover:bg-[var(--bg-input)]">
              <b>{h.name}</b> <span className="text-[var(--text-tertiary)]">{[h.district, h.state, h.zone, h.type].filter(Boolean).join(" · ")}</span>
            </button>
          ))}
          {linkTarget && linkUnits.length > 1 && (
            <div className="space-y-1 rounded-lg border border-[var(--border-card)] p-2">
              <p className="text-[11px] font-semibold">Choose the unit / location for this enquiry:</p>
              {linkUnits.map((u) => (
                <button key={u.id} type="button" disabled={busy}
                  onClick={() => run(() => approveAccountRequest(r.id, { linkTo: linkTarget.id, unitId: u.id })).then(() => setMode(""))}
                  className="block w-full rounded-lg px-2 py-1 text-left text-xs hover:bg-[var(--bg-input)]">
                  <b>{u.name}</b> <span className="text-[var(--text-tertiary)]">{[u.district, u.state, u.region].filter(Boolean).join(" · ")}</span>
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={() => { setMode(""); setLinkTarget(null); setLinkUnits([]); }} className="text-xs font-bold text-[var(--text-secondary)]">Back</button>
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

export default function AccountRequestsPanel({ requests, types }: { requests: AccountRequest[]; types: string[] }) {
  if (requests.length === 0) return null;
  return (
    <section className="space-y-2 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4">
      <h3 className="text-sm font-bold text-amber-700 dark:text-amber-300">
        New account requests · {requests.length} waiting
      </h3>
      <p className="text-[11px] text-[var(--text-tertiary)]">
        Raised from new enquiries whose client is not in Customer Master. Review the required contact details, then approve to create the account or link it to an existing one.
      </p>
      {requests.map((r) => <RequestRow key={r.id} r={r} types={types} />)}
    </section>
  );
}
