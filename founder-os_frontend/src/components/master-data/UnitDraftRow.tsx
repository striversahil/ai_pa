"use client";

// UnitDraftRow — one compact unit/location row for the New client popup.
// Name + unit-owned geography; full contact/address/industry overrides are
// editable from the Customer Master record after creation/approval.
import { useEffect } from "react";
import { Trash2 } from "lucide-react";
import { COUNTRY_CHOICES } from "@/master-data/countries";
import { findCityLocation, mergeDistrictOptions, mergeStateOptions } from "@/master-data/locations";
import { useLocationOptions, usePincodeLookup } from "@/master-data/useLocationOptions";
import type { CustomerUnitInput } from "@/master-data/types";

const FIELD = "h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

export default function UnitDraftRow({
  unit, onChange, onRemove, selected, onSelect,
}: {
  unit: CustomerUnitInput;
  onChange: (next: CustomerUnitInput) => void;
  onRemove: () => void;
  selected: boolean;
  onSelect: () => void;
}) {
  const country = unit.country || "India";
  const locations = useLocationOptions(country, unit.state ?? "");
  const stateOptions = mergeStateOptions(country, locations.states, unit.state ?? "");
  const districtOptions = mergeDistrictOptions(locations.districts, unit.district ?? "");
  const districtOptional = !locations.districtRequired;
  const pinLookup = usePincodeLookup(unit.pincode ?? "");

  useEffect(() => {
    const hit = pinLookup.hit;
    if (!hit || hit.pincode !== (unit.pincode ?? "").replace(/\D/g, "")) return;
    onChange({
      ...unit, country: "India", state: hit.state, district: hit.city, pincode: hit.pincode,
      latitude: String(hit.latitude), longitude: String(hit.longitude),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinLookup.hit]);

  const changeCountry = (next: string) => {
    if (next === country) return;
    onChange({ ...unit, country: next, state: "", district: "", pincode: "", latitude: "", longitude: "" });
  };
  const changeState = (next: string) => {
    if (next === (unit.state ?? "")) return;
    onChange({ ...unit, state: next, district: "", pincode: "", latitude: "", longitude: "" });
  };
  const changeDistrict = (next: string) => {
    const city = findCityLocation(locations.cities, next);
    const keepPin = city
      ? (city.pincodes.includes(unit.pincode ?? "") ? (unit.pincode ?? "") : (city.pincodes.length === 1 ? city.pincodes[0] : ""))
      : (unit.pincode ?? "");
    onChange({
      ...unit, district: next, pincode: keepPin,
      latitude: city ? String(city.latitude) : (unit.latitude ?? ""),
      longitude: city ? String(city.longitude) : (unit.longitude ?? ""),
    });
  };

  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/50 p-3 dark:border-zinc-700 dark:bg-zinc-900/40">
      <div className="mb-2 flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
          <input type="radio" name="enquiry-unit" checked={selected} onChange={onSelect} className="h-3.5 w-3.5 accent-indigo-600" />
          This enquiry is for this unit
        </label>
        <button type="button" onClick={onRemove} aria-label="Remove unit"
          className="grid h-7 w-7 place-items-center rounded-lg border border-zinc-200 text-rose-500 hover:bg-rose-50 dark:border-zinc-700 dark:hover:bg-rose-950/30">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <input className={`${FIELD} sm:col-span-2 lg:col-span-1`} placeholder="Unit name * (e.g. Hyderabad Plant)" value={unit.name ?? ""}
          onChange={(e) => onChange({ ...unit, name: e.target.value })} maxLength={120} />
        <select className={FIELD} value={country} onChange={(e) => changeCountry(e.target.value)} aria-label="Unit country">
          {COUNTRY_CHOICES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className={FIELD} value={unit.state ?? ""} onChange={(e) => changeState(e.target.value)} aria-label="Unit state">
          <option value="">State / province *</option>
          {stateOptions.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className={FIELD} value={unit.district ?? ""} disabled={!unit.state} onChange={(e) => changeDistrict(e.target.value)} aria-label="Unit district">
          <option value="">{unit.state ? (locations.loading ? "Loading districts…" : districtOptional ? "District / city (optional)" : "District / city *") : "Pick a state first"}</option>
          {districtOptions.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <input className={FIELD} inputMode="numeric" maxLength={6} placeholder="Pincode" value={unit.pincode ?? ""}
          onChange={(e) => onChange({ ...unit, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) })} />
      </div>
    </div>
  );
}
