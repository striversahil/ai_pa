"use client";

// CustomersTab — one page of the customer book as a compact vertical list.
// Filtering, search, sorting and paging run on the server (usePagedQuery in
// the parent — founder paging standard 2026-11-21); this file only renders
// aligned desktop columns that stack into a readable row on small screens.
import { ArrowDown, ArrowUp, ChevronRight, Phone, SearchX } from "lucide-react";
import type { MasterCustomer } from "@/master-data/types";
import type { SortKey, SortState } from "@/master-data/filters";
import type { PagedQuery } from "@/hooks/usePagedQuery";
import { ChangesBanner, Pager } from "@/components/ui";
import { formatPhone, initials } from "@/master-data/normalize";

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: "name", label: "Company" },
  { key: "city", label: "City" },
  { key: "type", label: "Type" },
  { key: "status", label: "Status" },
];

export default function CustomersTab({
  list, sort, setSort, onOpen,
}: {
  list: PagedQuery<MasterCustomer>;
  sort: SortState;
  setSort: (sort: SortState) => void;
  onOpen: (row: MasterCustomer) => void;
}) {
  if (list.loading && !list.hasData) {
    return (
      <div className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
        <div className="h-9 border-b border-zinc-100 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/40" />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="flex h-[70px] items-center gap-3 border-b border-zinc-100 px-4 last:border-0 dark:border-zinc-800">
            <span className="h-9 w-9 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
            <span className="h-3 w-1/3 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
          </div>
        ))}
      </div>
    );
  }
  if (list.error != null && !list.hasData) {
    return <p className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-600">{list.error instanceof Error ? list.error.message : "Could not load customers"}</p>;
  }
  if (list.total === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-zinc-300 bg-white/60 px-6 py-14 text-center dark:border-zinc-700 dark:bg-zinc-900/30">
        <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-zinc-100 text-zinc-400 dark:bg-zinc-800 dark:text-zinc-500"><SearchX className="h-5 w-5" /></span>
        <p className="mt-3 text-sm font-semibold text-zinc-800 dark:text-zinc-200">No customers match this search</p>
        <p className="mx-auto mt-1 max-w-md text-xs text-zinc-500 dark:text-zinc-400">Try a different company, contact, phone or Zoho ID, or widen the filters. Search covers the whole book, not just this page.</p>
      </div>
    );
  }

  const first = (list.page - 1) * list.limit + 1;
  const last = Math.min(list.page * list.limit, list.total);

  return (
    <div className="space-y-3">
      <ChangesBanner count={list.changes} onRefresh={list.refresh} />
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          <strong className="font-semibold text-zinc-800 tabular-nums dark:text-zinc-200">{first.toLocaleString("en-IN")}–{last.toLocaleString("en-IN")}</strong> of {list.total.toLocaleString("en-IN")} clients
        </span>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-zinc-400">Sort by</span>
          <select
            value={sort.key}
            onChange={(e) => setSort({ ...sort, key: e.target.value as SortKey })}
            className="h-8 rounded-lg border border-zinc-200 bg-white pl-2.5 pr-1 text-[11px] font-semibold text-zinc-600 outline-none transition focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
            aria-label="Sort customers"
          >
            {SORT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
          <button
            type="button"
            onClick={() => setSort({ ...sort, dir: sort.dir === "asc" ? "desc" : "asc" })}
            className="grid h-8 w-8 place-items-center rounded-lg border border-zinc-200 bg-white text-zinc-500 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800"
            title={sort.dir === "asc" ? "Ascending — switch to descending" : "Descending — switch to ascending"}
            aria-label="Toggle sort direction"
          >
            {sort.dir === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      <div className={"overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-950 " + (list.loading ? "opacity-60" : "")}>
        <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,1.1fr)_150px_90px_28px] gap-4 border-b border-zinc-100 bg-zinc-50/70 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-500 md:grid">
          <span>Client</span>
          <span>Contact</span>
          <span>Location</span>
          <span>Phone</span>
          <span>Status</span>
          <span />
        </div>
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {list.rows.map((row) => <CustomerRow key={row.id} row={row} onOpen={onOpen} />)}
        </ul>
      </div>

      <Pager page={list.page} limit={list.limit} total={list.total} totalPages={list.totalPages} onPage={list.setPage} noun="customers" />
    </div>
  );
}

function CustomerRow({ row: r, onOpen }: { row: MasterCustomer; onOpen: (row: MasterCustomer) => void }) {
  const location = [r.city, r.state, r.country && r.country !== r.state ? r.country : ""]
    .filter(Boolean).join(", ");
  const phone = r.phones[0];
  const extraPhones = r.phones.length - 1;
  const secondary = r.secondaryContactCount;
  return (
    <li className="group relative transition-colors">
      <button
        type="button"
        onClick={() => onOpen(r)}
        aria-label={"Open " + r.name + " record"}
        className="absolute inset-0 z-0 rounded-none outline-none transition-colors group-hover:bg-zinc-50/80 focus-visible:bg-indigo-50/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 dark:group-hover:bg-zinc-900/40 dark:focus-visible:bg-indigo-950/20"
      />
      <div className="pointer-events-none relative z-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3.5 md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,1.1fr)_150px_90px_28px] md:gap-4 md:py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-[10px] font-bold text-white shadow-sm">{initials(r.name)}</span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold tracking-tight text-zinc-900 transition-colors group-hover:text-indigo-600 dark:text-zinc-100 dark:group-hover:text-indigo-400" title={r.name}>{r.name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400 md:hidden">
              <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-300">{r.typeBase || "Unspecified"}</span>
              {r.zone && <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">{r.zone}</span>}
              <span className="max-w-[180px] truncate">{r.contact || "No contact"}</span>
              {location && <span className="truncate">{location}</span>}
            </div>
            <p className="mt-0.5 hidden truncate text-[11px] text-zinc-500 dark:text-zinc-400 md:block">
              {r.typeBase || "Unspecified"}{r.zone ? " · " + r.zone : ""}
              {r.unitRegions && r.unitRegions.length > 0 ? " · Units in " + r.unitRegions.join(", ") : ""}
              {secondary > 0 ? " · +" + secondary + " contact" + (secondary === 1 ? "" : "s") : ""}
            </p>
          </div>
        </div>
        <div className="md:hidden"><StatusPill status={r.status} /></div>

        <div className="hidden min-w-0 md:block">
          <p className="truncate text-xs font-medium text-zinc-700 dark:text-zinc-200">{r.contact || "No contact"}</p>
          <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">{r.emails[0] || "No email"}</p>
        </div>

        <div className="hidden min-w-0 md:block">
          <p className="truncate text-xs font-medium text-zinc-700 dark:text-zinc-200" title={location}>{location || "Not shared"}</p>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">{r.pincode || "No pincode"}</p>
        </div>

        <div className="col-span-2 flex min-w-0 items-center gap-2 pl-12 md:col-span-1 md:pl-0">
          {phone ? (
            <>
              <a
                href={"tel:" + phone.replace(/[^\d+]/g, "")}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto inline-flex h-7 max-w-full items-center gap-1.5 rounded-md bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400 dark:hover:bg-emerald-950/60"
                aria-label={"Call " + r.name + " at " + formatPhone(phone)}
              >
                <Phone className="h-3 w-3 shrink-0" />
                <span className="truncate">{formatPhone(phone)}</span>
              </a>
              {extraPhones > 0 && <span className="shrink-0 text-[10px] font-medium text-zinc-400">+{extraPhones}</span>}
            </>
          ) : (
            <span className="text-[11px] font-medium text-rose-500 dark:text-rose-400">No phone</span>
          )}
        </div>

        <div className="hidden md:block"><StatusPill status={r.status} /></div>
        <ChevronRight className="hidden h-4 w-4 text-zinc-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-500 dark:text-zinc-600 dark:group-hover:text-indigo-400 md:block" />
      </div>
    </li>
  );
}

function StatusPill({ status }: { status: string }) {
  const active = status.toLowerCase() !== "inactive";
  return (
    <span className={"inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold " + (active ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400" : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400")}>
      <span className={"h-1.5 w-1.5 rounded-full " + (active ? "bg-emerald-500" : "bg-zinc-400")} />
      {active ? "Active" : "Inactive"}
    </span>
  );
}