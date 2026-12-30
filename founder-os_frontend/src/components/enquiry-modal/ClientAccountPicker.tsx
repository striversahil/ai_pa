// enquiry-modal/ClientAccountPicker.tsx — every new enquiry names its Customer
// Master account. Pick an existing account (+ its unit/location when the client
// has units), or open the complete New client popup. Approved users
// (master editors / sales-head / root) create the account directly; everyone
// else submits the full payload as an approval request.
import React, { useEffect, useState } from "react";
import { useClientSearch, useClientTypes } from "@/client-link/hooks";
import {
  fetchClientLinkCapabilities, fetchCustomerUnits, type ClientLinkInput, type ClientSearchHit, type ClientUnitOption, type NewAccountInput,
} from "@/client-link/api";
import CreateCustomerModal from "@/components/master-data/CreateCustomerModal";

const INPUT = "w-full px-3 py-2 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg outline-none focus:border-brand-indigo text-sm text-[var(--text-primary)]";
const LABEL = "block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider";

interface Props {
  value: ClientLinkInput | null;
  onChange: (v: ClientLinkInput | null) => void;
  error?: string | null;
}

export default function ClientAccountPicker({ value, onChange, error }: Props) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<ClientSearchHit | null>(null);
  const [units, setUnits] = useState<ClientUnitOption[]>([]);
  const [unitId, setUnitId] = useState("");
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [canCreate, setCanCreate] = useState(false);
  const { hits, loading } = useClientSearch(picked || (value && "newAccount" in value) ? "" : q);
  const types = useClientTypes();
  const account = value && "newAccount" in value ? value.newAccount : null;

  useEffect(() => {
    let alive = true;
    fetchClientLinkCapabilities()
      .then((caps) => { if (alive) setCanCreate(!!caps.canCreate); })
      .catch(() => { if (alive) setCanCreate(false); });
    return () => { alive = false; };
  }, []);

  const pick = (hit: ClientSearchHit) => {
    setPicked(hit);
    setUnits([]);
    setUnitId("");
    onChange({ customerId: hit.id, unitId: "" });
    setUnitsLoading(true);
    fetchCustomerUnits(hit.id)
      .then((res) => {
        const list = res.units ?? [];
        setUnits(list);
        const sole = list.length === 1 ? list[0].id : "";
        setUnitId(sole);
        onChange({ customerId: hit.id, unitId: sole });
      })
      .catch(() => { setUnits([]); })
      .finally(() => setUnitsLoading(false));
  };
  const clear = () => { setPicked(null); setUnits([]); setUnitId(""); onChange(null); };
  const chooseUnit = (next: string) => {
    setUnitId(next);
    if (picked) onChange({ customerId: picked.id, unitId: next });
  };
  const startNew = () => { setPicked(null); setUnits([]); setUnitId(""); setShowNew(true); };
  const submitNew = (payload: NewAccountInput) => {
    onChange({ newAccount: payload });
    setShowNew(false);
  };

  return (
    <div className="space-y-1.5">
      <label className={LABEL}>Client account (Customer Master) <span className="text-rose-500">*</span></label>

      {picked && value && "customerId" in value ? (
        <div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{picked.name}</p>
              <p className="truncate text-[11px] text-[var(--text-tertiary)]">{[picked.district, picked.state, picked.zone, picked.type].filter(Boolean).join(" · ")}</p>
            </div>
            <button type="button" onClick={clear} className="shrink-0 text-xs font-bold text-brand-indigo bg-transparent border-0 cursor-pointer">Change</button>
          </div>
          {unitsLoading && <p className="text-[10px] text-[var(--text-tertiary)]">Loading units…</p>}
          {!unitsLoading && units.length > 0 && (
            <div>
              <select className={INPUT} value={unitId} onChange={(e) => chooseUnit(e.target.value)} aria-label="Unit / location">
                <option value="">{units.length === 1 ? "Select unit / location" : "Choose unit / location *"}</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {[u.name, u.district, u.state, u.region].filter(Boolean).join(" — ")}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-[var(--text-tertiary)]">
                Each unit has its own geography and sales region — choose the location this enquiry is for.
              </p>
            </div>
          )}
        </div>
      ) : account ? (
        <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
              {canCreate ? "New client — will be created directly" : "New account request — a team lead or the sales head approves it"}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" onClick={() => setShowNew(true)} className="text-xs font-bold text-brand-indigo bg-transparent border-0 cursor-pointer">Edit</button>
              <button type="button" onClick={clear} className="text-xs font-bold text-brand-indigo bg-transparent border-0 cursor-pointer">Search instead</button>
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
            <p className="font-semibold text-[var(--text-primary)]">{account.name || "New client"}</p>
            <p>{[account.contactName, account.designation, account.phone, account.email].filter(Boolean).join(" · ")}</p>
            <p>{[account.state, account.district, account.pincode, account.customerType].filter(Boolean).join(" · ")}</p>
            {(account.units?.length ?? 0) > 0 && (
              <p className="mt-1">Units: {(account.units ?? []).map((u) => [u.name, u.district, u.state].filter(Boolean).join(" — ")).join(" | ")}
                {account.enquiryUnitName ? ` · Enquiry unit: ${account.enquiryUnitName}` : ""}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          <input className={INPUT} placeholder="Search client name or phone…" value={q} onChange={(e) => setQ(e.target.value)} />
          {q.trim().length >= 2 && (
            <div className="max-h-56 overflow-y-auto rounded-lg border border-[var(--border-card)] divide-y divide-[var(--border-card)]">
              {loading && hits.length === 0 && <p className="px-3 py-2 text-[11px] text-[var(--text-tertiary)]">Searching…</p>}
              {!loading && hits.length === 0 && <p className="px-3 py-2 text-[11px] text-[var(--text-tertiary)]">No client matches “{q.trim()}”.</p>}
              {hits.map((h) => (
                <button type="button" key={h.id} onClick={() => pick(h)}
                  className="block w-full text-left px-3 py-2 hover:bg-[var(--bg-input)] bg-transparent border-0 cursor-pointer">
                  <span className="block text-sm font-semibold text-[var(--text-primary)] truncate">{h.name}</span>
                  <span className="block text-[11px] text-[var(--text-tertiary)] truncate">
                    {[h.district, h.state, h.zone, h.type, h.phoneTail ? `…${h.phoneTail}` : ""].filter(Boolean).join(" · ")}
                  </span>
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={startNew} className="text-[11px] font-bold text-brand-indigo bg-transparent border-0 cursor-pointer p-0">
            Client not in Customer Master? {canCreate ? "Add new client" : "Request a new account"}
          </button>
        </div>
      )}
      {error && <p className="text-[11px] font-semibold text-rose-500">{error}</p>}
      {picked && !unitId && units.length > 1 && (
        <p className="text-[11px] font-semibold text-amber-600">Choose which unit / location this enquiry is for.</p>
      )}
      {showNew && (
        <CreateCustomerModal
          open
          onClose={() => setShowNew(false)}
          onSubmitPayload={submitNew}
          typeOptions={types}
          initialCompanyName={q.trim()}
          submitLabel={canCreate ? "Create client" : "Submit for approval"}
          subtitle={canCreate
            ? "This client will be created directly and linked to the enquiry."
            : "This complete request goes to a team lead / the sales head for approval."}
        />
      )}
    </div>
  );
}
