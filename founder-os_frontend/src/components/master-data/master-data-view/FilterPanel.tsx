"use client";

// Customer Master filter panel — EXACTLY the transformed contract: status,
// client type, state/district (the transformed location block) and the four
// presence flags. Display name, owner, pipeline, sub-area, region and duplicate
// review are not in the extract, so they are not filters.
import type { FilterOptions } from "@/master-data/types";
import type { MasterFilters } from "@/master-data/filters";
import { Chip, FilterSelect } from "../ui";

export function FilterPanel({ filters, set, setState, options }: {
  filters: MasterFilters;
  set: <K extends keyof MasterFilters>(key: K, value: MasterFilters[K]) => void;
  setState: (state: string) => void;
  options: FilterOptions;
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <FilterSelect label="Status" value={filters.status} onChange={(v) => set("status", v)} options={["Active", "Inactive"]} allLabel="Any status" />
        <FilterSelect label="Client type" value={filters.typeBase} onChange={(v) => set("typeBase", v)} options={options.types} allLabel="Any type" />
        <FilterSelect label="State" value={filters.state} onChange={setState} options={options.states} allLabel="Any state" />
        <FilterSelect label="District" value={filters.district} onChange={(v) => set("district", v)} options={options.districts} allLabel={filters.state ? "Any district" : "Pick a state first"} />
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Chip active={filters.hasPhone} onClick={() => set("hasPhone", !filters.hasPhone)} title="Only rows with a phone number">With phone</Chip>
        <Chip active={filters.hasEmail} onClick={() => set("hasEmail", !filters.hasEmail)} title="Only rows with an email">With email</Chip>
        <Chip active={filters.hasGstin} onClick={() => set("hasGstin", !filters.hasGstin)} title="Only rows with a GSTIN">With GSTIN</Chip>
        <Chip active={filters.hasPincode} onClick={() => set("hasPincode", !filters.hasPincode)} title="Only rows with a pincode">With pincode</Chip>
      </div>
    </div>
  );
}
