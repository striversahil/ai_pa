"use client";

// Customer Master filter panel — status, client type, country → state →
// district and the four presence flags. Country opens first: state options stay
// empty and the control disabled until the country is chosen.
import type { FilterOptions } from "@/master-data/types";
import type { MasterFilters } from "@/master-data/filters";
import { Chip, FilterSelect } from "../ui";

export function FilterPanel({ filters, set, setState, setCountry, options }: {
  filters: MasterFilters;
  set: <K extends keyof MasterFilters>(key: K, value: MasterFilters[K]) => void;
  setState: (state: string) => void;
  setCountry: (country: string) => void;
  options: FilterOptions;
}) {
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <FilterSelect label="Status" value={filters.status} onChange={(v) => set("status", v)} options={["Active", "Inactive"]} allLabel="Any status" />
        <FilterSelect label="Client type" value={filters.typeBase} onChange={(v) => set("typeBase", v)} options={options.types} allLabel="Any type" />
        <FilterSelect label="Country" value={filters.country} onChange={setCountry} options={options.countries} allLabel="Any country" />
        <FilterSelect label="State / province" value={filters.state} onChange={setState} options={options.states} allLabel={filters.country ? "Any state" : "Pick a country first"} disabled={!filters.country} />
        <FilterSelect label="District / city" value={filters.district} onChange={(v) => set("district", v)} options={options.districts} allLabel={filters.state ? "Any district" : "Pick a state first"} disabled={!filters.state} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-zinc-200/70 pt-3 dark:border-zinc-800">
        <span className="mr-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">Only include</span>
        <Chip active={filters.hasPhone} onClick={() => set("hasPhone", !filters.hasPhone)} title="Only rows with a phone number">With phone</Chip>
        <Chip active={filters.hasEmail} onClick={() => set("hasEmail", !filters.hasEmail)} title="Only rows with an email">With email</Chip>
        <Chip active={filters.hasGstin} onClick={() => set("hasGstin", !filters.hasGstin)} title="Only rows with a GSTIN">With GSTIN</Chip>
        <Chip active={filters.hasPincode} onClick={() => set("hasPincode", !filters.hasPincode)} title="Only rows with a pincode">With pincode</Chip>
      </div>
    </div>
  );
}
