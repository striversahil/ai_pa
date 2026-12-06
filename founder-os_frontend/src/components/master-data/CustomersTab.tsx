"use client";

// CustomersTab — one page of the customer book as a responsive card grid.
// Filtering, search, sorting and paging run on the server (usePagedQuery in
// the parent — founder paging standard 2026-11-21); this file only renders.
import { ArrowDown, ArrowUp, ArrowUpRight, Mail, MapPin, Phone, SearchX, UserRound } from "lucide-react";
import type { MasterCustomer } from "@/master-data/types";
import type { SortKey, SortState } from "@/master-data/filters";
import type { PagedQuery } from "@/hooks/usePagedQuery";
import { ChangesBanner, Pager } from "@/components/ui";
import { formatPhone, initials } from "@/master-data/normalize";

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: "name", label: "Company" },
  { key: "type", label: "Type" },
  { key: "city", label: "City" },
  { key: "status", label: "Status" },
];

export default function CustomersTab({
  list, sort, setSort, onOpen,
}: {
  list: PagedQuery<MasterCustomer>;
  sort: SortState;
  setSort: (s: SortState) => void;
  onOpen: (row: MasterCustomer) => void;
}) {
  if (list.loading && !list.hasData) {
    return (
      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-[196px] animate-pulse rounded-2xl border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900/40" />)}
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

      <div className={"grid gap-3 md:grid-cols-2 2xl:grid-cols-3 " + (list.loading ? "opacity-60" : "")}>
        {list.rows.map((row) => <CustomerCard key={row.id} row={row} onOpen={onOpen} />)}
      </div>

      <Pager page={list.page} limit={list.limit} total={list.total} totalPages={list.totalPages} onPage={list.setPage} noun="customers" />
    </div>
  );
}

function CustomerCard({ row: r, onOpen }: { row: MasterCustomer; onOpen: (row: MasterCustomer) => void }) {
  const location = [r.city, r.state].filter(Boolean).join(", ");
  const phone = r.phones[0];
  const extraPhones = r.phones.length - 1;
  return (
    <article className="group relative flex min-h-[196px] flex-col overflow-hidden rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:border-indigo-900">
      <button
        type="button"
        onClick={() => onOpen(r)}
        aria-label={"Open " + r.name + " record"}
        className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
      />
      <div className="pointer-events-none relative z-10 flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-[11px] font-bold text-white shadow-sm">
          {initials(r.name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-sm font-semibold tracking-tight text-zinc-900 transition-colors group-hover:text-indigo-600 dark:text-zinc-100 dark:group-hover:text-indigo-400" title={r.name}>{r.name}</h3>
            <StatusPill status={r.status} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-300">{r.typeBase || "Unspecified"}</span>
            {r.zone && <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">{r.zone}</span>}
          </div>
        </div>
      </div>

      <div className="pointer-events-none relative z-10 mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-zinc-100 pt-3 dark:border-zinc-800 sm:grid-cols-3">
        <Fact label="City" value={location || "Not shared"} title={location} />
        <Fact label="Phone" value={phone ? formatPhone(phone) + (extraPhones > 0 ? " +" + extraPhones : "") : "No phone"} title={phone ? formatPhone(phone) : "No phone on record"} />
        <Fact label="GSTIN" value={r.gstin || "No GSTIN"} title={r.gstin || "No GSTIN on record"} />
      </div>

      <div className="pointer-events-none relative z-10 mt-2.5 space-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
        <p className="flex min-w-0 items-center gap-1.5">
          <UserRound className="h-3 w-3 shrink-0 text-zinc-400" />
          <span className="truncate">{r.contact ? r.contact + (r.designation ? " · " + r.designation : "") : "No contact person"}</span>
        </p>
        <p className="flex min-w-0 items-center gap-1.5">
          <Mail className="h-3 w-3 shrink-0 text-zinc-400" />
          <span className="truncate">{r.emails[0] || "No email"}</span>
        </p>
      </div>

      <div className="pointer-events-none relative z-10 mt-auto flex flex-wrap items-center gap-1.5 pt-3">
        {location && <span className="pointer-events-none inline-flex items-center gap-1 text-[10px] text-zinc-400"><MapPin className="h-3 w-3" />{r.pincode || "—"}</span>}
        {r.secondaryContactCount > 0 && (
          <span className="pointer-events-none rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">+{r.secondaryContactCount} contact{r.secondaryContactCount === 1 ? "" : "s"}</span>
        )}
        {!phone && <span className="pointer-events-none rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-600 dark:bg-rose-950/40 dark:text-rose-400">missing phone</span>}
        <div className="ml-auto flex items-center gap-1.5">
          {phone && (
            <a
              href={"tel:" + phone.replace(/[^\d+]/g, "")}
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-semibold text-white shadow-sm transition hover:bg-emerald-700"
              aria-label={"Call " + r.name}
            >
              <Phone className="h-3 w-3" /> Call
            </a>
          )}
          <span className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-[11px] font-semibold text-zinc-600 transition group-hover:border-indigo-200 group-hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-300 dark:group-hover:border-indigo-900 dark:group-hover:text-indigo-400">
            Open <ArrowUpRight className="h-3 w-3" />
          </span>
        </div>
      </div>
    </article>
  );
}

function Fact({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[9px] font-semibold uppercase tracking-[0.1em] text-zinc-400 dark:text-zinc-500">{label}</div>
      <div className="mt-0.5 truncate text-[11px] font-medium text-zinc-700 dark:text-zinc-200" title={title ?? value}>{value}</div>
    </div>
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
