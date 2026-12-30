"use client";

// UnitEditorModal — create/edit one Customer Master unit/location.
// Geography + region are unit-owned (required, no company fallback region);
// contacts, GSTIN, addresses, notes and additional information are explicit
// overrides (toggle off = inherit company default).
import { useEffect, useState } from "react";
import type { CustomerSectionDef, CustomerUnit, CustomerUnitInput, MasterCustomerDetail } from "@/master-data/types";
import { createCustomerUnit, updateCustomerUnit } from "@/master-data/api";
import { COUNTRY_CHOICES } from "@/master-data/countries";
import { findCityLocation, mergeDistrictOptions, mergeStateOptions } from "@/master-data/locations";
import { useLocationOptions, usePincodeLookup } from "@/master-data/useLocationOptions";
import { Modal, PrimaryButton, GhostButton, Field, inputClass } from "./ui";
import ExtraFields from "./customer-drawer/ExtraFields";

const splitList = (value: string): string[] =>
  value.split(/[,;\n]/).map((part) => part.trim()).filter(Boolean);

export default function UnitEditorModal({
  open, customer, unit, extraSections, onClose, onSaved,
}: {
  open: boolean;
  customer: MasterCustomerDetail;
  unit: CustomerUnit | null;
  extraSections: CustomerSectionDef[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [country, setCountry] = useState("India");
  const [state, setState] = useState("");
  const [district, setDistrict] = useState("");
  const [pincode, setPincode] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [overrideContact, setOverrideContact] = useState(false);
  const [contactPerson, setContactPerson] = useState("");
  const [designation, setDesignation] = useState("");
  const [phones, setPhones] = useState("");
  const [emails, setEmails] = useState("");
  const [gstin, setGstin] = useState("");
  const [overrideAddresses, setOverrideAddresses] = useState(false);
  const [shippingAddress, setShippingAddress] = useState("");
  const [billingAddress, setBillingAddress] = useState("");
  const [officeAddress, setOfficeAddress] = useState("");
  const [factoryAddress, setFactoryAddress] = useState("");
  const [overrideNotes, setOverrideNotes] = useState(false);
  const [notes, setNotes] = useState("");
  const [overrideExtra, setOverrideExtra] = useState(false);
  const [extra, setExtra] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locations = useLocationOptions(country, state);
  const stateOptions = mergeStateOptions(country, locations.states, state);
  const districtOptions = mergeDistrictOptions(locations.districts, district);
  const districtOptional = !locations.districtRequired;
  const selectedCity = findCityLocation(locations.cities, district);
  const autoZone = selectedCity?.zone
    ?? (locations.cities.length > 0 && new Set(locations.cities.map((c) => c.zone)).size === 1 ? locations.cities[0].zone : "");
  const pinLookup = usePincodeLookup(pincode);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const o = unit?.overrides;
    setName(unit?.name ?? "");
    setCountry(unit?.country || customer.country || "India");
    setState(unit?.state ?? "");
    setDistrict(unit?.district ?? "");
    setPincode(unit?.pincode ?? "");
    setLatitude(unit?.latitude ?? "");
    setLongitude(unit?.longitude ?? "");
    setOverrideContact(!!o && (o.contactPerson !== null || o.designation !== null || o.phones !== null || o.emails !== null || o.gstin !== null));
    setContactPerson(o?.contactPerson ?? customer.contact ?? "");
    setDesignation(o?.designation ?? customer.designation ?? "");
    setPhones((o?.phones ?? customer.phones ?? []).join(", "));
    setEmails((o?.emails ?? customer.emails ?? []).join(", "));
    setGstin(o?.gstin ?? customer.gstin ?? "");
    setOverrideAddresses(!!o && (o.shippingAddress !== null || o.billingAddress !== null || o.officeAddress !== null || o.factoryAddress !== null));
    setShippingAddress(o?.shippingAddress ?? customer.shippingAddress ?? "");
    setBillingAddress(o?.billingAddress ?? customer.billingAddress ?? "");
    setOfficeAddress(o?.officeAddress ?? customer.officeAddress ?? "");
    setFactoryAddress(o?.factoryAddress ?? customer.factoryAddress ?? "");
    setOverrideNotes(!!o && o.notes !== null);
    setNotes(o?.notes ?? customer.notes ?? "");
    setOverrideExtra(!!o && o.extra !== null);
    setExtra(o?.extra ?? customer.extra ?? {});
  }, [open, unit, customer]);

  useEffect(() => {
    const hit = pinLookup.hit;
    if (!hit || hit.pincode !== pincode.replace(/\D/g, "")) return;
    setCountry("India");
    setState(hit.state);
    setDistrict(hit.city);
    setLatitude(String(hit.latitude));
    setLongitude(String(hit.longitude));
  }, [pinLookup.hit]);

  const changeCountry = (next: string) => {
    setCountry(next);
    if (next !== country) { setState(""); setDistrict(""); setPincode(""); setLatitude(""); setLongitude(""); }
  };
  const changeState = (next: string) => {
    setState(next);
    if (next !== state) { setDistrict(""); setPincode(""); setLatitude(""); setLongitude(""); }
  };
  const changeDistrict = (next: string) => {
    setDistrict(next);
    const city = findCityLocation(locations.cities, next);
    if (city) {
      if (!city.pincodes.includes(pincode) && city.pincodes.length === 1) setPincode(city.pincodes[0]);
      setLatitude(String(city.latitude));
      setLongitude(String(city.longitude));
    }
  };

  const save = async () => {
    if (busy) return;
    if (!name.trim()) { setError("Unit name is required."); return; }
    if (!state.trim()) { setError("State / province is required for the unit."); return; }
    if (!districtOptional && !district.trim()) { setError("District / city is required for this state."); return; }
    setBusy(true); setError(null);
    const o = unit?.overrides;
    const input: CustomerUnitInput = {
      name: name.trim(), country, state, district, pincode, latitude, longitude,
      contactPerson: overrideContact ? contactPerson.trim() : null,
      designation: overrideContact ? designation.trim() : null,
      phones: overrideContact ? splitList(phones) : null,
      emails: overrideContact ? splitList(emails) : null,
      gstin: overrideContact ? gstin.trim() : null,
      secondaryContacts: o?.secondaryContacts ?? null,
      shippingAddress: overrideAddresses ? shippingAddress.trim() : null,
      billingAddress: overrideAddresses ? billingAddress.trim() : null,
      officeAddress: overrideAddresses ? officeAddress.trim() : null,
      factoryAddress: overrideAddresses ? factoryAddress.trim() : null,
      notes: overrideNotes ? notes.trim() : null,
      extra: overrideExtra ? extra : null,
    };
    try {
      if (unit) await updateCustomerUnit(customer.id, unit.id, input);
      else await createCustomerUnit(customer.id, input);
      onSaved();
      onClose();
    } catch (e: any) {
      setError(e?.message || "Could not save the unit");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      title={unit ? "Edit unit / location" : "Add unit / location"}
      subtitle="Each unit owns its geography and sales region. Other details inherit the company defaults unless overridden."
      wide
      dismissable={!busy}
      footer={
        <div className="flex items-center justify-end gap-2">
          <GhostButton onClick={onClose} disabled={busy}>Cancel</GhostButton>
          <PrimaryButton onClick={() => void save()} disabled={busy}>{busy ? "Saving…" : "Save unit"}</PrimaryButton>
        </div>
      }
    >
      <div className="space-y-4">
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Unit name *" className="sm:col-span-2">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hyderabad Plant" maxLength={120} />
          </Field>
          <Field label="Country">
            <select className={inputClass} value={country} onChange={(e) => changeCountry(e.target.value)}>
              {COUNTRY_CHOICES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="State / province *">
            <select className={inputClass} value={state} disabled={!country} onChange={(e) => changeState(e.target.value)}>
              <option value="">{country ? "Select state" : "Pick a country first"}</option>
              {stateOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field label={`District / city${districtOptional ? " (optional)" : " *"}`}>
            <select className={inputClass} value={district} disabled={!state} onChange={(e) => changeDistrict(e.target.value)}>
              <option value="">{state ? (locations.loading ? "Loading districts…" : "Select district") : "Pick a state first"}</option>
              {districtOptions.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </Field>
          <Field label="Pincode">
            <input className={inputClass} inputMode="numeric" maxLength={6} value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit pincode" />
          </Field>
          <Field label="Zone (auto)"><input className={inputClass} value={autoZone} disabled readOnly /></Field>
          <Field label="Region (auto)"><input className={inputClass} value={unit?.region || "Derived from unit location"} disabled readOnly /></Field>
        </div>

        <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            <input type="checkbox" checked={overrideContact} onChange={(e) => setOverrideContact(e.target.checked)} className="h-3.5 w-3.5 accent-indigo-600" />
            Customize contact &amp; tax for this unit
          </label>
          {overrideContact && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Contact person"><input className={inputClass} value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} /></Field>
              <Field label="Designation"><input className={inputClass} value={designation} onChange={(e) => setDesignation(e.target.value)} /></Field>
              <Field label="Phones"><input className={inputClass} value={phones} onChange={(e) => setPhones(e.target.value)} placeholder="Comma separated" /></Field>
              <Field label="Emails"><input className={inputClass} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="Comma separated" /></Field>
              <Field label="GSTIN" className="sm:col-span-2"><input className={`${inputClass} uppercase`} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} /></Field>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            <input type="checkbox" checked={overrideAddresses} onChange={(e) => setOverrideAddresses(e.target.checked)} className="h-3.5 w-3.5 accent-indigo-600" />
            Customize addresses for this unit
          </label>
          {overrideAddresses && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Shipping"><textarea className={inputClass} rows={2} value={shippingAddress} onChange={(e) => setShippingAddress(e.target.value)} /></Field>
              <Field label="Billing"><textarea className={inputClass} rows={2} value={billingAddress} onChange={(e) => setBillingAddress(e.target.value)} /></Field>
              <Field label="Office"><textarea className={inputClass} rows={2} value={officeAddress} onChange={(e) => setOfficeAddress(e.target.value)} /></Field>
              <Field label="Factory"><textarea className={inputClass} rows={2} value={factoryAddress} onChange={(e) => setFactoryAddress(e.target.value)} /></Field>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            <input type="checkbox" checked={overrideNotes} onChange={(e) => setOverrideNotes(e.target.checked)} className="h-3.5 w-3.5 accent-indigo-600" />
            Customize notes for this unit
          </label>
          {overrideNotes && <textarea className={`${inputClass} mt-2`} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />}
        </div>

        {extraSections.length > 0 && (
          <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
            <label className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
              <input type="checkbox" checked={overrideExtra} onChange={(e) => setOverrideExtra(e.target.checked)} className="h-3.5 w-3.5 accent-indigo-600" />
              Customize industry details for this unit
            </label>
            {overrideExtra && <div className="mt-3"><ExtraFields sections={extraSections} values={extra} onChange={setExtra} /></div>}
          </div>
        )}
      </div>
    </Modal>
  );
}
