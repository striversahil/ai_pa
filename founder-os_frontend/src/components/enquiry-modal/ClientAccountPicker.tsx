// enquiry-modal/ClientAccountPicker.tsx — every new enquiry names its Customer
// Master account: pick an existing account, or open the complete New client
// popup (same CreateCustomerModal as Customer Master) and record the client
// immediately. The created account becomes the enquiry's linked customer.
import React, { useState } from "react";
import { useClientSearch, useClientTypes } from "@/client-link/hooks";
import type { ClientLinkInput, ClientSearchHit } from "@/client-link/api";
import { clientHitFromCustomer } from "@/client-link/customer-hit";
import CreateCustomerModal from "@/components/master-data/CreateCustomerModal";
import type { MasterCustomerDetail } from "@/master-data/types";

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
  const [showCreate, setShowCreate] = useState(false);
  const { hits, loading } = useClientSearch(picked || value ? "" : q);
  const types = useClientTypes();
  const selectedId = value && "customerId" in value ? value.customerId : "";

  const pick = (hit: ClientSearchHit) => { setPicked(hit); onChange({ customerId: hit.id }); };
  const clear = () => { setPicked(null); onChange(null); };
  const startCreate = () => {
    setPicked(null);
    setShowCreate(true);
  };
  const created = (customer: MasterCustomerDetail) => {
    const hit = clientHitFromCustomer(customer);
    setPicked(hit);
    onChange({ customerId: hit.id });
    setShowCreate(false);
  };
  const typed = q.trim();
  const looksLikePhone = /^\+?[\d\s-]{6,}$/.test(typed);
  const initialCompanyName = typed && !looksLikePhone ? typed : "";
  const initialPhone = looksLikePhone ? typed : "";

  return (
    <div className="space-y-1.5">
      <label className={LABEL}>Client account (Customer Master) <span className="text-rose-500">*</span></label>

      {picked && value && "customerId" in value ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{picked.name}</p>
            <p className="truncate text-[11px] text-[var(--text-tertiary)]">{[picked.district, picked.state, picked.zone, picked.type].filter(Boolean).join(" · ")}</p>
          </div>
          <button type="button" onClick={clear} className="shrink-0 text-xs font-bold text-brand-indigo bg-transparent border-0 cursor-pointer">Change</button>
        </div>
      ) : value && "customerId" in value && selectedId ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 px-3 py-2">
          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{selectedId}</p>
          <button type="button" onClick={clear} className="shrink-0 text-xs font-bold text-brand-indigo bg-transparent border-0 cursor-pointer">Change</button>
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
          <button type="button" onClick={startCreate} className="text-[11px] font-bold text-brand-indigo bg-transparent border-0 cursor-pointer p-0">
            Client not in Customer Master? Create new client
          </button>
        </div>
      )}

      {showCreate ? (
        <CreateCustomerModal
          open
          onClose={() => setShowCreate(false)}
          onCreated={created}
          typeOptions={types}
          initialCompanyName={initialCompanyName}
          initialPhone={initialPhone}
        />
      ) : null}
      {error && <p className="text-[11px] font-semibold text-rose-500">{error}</p>}
    </div>
  );
}
