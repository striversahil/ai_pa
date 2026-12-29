// enquiry-modal/ClientAccountPicker.tsx — every new enquiry names its Customer
// Master account (founder decision 2026-12-08): pick an existing account, or
// raise a new-account request that a team lead of the region / the sales head
// reviews and approves. Agents never create the account directly.
import React, { useEffect, useState } from "react";
import { useClientSearch, useClientTypes } from "@/client-link/hooks";
import { EMPTY_ACCOUNT, type ClientLinkInput, type ClientSearchHit, type NewAccountInput } from "@/client-link/api";
import { COUNTRY_CHOICES } from "@/master-data/countries";
import { findCityLocation, mergeDistrictOptions, mergeStateOptions } from "@/master-data/locations";
import { useLocationOptions, usePincodeLookup } from "@/master-data/useLocationOptions";

const INPUT = "w-full px-3 py-2 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg outline-none focus:border-brand-indigo text-sm text-[var(--text-primary)]";
const LABEL = "block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider";
const REQ = <span className="text-rose-500">*</span>;

interface Props {
  value: ClientLinkInput | null;
  onChange: (v: ClientLinkInput | null) => void;
  error?: string | null;
}

export default function ClientAccountPicker({ value, onChange, error }: Props) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<ClientSearchHit | null>(null);
  const [country, setCountry] = useState("India");
  const { hits, loading } = useClientSearch(picked || (value && "newAccount" in value) ? "" : q);
  const types = useClientTypes();
  const account = value && "newAccount" in value ? value.newAccount : null;
  const locations = useLocationOptions(account ? country : "", account?.state ?? "");
  const stateOptions = mergeStateOptions(country, locations.states, account?.state ?? "");
  const districtOptions = mergeDistrictOptions(locations.districts, account?.district ?? "");
  const districtOptional = locations.cities.length > 0
    && new Set(locations.cities.map((city) => city.regionCode)).size === 1;
  const selectedCity = findCityLocation(locations.cities, account?.district ?? "");
  const autoZone = selectedCity?.zone
    ?? (locations.cities.length > 0 && new Set(locations.cities.map((c) => c.zone)).size === 1 ? locations.cities[0].zone : "");
  const pincodeLookup = usePincodeLookup(account?.pincode ?? "");

  useEffect(() => {
    const hit = pincodeLookup.hit;
    if (!hit || !account) return;
    if ((account.pincode ?? "").replace(/\D/g, "") !== hit.pincode) return;
    setCountry("India");
    onChange({ newAccount: {
      ...account, state: hit.state, district: hit.city, pincode: hit.pincode,
      latitude: String(hit.latitude), longitude: String(hit.longitude),
    } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pincodeLookup.hit]);

  const pick = (hit: ClientSearchHit) => { setPicked(hit); onChange({ customerId: hit.id }); };
  const clear = () => { setPicked(null); onChange(null); };
  const startRequest = () => { setPicked(null); onChange({ newAccount: { ...EMPTY_ACCOUNT, name: q.trim() } }); };
  const setField = (k: keyof NewAccountInput, v: string) => account && onChange({ newAccount: { ...account, [k]: v } });
  const changeCountry = (next: string) => {
    setCountry(next);
    if (account && (account.state || account.district || account.pincode)) {
      onChange({ newAccount: { ...account, state: "", district: "", pincode: "", latitude: "", longitude: "" } });
    }
  };
  const changeState = (next: string) => {
    if (account) onChange({ newAccount: { ...account, state: next, district: "", pincode: "", latitude: "", longitude: "" } });
  };
  const changeDistrict = (next: string) => {
    if (!account) return;
    const city = findCityLocation(locations.cities, next);
    const keepPin = city
      ? (city.pincodes.includes(account.pincode) ? account.pincode : (city.pincodes.length === 1 ? city.pincodes[0] : ""))
      : account.pincode;
    onChange({ newAccount: {
      ...account, district: next, pincode: keepPin,
      latitude: city ? String(city.latitude) : account.latitude,
      longitude: city ? String(city.longitude) : account.longitude,
    } });
  };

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
      ) : account ? (
        <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-amber-700 dark:text-amber-300">New account request — a team lead or the sales head approves it</p>
            <button type="button" onClick={clear} className="shrink-0 text-xs font-bold text-brand-indigo bg-transparent border-0 cursor-pointer">Search instead</button>
          </div>
          <input className={INPUT} placeholder="Company name *" value={account.name} onChange={(e) => setField("name", e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <input className={INPUT} placeholder="Phone (10 digits) *" value={account.phone} onChange={(e) => setField("phone", e.target.value)} />
            <input className={INPUT} placeholder="Contact person *" value={account.contactName} onChange={(e) => setField("contactName", e.target.value)} />
            <input className={INPUT} placeholder="Designation *" value={account.designation} onChange={(e) => setField("designation", e.target.value)} />
            <input className={INPUT} placeholder="Email" value={account.email} onChange={(e) => setField("email", e.target.value)} />
            <select className={INPUT} value={account.customerType} onChange={(e) => setField("customerType", e.target.value)}>
              <option value="">Client type…</option>
              {types.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <select className={INPUT} value={country} onChange={(e) => changeCountry(e.target.value)}>
              {COUNTRY_CHOICES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select className={INPUT} value={account.state} onChange={(e) => changeState(e.target.value)}>
              <option value="">State / province *</option>
              {stateOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select className={INPUT} value={account.district} disabled={!account.state}
              onChange={(e) => changeDistrict(e.target.value)}>
              <option value="">{account.state ? (locations.loading ? "Loading districts…" : districtOptional ? "District / city (optional)" : "District / city *") : "Pick a state first"}</option>
              {districtOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input className={INPUT} inputMode="numeric" maxLength={6} placeholder="Pincode (confirms city)" value={account.pincode}
              onChange={(e) => setField("pincode", e.target.value.replace(/\D/g, "").slice(0, 6))} />
            <input className={INPUT} value={autoZone} disabled readOnly placeholder="Zone auto from state / city" />
          </div>
          <p className="text-[10px] text-[var(--text-tertiary)]">
            {REQ} Company name, contact person, designation, phone and state are required. District / city is required when the state spans multiple regions.
          </p>
          {account.pincode.length === 6 && (pincodeLookup.loading || pincodeLookup.error) && (
            <p className="text-[10px] text-[var(--text-tertiary)]">{pincodeLookup.loading ? "Checking pincode…" : pincodeLookup.error}</p>
          )}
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
          <button type="button" onClick={startRequest} className="text-[11px] font-bold text-brand-indigo bg-transparent border-0 cursor-pointer p-0">
            Client not in Customer Master? Request a new account
          </button>
        </div>
      )}
      {error && <p className="text-[11px] font-semibold text-rose-500">{error}</p>}
    </div>
  );
}
