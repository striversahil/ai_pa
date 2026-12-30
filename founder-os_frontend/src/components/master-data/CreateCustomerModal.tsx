"use client";

// CreateCustomerModal — the complete "New client" form used beside Import JSON
// and inside the new-enquiry client picker (the same form, no inline copy).
// It posts to the one create endpoint, then the parent selects/opens the new id.
import { useEffect, useState } from "react";
import { AlertCircle, Building2, Check, Loader2, Plus } from "lucide-react";
import { Modal } from "./ui";
import { createMasterCustomer, getTypeBases } from "@/master-data/api";
import { COUNTRY_CHOICES } from "@/master-data/countries";
import { findCityLocation, mergeDistrictOptions, mergeStateOptions } from "@/master-data/locations";
import { useLocationOptions, usePincodeLookup } from "@/master-data/useLocationOptions";
import type { CreateCustomerInput, CustomerUnitInput, MasterCustomerDetail } from "@/master-data/types";
import type { NewAccountInput } from "@/client-link/api";
import UnitDraftRow from "./UnitDraftRow";

const FIELD = "h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const FIELD_LOCKED = "h-10 w-full cursor-not-allowed rounded-xl border border-zinc-200 bg-zinc-100 px-3 text-sm text-zinc-500 outline-none dark:border-zinc-800 dark:bg-zinc-800/70 dark:text-zinc-400";
const AREA = "h-20 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const LABEL = "mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-500 dark:text-zinc-400";
const LABEL_TIGHT = "block text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-500 dark:text-zinc-400";

function splitList(value: string): string[] {
  return value.split(/[,;\n]/).map((part) => part.trim()).filter(Boolean);
}

export function CreateCustomerModal({
  open, onClose, onCreated, typeOptions, initialCompanyName = "", initialPhone = "",
  onSubmitPayload, submitLabel = "Create client", subtitle,
}: {
  open: boolean;
  onClose: () => void;
  onCreated?: (customer: MasterCustomerDetail) => void;
  /** Enquiry popup mode: hand the complete payload to the parent instead of
   *  creating here (the server creates directly for approved users or stores
   *  an approval request for everyone else). */
  onSubmitPayload?: (payload: NewAccountInput) => void;
  submitLabel?: string;
  subtitle?: string;
  typeOptions: string[];
  /** Optional prefill from the enquiry client search (complete form still editable). */
  initialCompanyName?: string;
  initialPhone?: string;
}) {
  const [form, setForm] = useState({
    companyName: "", contactPerson: "", designation: "", phone: "", email: "",
    country: "", state: "", district: "", pincode: "", latitude: "", longitude: "", gstin: "",
    shippingAddress: "", billingAddress: "", officeAddress: "", factoryAddress: "", notes: "",
  });
  const [types, setTypes] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState("Active");
  const [units, setUnits] = useState<CustomerUnitInput[]>([]);
  const [enquiryUnitName, setEnquiryUnitName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    const fallback = typeOptions.filter(Boolean);
    setTypes(fallback);
    let cancelled = false;
    getTypeBases()
      .then((rows) => {
        if (cancelled) return;
        const next = rows.map((row) => row.base).filter(Boolean);
        if (next.length) setTypes(next);
      })
      .catch(() => { /* the summary's type list is a safe fallback */ });
    return () => { cancelled = true; };
    // Intentionally once per opening, not on every summary refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setForm({
      companyName: initialCompanyName, contactPerson: "", designation: "", phone: initialPhone, email: "",
      country: "", state: "", district: "", pincode: "", latitude: "", longitude: "", gstin: "",
      shippingAddress: "", billingAddress: "", officeAddress: "", factoryAddress: "", notes: "",
    });
    setSelected([]);
    setStatus("Active");
    setUnits([]);
    setEnquiryUnitName("");
    setBusy(false);
  }, [open, initialCompanyName, initialPhone]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  // State and city are selection fields: the India geography catalog + live
  // book are the vocabulary (one cached read per country/state).
  const locations = useLocationOptions(form.country, form.state);
  const districtOptional = !locations.districtRequired;
  const stateOptions = mergeStateOptions(form.country, locations.states, form.state);
  const districtOptions = mergeDistrictOptions(locations.districts, form.district);
  const selectedCity = findCityLocation(locations.cities, form.district);
  const autoZone = selectedCity?.zone
    ?? (locations.cities.length > 0 && new Set(locations.cities.map((c) => c.zone)).size === 1 ? locations.cities[0].zone : "");
  const pincodeLookup = usePincodeLookup(form.pincode);
  useEffect(() => {
    const hit = pincodeLookup.hit;
    if (!hit) return;
    setForm((current) => current.pincode.replace(/\D/g, "") === hit.pincode
      ? {
          ...current, country: "India", state: hit.state, district: hit.city, pincode: hit.pincode,
          latitude: String(hit.latitude), longitude: String(hit.longitude),
        }
      : current);
  }, [pincodeLookup.hit]);
  const changeCountry = (country: string) => setForm((current) => ({
    ...current,
    country,
    state: country === current.country ? current.state : "",
    district: country === current.country ? current.district : "",
    pincode: country === current.country ? current.pincode : "",
    latitude: country === current.country ? current.latitude : "",
    longitude: country === current.country ? current.longitude : "",
  }));
  const changeState = (state: string) => setForm((current) => ({
    ...current,
    state,
    district: state === current.state ? current.district : "",
    pincode: state === current.state ? current.pincode : "",
    latitude: state === current.state ? current.latitude : "",
    longitude: state === current.state ? current.longitude : "",
  }));
  const changeDistrict = (district: string) => setForm((current) => {
    const city = findCityLocation(locations.cities, district);
    const keepPin = city
      ? (city.pincodes.includes(current.pincode) ? current.pincode : (city.pincodes.length === 1 ? city.pincodes[0] : ""))
      : current.pincode;
    return {
      ...current, district, pincode: keepPin,
      latitude: city ? String(city.latitude) : current.latitude,
      longitude: city ? String(city.longitude) : current.longitude,
    };
  });
  const toggleType = (type: string) => {
    setSelected((current) => current.includes(type) ? current.filter((item) => item !== type) : [...current, type]);
    setError("");
  };

  // The enquiry form wraps its children in its own <form>; a portaled modal
  // still bubbles React submit events up the component tree. Keep this submit here.
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    if (!form.companyName.trim()) { setError("Company name is required."); return; }
    if (!form.contactPerson.trim()) { setError("Contact person is required."); return; }
    if (!form.designation.trim()) { setError("Designation is required."); return; }
    if (splitList(form.phone).join("").replace(/\D/g, "").length < 10) { setError("Enter a valid 10-digit phone number."); return; }
    if (!form.state.trim()) { setError("State is required."); return; }
    if (form.state.trim() && !districtOptional && !form.district.trim()) {
      setError("District / city is required for this state."); return;
    }
    if (selected.length === 0) { setError("Choose at least one client type."); return; }
    for (const unit of units) {
      if (!String(unit.name ?? "").trim()) { setError("Every unit needs a name."); return; }
      if (!String(unit.state ?? "").trim()) { setError(`Unit "${unit.name}" needs a state / province.`); return; }
    }
    if (units.length > 1 && !enquiryUnitName) { setError("Choose which unit this enquiry is for."); return; }
    setBusy(true);
    setError("");
    const cleanUnits = units.map((u) => ({
      ...u, name: String(u.name ?? "").trim(),
      country: u.country || "India", state: String(u.state ?? "").trim(),
      district: String(u.district ?? "").trim(), pincode: String(u.pincode ?? "").trim(),
    }));
    try {
      if (onSubmitPayload) {
        onSubmitPayload({
          name: form.companyName.trim(), contactName: form.contactPerson,
          designation: form.designation, phone: form.phone, phones: splitList(form.phone),
          email: form.email, emails: splitList(form.email), customerType: selected[0] ?? "",
          customerTypes: selected, gstin: form.gstin, country: form.country,
          state: form.state, district: form.district, pincode: form.pincode,
          latitude: form.latitude, longitude: form.longitude,
          shippingAddress: form.shippingAddress, billingAddress: form.billingAddress,
          officeAddress: form.officeAddress, factoryAddress: form.factoryAddress, notes: form.notes,
          units: cleanUnits,
          enquiryUnitName: units.length === 1 ? String(cleanUnits[0]?.name ?? "") : enquiryUnitName,
        });
        return;
      }
      const input: CreateCustomerInput = {
        companyName: form.companyName.trim(),
        customerTypes: selected,
        status,
        contactPerson: form.contactPerson,
        designation: form.designation,
        phones: splitList(form.phone),
        emails: splitList(form.email),
        gstin: form.gstin,
        country: form.country,
        state: form.state,
        district: form.district,
        pincode: form.pincode,
        latitude: form.latitude,
        longitude: form.longitude,
        shippingAddress: form.shippingAddress,
        billingAddress: form.billingAddress,
        officeAddress: form.officeAddress,
        factoryAddress: form.factoryAddress,
        notes: form.notes,
        units: cleanUnits,
      };
      onCreated?.(await createMasterCustomer(input));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create this client.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      title="New client"
      subtitle={subtitle ?? "Add a client to Customer Master. You can complete additional information from the record."}
      wide
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Manual records get a MANUAL- id, not a Zoho id.</p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={busy} className="h-9 rounded-xl border border-zinc-200 px-3.5 text-sm font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">Cancel</button>
            <button form="create-customer-form" type="submit" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {busy ? "Saving…" : submitLabel}
            </button>
          </div>
        </div>
      }
    >
      <form id="create-customer-form" onSubmit={submit} className="space-y-5">
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs leading-5 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <section>
          <div className="mb-3 flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-300"><Building2 className="h-3.5 w-3.5" /></span>
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Client identity</h4>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_150px]">
            <label><span className={LABEL}>Company name <span className="text-rose-500">*</span></span><input autoFocus required className={FIELD} value={form.companyName} onChange={(e) => set("companyName")(e.target.value)} placeholder="e.g. Brindavan Udyog Pvt. Ltd." /></label>
            <label><span className={LABEL}>Status</span><select className={FIELD} value={status} onChange={(e) => setStatus(e.target.value)}><option>Active</option><option>Inactive</option></select></label>
          </div>
          <div className="mt-3">
            <div className="mb-1.5 flex items-center justify-between gap-2"><span className={LABEL_TIGHT}>Client type <span className="text-rose-500">*</span></span><span className="text-[11px] text-zinc-400">{selected.length} selected</span></div>
            <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-50/60 p-2 dark:border-zinc-700 dark:bg-zinc-900/50">
              {types.length === 0 && <span className="px-1 py-1 text-xs text-zinc-400">Loading client types…</span>}
              {types.map((type) => {
                const on = selected.includes(type);
                return <button key={type} type="button" aria-pressed={on} onClick={() => toggleType(type)} className={"inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition " + (on ? "bg-indigo-600 text-white shadow-sm" : "bg-white text-zinc-600 ring-1 ring-zinc-200 hover:text-indigo-600 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700")}>{on && <Check className="h-3 w-3" />}{type}</button>;
              })}
            </div>
            <p className="mt-1 text-[11px] text-zinc-400">Pick every family this client belongs to. The first choice is the primary type.</p>
          </div>
        </section>

        <section className="border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <h4 className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Contact</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className={LABEL}>Contact person <span className="text-rose-500">*</span></span><input className={FIELD} value={form.contactPerson} onChange={(e) => set("contactPerson")(e.target.value)} placeholder="Who do we speak to?" /></label>
            <label><span className={LABEL}>Designation <span className="text-rose-500">*</span></span><input className={FIELD} value={form.designation} onChange={(e) => set("designation")(e.target.value)} placeholder="e.g. Purchase head" /></label>
            <label><span className={LABEL}>Phone numbers <span className="text-rose-500">*</span></span><input className={FIELD} inputMode="tel" value={form.phone} onChange={(e) => set("phone")(e.target.value)} placeholder="Comma separated" /></label>
            <label><span className={LABEL}>Email addresses</span><input className={FIELD} inputMode="email" value={form.email} onChange={(e) => set("email")(e.target.value)} placeholder="Comma separated" /></label>
          </div>
        </section>

        <section className="border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <h4 className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Location &amp; tax</h4>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label><span className={LABEL}>Country</span><select className={FIELD} value={form.country} onChange={(e) => changeCountry(e.target.value)}><option value="">Select country</option>{COUNTRY_CHOICES.map((country) => <option key={country} value={country}>{country}</option>)}</select></label>
            <label>
              <span className={LABEL}>State / province <span className="text-rose-500">*</span></span>
              <select className={FIELD} value={form.state} disabled={!form.country} onChange={(e) => changeState(e.target.value)}>
                <option value="">{form.country ? "Select state" : "Pick a country first"}</option>
                {stateOptions.map((state) => <option key={state} value={state}>{state}</option>)}
              </select>
            </label>
            <label>
              <span className={LABEL}>District / city {districtOptional ? <span className="normal-case tracking-normal text-zinc-400">(optional)</span> : <span className="text-rose-500">*</span>}</span>
              <select className={FIELD} value={form.district} disabled={!form.state} onChange={(e) => changeDistrict(e.target.value)}>
                <option value="">{form.state ? (locations.loading ? "Loading districts…" : districtOptional ? "Select district (optional)" : "Select district") : "Pick a state first"}</option>
                {districtOptions.map((district) => <option key={district} value={district}>{district}</option>)}
              </select>
            </label>
            <label>
              <span className={LABEL}>Zone (auto)</span>
              <input className={FIELD_LOCKED} value={autoZone} disabled readOnly placeholder="Auto from state / district" />
            </label>
            <label>
              <span className={LABEL}>Pincode</span>
              <input className={FIELD} inputMode="numeric" maxLength={6} value={form.pincode}
                onChange={(e) => set("pincode")(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="6-digit pincode" />
              <span className="mt-1 block text-[10px] text-zinc-400">
                {pincodeLookup.loading ? "Checking pincode…"
                  : pincodeLookup.error ? pincodeLookup.error
                  : pincodeLookup.hit ? `Confirms ${pincodeLookup.hit.city}, ${pincodeLookup.hit.state}`
                  : form.pincode.length === 6 ? "Pincode lookup failed" : "Enter to auto-fill city & defaults"}
              </span>
            </label>
            <label><span className={LABEL}>Latitude</span><input className={FIELD_LOCKED} value={form.latitude} disabled readOnly placeholder="Auto from city" /></label>
            <label><span className={LABEL}>Longitude</span><input className={FIELD_LOCKED} value={form.longitude} disabled readOnly placeholder="Auto from city" /></label>
            <label className="sm:col-span-2 lg:col-span-2"><span className={LABEL}>GSTIN</span><input className={FIELD + " uppercase"} value={form.gstin} onChange={(e) => set("gstin")(e.target.value)} placeholder="GST number (optional)" /></label>
          </div>
          <p className="mt-2 text-[11px] text-zinc-400 dark:text-zinc-500">Enter a 6-digit pincode to confirm the city, region and default coordinates from the Sales Controller geography map. A state unique to one region does not need a district.</p>
        </section>

        <details className="border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <summary className="cursor-pointer list-none text-sm font-semibold text-zinc-900 dark:text-zinc-100">Addresses <span className="font-normal text-zinc-400">(optional)</span></summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label><span className={LABEL}>Shipping</span><textarea className={AREA} value={form.shippingAddress} onChange={(e) => set("shippingAddress")(e.target.value)} /></label>
            <label><span className={LABEL}>Billing</span><textarea className={AREA} value={form.billingAddress} onChange={(e) => set("billingAddress")(e.target.value)} /></label>
            <label><span className={LABEL}>Office</span><textarea className={AREA} value={form.officeAddress} onChange={(e) => set("officeAddress")(e.target.value)} /></label>
            <label><span className={LABEL}>Factory</span><textarea className={AREA} value={form.factoryAddress} onChange={(e) => set("factoryAddress")(e.target.value)} /></label>
          </div>
        </details>

        <section className="border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Units / locations <span className="font-normal text-zinc-400">(optional)</span></h4>
            <button type="button" onClick={() => {
              const next = [...units, { name: "", country: "India", state: "", district: "", pincode: "", latitude: "", longitude: "" }];
              setUnits(next);
              if (next.length === 1) setEnquiryUnitName("");
            }} className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-zinc-700 dark:text-indigo-400 dark:hover:bg-indigo-950/30">
              <Plus className="h-3 w-3" />Add unit
            </button>
          </div>
          {units.length === 0 ? (
            <p className="text-[11px] text-zinc-400">Add separate locations only when this business has multiple units (e.g. Hyderabad and Delhi). Each unit owns its geography and sales region.</p>
          ) : (
            <div className="space-y-2">
              {units.map((unit, i) => (
                <UnitDraftRow
                  key={i}
                  unit={unit}
                  onChange={(next) => {
                    const list = units.map((u, j) => (j === i ? next : u));
                    setUnits(list);
                    if (enquiryUnitName && i === units.findIndex((u) => u.name === enquiryUnitName)) setEnquiryUnitName(String(next.name ?? ""));
                  }}
                  onRemove={() => {
                    const removed = units[i];
                    setUnits(units.filter((_, j) => j !== i));
                    if (removed?.name === enquiryUnitName) setEnquiryUnitName("");
                  }}
                  selected={units.length === 1 ? true : enquiryUnitName === String(unit.name ?? "")}
                  onSelect={() => setEnquiryUnitName(String(unit.name ?? ""))}
                />
              ))}
            </div>
          )}
        </section>

        <label className="block border-t border-zinc-100 pt-4 dark:border-zinc-800"><span className={LABEL}>Notes</span><textarea className={AREA} value={form.notes} onChange={(e) => set("notes")(e.target.value)} placeholder="Anything the next telecaller should know." /></label>
      </form>
    </Modal>
  );
}
export default CreateCustomerModal;
