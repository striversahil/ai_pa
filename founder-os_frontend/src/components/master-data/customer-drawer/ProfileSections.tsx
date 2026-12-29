"use client";

// ProfileSections — the reference half of the record: all four addresses (with
// the equality-derived same-as convenience) and the location/tax block. These
// sit below the telecaller's contact, history, notes and call context so low-
// frequency profile data never pushes the conversation out of view.
import { useEffect, useState, type ReactNode } from "react";
import { Compass, MapPin, ReceiptText } from "lucide-react";
import type { MasterCustomer, MasterCustomerDetail } from "@/master-data/types";
import { Field, ReadOnlyValue, inputClass } from "../ui";
import { COUNTRY_CHOICES } from "@/master-data/countries";
import { findCityLocation, mergeDistrictOptions, mergeStateOptions } from "@/master-data/locations";
import { useLocationOptions } from "@/master-data/useLocationOptions";
import SectionCard from "./SectionCard";
import type { Draft } from "./types";
import {
  ADDRESS_FIELDS, ADDRESS_KEYS, ADDRESS_LABELS,
  deriveAddressLinks, type AddressKey,
} from "./addresses";

type Shown = MasterCustomer & Partial<MasterCustomerDetail>;
type Props = {
  shown: Shown;
  draft: Draft | null;
  editing: boolean;
  set: (key: keyof Draft, value: unknown) => void;
  canManage: boolean;
};

/** Read-only grey field — the extract owns pincode and coordinates, the
 *  editor never types them (founder decision 2026-12-11). */
const LOCKED =
  "w-full cursor-not-allowed rounded-lg border border-zinc-200 bg-zinc-100 px-3 py-2 text-[13px] text-zinc-500 outline-none dark:border-zinc-800 dark:bg-zinc-800/70 dark:text-zinc-400";

function RO({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{label}</p>
      <ReadOnlyValue>{children}</ReadOnlyValue>
    </div>
  );
}

export function AddressesSection({ shown, draft, editing, onlyShippingBilling = false, set }: Props & { onlyShippingBilling?: boolean }) {
  const [links, setLinks] = useState<Partial<Record<AddressKey, AddressKey>>>({});
  const editableKeys = onlyShippingBilling ? (["shipping", "billing"] as AddressKey[]) : ADDRESS_KEYS;

  useEffect(() => {
    if (!editing || !draft) { setLinks({}); return; }
    const values = Object.fromEntries(ADDRESS_KEYS.map((key) => [key, draft[ADDRESS_FIELDS[key]] ?? ""])) as Record<AddressKey, string>;
    setLinks(deriveAddressLinks(values));
  }, [editing, shown.id]);

  const addressValues = Object.fromEntries(
    ADDRESS_KEYS.map((key) => [key, draft?.[ADDRESS_FIELDS[key]] ?? ""]),
  ) as Record<AddressKey, string>;

  const changeAddress = (key: AddressKey, value: string) => {
    set(ADDRESS_FIELDS[key], value);
    const affected: AddressKey[] = [];
    const queue = [key];
    while (queue.length > 0) {
      const source = queue.shift() as AddressKey;
      for (const target of ADDRESS_KEYS) {
        if (links[target] === source && !affected.includes(target)) {
          affected.push(target);
          queue.push(target);
        }
      }
    }
    for (const target of affected) set(ADDRESS_FIELDS[target], value);
  };

  const linkAddress = (target: AddressKey, source: AddressKey | "") => {
    const next = { ...links };
    if (!source) delete next[target];
    else next[target] = source;
    setLinks(next);
    if (!source) return;
    // Copy immediately, and follow the new link chain so a target that is
    // itself the source of another card keeps the whole group identical.
    const value = addressValues[source];
    const affected: AddressKey[] = [target];
    const queue: AddressKey[] = [target];
    while (queue.length > 0) {
      const current = queue.shift() as AddressKey;
      for (const other of ADDRESS_KEYS) {
        if (next[other] === current && !affected.includes(other)) {
          affected.push(other);
          queue.push(other);
        }
      }
    }
    for (const key of affected) set(ADDRESS_FIELDS[key], value);
  };

  return (
    <SectionCard icon={MapPin} title="Addresses" hint={editing ? (onlyShippingBilling ? "Billing + shipping only — editable from the sales dashboard" : "All four addresses — use same-as instead of retyping") : "Shipping, billing, office and factory"}>
      {editing && draft ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {editableKeys.map((key) => (
            <div key={key} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">{ADDRESS_LABELS[key]}</p>
                <select
                  value={links[key] ?? ""}
                  onChange={(e) => linkAddress(key, e.target.value as AddressKey | "")}
                  className="max-w-[142px] rounded-md border border-zinc-200 bg-white px-1.5 py-1 text-[10px] font-semibold text-zinc-600 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300"
                  aria-label={`${ADDRESS_LABELS[key]} same as`}
                >
                  <option value="">Independent</option>
                  {editableKeys.filter((other) => other !== key).map((other) => (
                    <option key={other} value={other}>Same as {ADDRESS_LABELS[other].replace(" address", "")}</option>
                  ))}
                </select>
              </div>
              <textarea
                rows={3}
                className={inputClass}
                value={addressValues[key]}
                disabled={!!links[key]}
                onChange={(e) => changeAddress(key, e.target.value)}
                placeholder="Not in the extract"
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {ADDRESS_KEYS.map((key) => {
            const value = shown[ADDRESS_FIELDS[key]];
            return (
              <div key={key} className="rounded-xl border border-zinc-200/80 bg-zinc-50/40 p-3 dark:border-zinc-800 dark:bg-zinc-900/30">
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  <MapPin className="h-3 w-3" /> {ADDRESS_LABELS[key].replace(" address", "")}
                </p>
                <p className="mt-1.5 whitespace-pre-line break-words text-[12px] leading-relaxed text-zinc-800 dark:text-zinc-200">
                  {value || <span className="text-zinc-400 dark:text-zinc-500">Not on file</span>}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}

export function LocationTaxSection({ shown, draft, editing, set, canManage }: Props) {
  // State and city are pickers over the live book; pincode/coordinates stay
  // exactly as the extract recorded them (read-only grey).
  const locations = useLocationOptions(draft?.country ?? "", draft?.state ?? "");
  const stateOptions = mergeStateOptions(draft?.country ?? "", locations.states, draft?.state ?? "");
  const districtOptions = mergeDistrictOptions(locations.districts, draft?.district ?? "");
  const selectedCity = findCityLocation(locations.cities, draft?.district ?? "");
  const autoZone = selectedCity?.zone
    ?? (locations.cities.length > 0 && new Set(locations.cities.map((c) => c.zone)).size === 1 ? locations.cities[0].zone : "");
  const changeCountry = (country: string) => {
    if (!draft || country === draft.country) return;
    set("country", country);
    // A state/city belongs to one country — never keep the old pair.
    set("state", "");
    set("district", "");
  };
  const changeState = (state: string) => {
    if (!draft || state === draft.state) return;
    set("state", state);
    set("district", "");
  };
  return (
    <SectionCard icon={Compass} title="Location & tax" hint="Country, state and district are manager-only; pincode and coordinates are read-only">
      {editing && draft ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Country" hint={canManage ? undefined : "Sales-head / root only"}>
            <select className={inputClass} value={draft.country} disabled={!canManage} onChange={(e) => changeCountry(e.target.value)}>
              <option value="">Select country</option>
              {COUNTRY_CHOICES.map((country) => <option key={country} value={country}>{country}</option>)}
              {draft.country && !COUNTRY_CHOICES.includes(draft.country) && <option value={draft.country}>{draft.country}</option>}
            </select>
          </Field>
          <Field label="State / province" hint={!canManage ? "Sales-head / root only" : !draft.country ? "Pick a country first" : undefined}>
            <select className={inputClass} value={draft.state} disabled={!canManage || !draft.country} onChange={(e) => changeState(e.target.value)}>
              <option value="">{draft.country ? "Select state" : "Pick a country first"}</option>
              {stateOptions.map((state) => <option key={state} value={state}>{state}</option>)}
            </select>
          </Field>
          <Field label="District" hint={!draft.state ? "Pick a state first" : canManage ? undefined : "Sales-head / root only"}>
            <select className={inputClass} value={draft.district} disabled={!draft.state || !canManage} onChange={(e) => set("district", e.target.value)}>
              <option value="">{draft.state ? (locations.loading ? "Loading districts…" : "Select district") : "Pick a state first"}</option>
              {districtOptions.map((district) => <option key={district} value={district}>{district}</option>)}
            </select>
          </Field>
          <Field label="Zone" hint="Auto from state / district">
            <input className={LOCKED} value={autoZone} disabled readOnly placeholder="Select state / district" />
          </Field>
          <Field label="Pincode" hint="Read-only — from the extract"><input className={LOCKED} value={draft.pincode} disabled readOnly /></Field>
          <Field label="Latitude" hint="Read-only — from the extract"><input className={LOCKED} value={draft.latitude} disabled readOnly /></Field>
          <Field label="Longitude" hint="Read-only — from the extract"><input className={LOCKED} value={draft.longitude} disabled readOnly /></Field>
          <Field label="GSTIN" className="sm:col-span-2"><input className={inputClass} value={draft.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} /></Field>
        </div>
      ) : (
        <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
          <RO label="Zone">{[shown.zone].filter(Boolean).join(" · ")}</RO>
          <RO label="Country / state">{[shown.country, shown.state].filter(Boolean).join(" · ")}</RO>
          <RO label="District / pincode">{[shown.district, shown.pincode].filter(Boolean).join(" · ")}</RO>
          <RO label="Latitude / longitude">{[shown.latitude, shown.longitude].filter(Boolean).join(" , ")}</RO>
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <ReceiptText className="h-3 w-3" /> GSTIN
            </p>
            <p className="mt-0.5 break-all font-mono text-[12px] font-semibold tracking-tight text-zinc-800 dark:text-zinc-200">
              {shown.gstin || "Not on file"}
            </p>
          </div>
        </div>
      )}
    </SectionCard>
  );
}