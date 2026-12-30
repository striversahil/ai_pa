"use client";

// The customer book's one search surface: server-backed query, a filter drawer
// inside the same card, removable active-filter chips and a live match count.
// Search stays server-side (usePagedQuery's q); this component never filters.
import { useEffect, useRef } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import type { PagedQuery } from "@/hooks/usePagedQuery";
import type { FilterOptions, MasterCustomer } from "@/master-data/types";
import type { MasterFilters } from "@/master-data/filters";
import { FilterPanel } from "./FilterPanel";

type Chip = { id: string; label: string; remove: () => void };

/** Pasted names often carry line breaks/control chars — flatten them and cap
 *  the length before the controlled input/URL sees the value. */
function normalizeSearchInput(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 200);
}

function typingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable;
}

export function SearchPanel({
  list, filters, options, total, filtersOpen, setFiltersOpen, set, setState, setCountry, onClearAll,
}: {
  list: PagedQuery<MasterCustomer>;
  filters: MasterFilters;
  options: FilterOptions;
  total: number;
  filtersOpen: boolean;
  setFiltersOpen: (open: boolean) => void;
  set: <K extends keyof MasterFilters>(key: K, value: MasterFilters[K]) => void;
  setState: (state: string) => void;
  setCountry: (country: string) => void;
  onClearAll: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Never pull focus out of an open record/modal and behind its overlay.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey && !typingTarget(event.target)) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const chips: Chip[] = [];
  const add = (id: string, label: string, remove: () => void) => chips.push({ id, label, remove });
  if (filters.status) add("status", "Status: " + filters.status, () => set("status", ""));
  if (filters.typeBase) add("type", "Type: " + filters.typeBase, () => set("typeBase", ""));
  if (filters.country) add("country", "Country: " + filters.country, () => setCountry(""));
  if (filters.state) add("state", "State: " + filters.state, () => setState(""));
  if (filters.district) add("district", "District: " + filters.district, () => set("district", ""));
  if (filters.hasPhone) add("phone", "With phone", () => set("hasPhone", false));
  if (filters.hasEmail) add("email", "With email", () => set("hasEmail", false));
  if (filters.hasGstin) add("gstin", "With GSTIN", () => set("hasGstin", false));
  if (filters.hasPincode) add("pincode", "With pincode", () => set("hasPincode", false));
  const query = list.q.trim();
  const searching = list.loading || list.refreshing;
  const countLabel = searching && query
    ? "Searching…"
    : query || chips.length > 0
      ? list.total.toLocaleString("en-IN") + " matching client" + (list.total === 1 ? "" : "s")
      : total.toLocaleString("en-IN") + " clients in the book";

  return (
    <section aria-label="Search customers" className="relative overflow-hidden rounded-3xl border border-zinc-200/90 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="pointer-events-none absolute -right-16 -top-24 h-56 w-56 rounded-full bg-indigo-100/70 blur-3xl dark:bg-indigo-950/40" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-300/70 to-transparent dark:via-indigo-700/60" />
      <div className="relative p-4 sm:p-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="customer-search" className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Search the customer book</label>
              <span aria-live="polite" className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">{countLabel}</span>
            </div>
            <div className="relative mt-2">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                ref={inputRef}
                id="customer-search"
                className="h-12 w-full rounded-2xl border border-zinc-200 bg-white/90 pl-11 pr-24 text-sm text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 dark:border-zinc-700 dark:bg-zinc-900/80 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-indigo-500 dark:focus:bg-zinc-900"
                placeholder="Company, contact, phone, email, GSTIN or Zoho ID…"
                value={list.q}
                maxLength={200}
                onChange={(e) => list.setQ(normalizeSearchInput(e.target.value))}
                aria-label="Search customers"
              />
              <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
                {query ? (
                  <button type="button" onClick={() => list.setQ("")} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-200">
                    <X className="h-3 w-3" /> Clear
                  </button>
                ) : (
                  <kbd className="hidden rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-400 sm:inline dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-500">⌘K</kbd>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen(!filtersOpen)}
            aria-expanded={filtersOpen}
            className={"inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-2xl border px-4 text-sm font-semibold shadow-sm transition " + (filtersOpen || chips.length > 0 ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800")}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filters
            {chips.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-indigo-600 px-1 text-[10px] font-bold text-white">{chips.length}</span>}
          </button>
        </div>

        <div className="mt-3 flex min-h-7 flex-wrap items-center gap-1.5 border-t border-zinc-100 pt-3 dark:border-zinc-800">
          {chips.length === 0 ? (
            <span className="text-[11px] text-zinc-400 dark:text-zinc-500">Search company, contact, city, phone, email, GSTIN and Zoho ID — or refine the book with filters.</span>
          ) : (
            <>
              {chips.map((chip) => (
                <span key={chip.id} className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 py-1 pl-2.5 pr-1.5 text-[11px] font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                  {chip.label}
                  <button type="button" onClick={chip.remove} aria-label={"Remove " + chip.label + " filter"} className="grid h-4 w-4 place-items-center rounded-full text-zinc-400 transition hover:bg-zinc-200 hover:text-zinc-700 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"><X className="h-2.5 w-2.5" /></button>
                </span>
              ))}
              <button type="button" onClick={onClearAll} className="ml-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Clear all</button>
            </>
          )}
        </div>
      </div>

      {filtersOpen && (
        <div className="border-t border-zinc-100 bg-zinc-50/60 px-4 py-4 dark:border-zinc-800 dark:bg-zinc-900/30 sm:px-5">
          <FilterPanel filters={filters} set={set} setState={setState} setCountry={setCountry} options={options} />
        </div>
      )}
    </section>
  );
}
