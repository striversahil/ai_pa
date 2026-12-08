"use client";

// MasterDataView — the Customer Master dashboard, rebuilt EXACTLY around
// resources/json/master_transformed.json: company, client types, status,
// zone/location, primary + secondary contacts, valid emails, four addresses,
// GSTIN and the Zoho id. Display name, owner, pipeline, estimate / sale-order
// counters and duplicate review are NOT in the file, so no tile, tab, filter,
// column or drawer surface renders them.
//
// Founder paging standard (2026-11-21): the server filters/searches/sorts and
// serves one page of 50 + a COUNT total (usePagedQuery); tiles and filter
// options come from a cached COUNT/GROUP BY summary. Live `master-data` writes
// refresh the summary and show a "new changes" banner on the list.
import { useEffect, useMemo, useRef, useState } from "react";
import { BadgeCheck, Check, Download, Mail, Phone, Plus, RefreshCw, Upload, UserCog, Users } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { usePagedQuery } from "@/hooks/usePagedQuery";
import { useAuth } from "@/auth/AuthContext";
import { CUSTOMERS_URL, downloadCustomers, getCapabilities, getMasterSummary } from "@/master-data/api";
import type { MasterCapabilities, MasterCustomer, MasterCustomerDetail, MasterSummary } from "@/master-data/types";
import { masterCapabilities } from "@/master-data/permissions";
import {
  DEFAULT_SORT, EMPTY_FILTERS, filterParams,
  type MasterFilters, type SortState,
} from "@/master-data/filters";
import { pct, relativeTime } from "@/master-data/normalize";
import { GhostButton, PrimaryButton } from "./ui";
import { SearchPanel } from "./master-data-view/SearchPanel";
import CustomersTab from "./CustomersTab";
import AccountRequestsPanel from "./AccountRequestsPanel";
import ChangeRequestsPanel from "./ChangeRequestsPanel";
import { Kpi } from "./master-data-view/Kpi";
import { CreateCustomerModal, CustomerDrawer, EditorsPanel, ImportModal } from "./master-data-view/helpers";

export default function MasterDataView({ onStats }: { onStats?: (total: number) => void }) {
  const { me } = useAuth();
  const caps = useMemo(() => masterCapabilities(me), [me]);
  const [serverCaps, setServerCaps] = useState<MasterCapabilities | null>(null);

  const [filters, setFilters] = useState<MasterFilters>(EMPTY_FILTERS);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [showEditors, setShowEditors] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [toast, setToast] = useState<{ title: string; message: string } | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState<"" | "csv" | "json" | "tsv">("");
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const summaryQuery = useLiveQuery<MasterSummary>(
    () => getMasterSummary(undefined, filters.state, filters.country),
    { events: ["master-data"], deps: [filters.country, filters.state] },
  );
  const { data, loading, error } = summaryQuery;
  const list = usePagedQuery<MasterCustomer>(CUSTOMERS_URL, {
    events: ["master-data"], filters: filterParams(filters, sort),
  });
  const refresh = () => { summaryQuery.refresh(); list.refresh(); };

  // Server truth for the action buttons (the client mirror only hides them).
  useEffect(() => {
    let alive = true;
    getCapabilities()
      .then((c) => { if (alive) setServerCaps(c); })
      .catch(() => { /* read-only fallback: buttons stay hidden */ });
    return () => { alive = false; };
  }, []);

  const canEdit = serverCaps?.canEdit ?? caps.canEdit;
  const canManage = serverCaps?.canAppoint ?? caps.canAppoint;
  const canAppoint = serverCaps?.canAppoint ?? caps.canAppoint;
  const canCreate = serverCaps?.canCreate ?? caps.canCreate;
  const canImport = serverCaps?.canImport ?? caps.canImport;
  // Delete defaults to hidden until the server confirms sales-head — the
  // client mirror can only narrow, and a stale mirror must never show it.
  const canDelete = serverCaps?.canDelete ?? false;

  useEffect(() => {
    if (data?.total != null) onStats?.(data.total);
  }, [data, onStats]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const options = data?.options ?? { types: [], countries: [], states: [], districts: [], subAreas: [], owners: [], pipelines: [] };
  const summary = data?.summary ?? {
    total: 0, active: 0, inactive: 0, neverTouched: 0, withOrders: 0, duplicateGroups: 0,
    duplicateOpenGroups: 0, noPhone: 0, noEmail: 0, noGstin: 0, noPincode: 0,
  };
  const withPhone = summary.total - summary.noPhone;
  const withEmail = summary.total - summary.noEmail;
  const withGstin = summary.total - summary.noGstin;
  const share = (n: number) => (summary.total ? (n / summary.total) * 100 : 0);
  const zones = useMemo(() => [...new Set((data?.regions ?? []).map((r) => r.zone).filter(Boolean))], [data?.regions]);

  const set = <K extends keyof MasterFilters>(key: K, value: MasterFilters[K]) =>
    setFilters((f) => ({ ...f, [key]: value }));

  // Changing state re-scopes the district list — districts belong to a state,
  // so a state change always drops the district instead of filtering to zero.
  const setState = (state: string) =>
    setFilters((f) => ({ ...f, state, district: "" }));

  // Country is the parent of state/district: changing it always clears both so
  // the screen can never ask for a city that belongs to another country.
  const setCountry = (country: string) =>
    setFilters((f) => ({ ...f, country, state: "", district: "" }));

  useEffect(() => {
    if (!exportOpen) return;
    const close = (event: MouseEvent) => {
      if (!exportMenuRef.current?.contains(event.target as Node)) setExportOpen(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setExportOpen(false); };
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", escape);
    };
  }, [exportOpen]);

  // Export = every row the server filters match (not just this page). Editors
  // only; the server re-checks the gate and builds the file from the lean
  // profile projection (never business history/notes).
  const exportAs = async (format: "csv" | "json" | "tsv") => {
    setExportOpen(false);
    setExportBusy(format);
    try {
      const { blob, filename } = await downloadCustomers(
        { ...filterParams(filters, sort), q: list.q.trim() },
        format,
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setToast({ title: "Export failed", message: e instanceof Error ? e.message : "Could not export" });
    } finally {
      setExportBusy("");
    }
  };

  const openRow = (row: MasterCustomer) => setDrawerId(row.id);
  const seed = useMemo(() => list.rows.find((r) => r.id === drawerId) ?? null, [list.rows, drawerId]);
  const clearAll = () => { setFilters(EMPTY_FILTERS); list.setQ(""); };

  const onCreated = (customer: MasterCustomerDetail) => {
    setShowCreate(false);
    setDrawerId(customer.id);
    refresh();
    setToast({ title: "Client created", message: '"' + customer.name + '" is now in the Customer Master.' });
  };

  if (loading && !data) {
    return (
      <div className="w-full space-y-4">
        <div className="h-[172px] animate-pulse rounded-3xl border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900/40" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[132px] animate-pulse rounded-2xl border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900/40" />
          ))}
        </div>
        <div className="h-[150px] animate-pulse rounded-3xl border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900/40" />
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
          <div className="h-9 border-b border-zinc-100 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/40" />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className="flex h-[70px] items-center gap-3 border-b border-zinc-100 px-4 last:border-0 dark:border-zinc-800">
              <span className="h-9 w-9 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
              <span className="h-3 w-1/3 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="w-full">
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Could not load the customer master</p>
          <p className="mt-1 text-xs text-zinc-500">{error instanceof Error ? error.message : "The summary failed to load."}</p>
          <button onClick={refresh} className="mt-4 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500">
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="w-full space-y-5 text-zinc-900 dark:text-zinc-100">
      <header className="relative overflow-hidden rounded-3xl border border-zinc-200/90 bg-gradient-to-br from-white via-white to-indigo-50/70 p-5 shadow-sm dark:border-zinc-800 dark:from-zinc-900/80 dark:via-zinc-950 dark:to-indigo-950/20">
        <div className="pointer-events-none absolute -right-20 -top-24 h-60 w-60 rounded-full bg-indigo-100/70 blur-3xl dark:bg-indigo-900/20" />
        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200/80 bg-white/80 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-indigo-600 shadow-sm dark:border-indigo-900 dark:bg-zinc-900/80 dark:text-indigo-300">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" /> Customer book
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/80 px-2 py-1 text-[10px] font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                </span>
                Live
              </span>
            </div>
            <h1 className="mt-2.5 text-2xl font-semibold tracking-tight sm:text-[28px]">Customer Master</h1>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Search, understand and work every client record in one place.</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              <span><strong className="font-semibold text-zinc-700 dark:text-zinc-200">{data.total.toLocaleString("en-IN")}</strong> clients</span>
              <span>{summary.active.toLocaleString("en-IN")} active</span>
              <span>{summary.inactive.toLocaleString("en-IN")} inactive</span>
              {data.updatedAt && <span>Updated {relativeTime(data.updatedAt)}</span>}
            </div>
            {!canEdit && <p className="mt-2 inline-flex rounded-lg bg-white/70 px-2.5 py-1 text-[11px] text-zinc-500 dark:bg-zinc-900/60 dark:text-zinc-400">Read-only for you — only editors appointed by the sales-head can change records.</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={refresh}
              title="Refresh the customer book"
              aria-label="Refresh the customer book"
              className="grid h-9 w-9 place-items-center rounded-xl border border-zinc-200 bg-white/90 text-zinc-500 shadow-sm transition hover:bg-white hover:text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900/80 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              <RefreshCw className={"h-4 w-4 " + (loading || summaryQuery.refreshing || list.loading ? "animate-spin" : "")} />
            </button>
            {canEdit && (
              <div className="relative" ref={exportMenuRef}>
                <GhostButton
                  onClick={() => setExportOpen((open) => !open)}
                  title="Download exactly what the filters show (every page)"
                  disabled={!!exportBusy}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Download className="h-3.5 w-3.5" />{exportBusy ? "Exporting " + exportBusy.toUpperCase() + "…" : "Export"}
                  </span>
                </GhostButton>
                {exportOpen && (
                  <div role="menu" aria-label="Export format" className="absolute right-0 top-full z-30 mt-1.5 w-44 overflow-hidden rounded-xl border border-zinc-200 bg-white p-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                    {([
                      ["csv", "CSV", "Spreadsheet-friendly"],
                      ["json", "JSON", "Structured records"],
                      ["tsv", "TSV", "Tab-separated"],
                    ] as const).map(([format, label, hint]) => (
                      <button
                        key={format}
                        type="button"
                        role="menuitem"
                        onClick={() => void exportAs(format)}
                        className="flex w-full items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        <span>
                          <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">{label}</span>
                          <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">{hint}</span>
                        </span>
                        <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-400">.{format}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {canAppoint && (
              <GhostButton onClick={() => setShowEditors(true)}>
                <span className="inline-flex items-center gap-1.5"><UserCog className="h-3.5 w-3.5" />Editors</span>
              </GhostButton>
            )}
            {canImport && (
              <GhostButton onClick={() => setShowImport(true)}>
                <span className="inline-flex items-center gap-1.5"><Upload className="h-3.5 w-3.5" />Import JSON</span>
              </GhostButton>
            )}
            {canCreate && (
              <PrimaryButton onClick={() => setShowCreate(true)}>
                <span className="inline-flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" />New client</span>
              </PrimaryButton>
            )}
          </div>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Customers" value={summary.total} accent="text-indigo-600 dark:text-indigo-400" icon={Users}
          sub={summary.active.toLocaleString("en-IN") + " active · " + summary.inactive.toLocaleString("en-IN") + " inactive"}
          progress={share(summary.active)} barClass="bg-indigo-500" />
        <Kpi label="With phone" value={withPhone} accent="text-emerald-600 dark:text-emerald-400" icon={Phone}
          sub={pct(withPhone, summary.total) + " of the book reachable"} progress={share(withPhone)} barClass="bg-emerald-500" />
        <Kpi label="With email" value={withEmail} accent="text-sky-600 dark:text-sky-400" icon={Mail}
          sub={summary.noEmail.toLocaleString("en-IN") + " without an email"} progress={share(withEmail)} barClass="bg-sky-500" />
        <Kpi label="With GSTIN" value={withGstin} accent="text-amber-600 dark:text-amber-400" icon={BadgeCheck}
          sub={summary.noGstin.toLocaleString("en-IN") + " not registered"} progress={share(withGstin)} barClass="bg-amber-500" />
      </div>

      <AccountRequestsPanel />
      <ChangeRequestsPanel onOpen={(id) => setDrawerId(id)} />

      <SearchPanel
        list={list}
        filters={filters}
        options={options}
        total={summary.total}
        filtersOpen={filtersOpen}
        setFiltersOpen={setFiltersOpen}
        set={set}
        setState={setState}
        setCountry={setCountry}
        onClearAll={clearAll}
      />

      <CustomersTab list={list} sort={sort} setSort={setSort} onOpen={openRow} />

      {drawerId && (
        <CustomerDrawer
          customerId={drawerId}
          seed={seed}
          canEdit={canEdit}
          canManage={canManage}
          canDelete={canDelete}
          onClose={() => setDrawerId(null)}
          onSaved={() => { refresh(); }}
          onDeleted={(name) => {
            setDrawerId(null);
            refresh();
            setToast({ title: "Client deleted", message: '"' + name + '" is out of the Customer Master.' });
          }}
        />
      )}

      {showCreate && (
        <CreateCustomerModal
          open
          onClose={() => setShowCreate(false)}
          onCreated={onCreated}
          typeOptions={options.types}
          zoneOptions={zones}
        />
      )}
      {showEditors && <EditorsPanel open onClose={() => setShowEditors(false)} />}
      {showImport && (
        <ImportModal
          open
          onClose={() => setShowImport(false)}
          onDone={(res) => { setToast({ title: "Import complete", message: "Imported " + res.received.toLocaleString("en-IN") + " customers (" + res.inserted + " new, " + res.updated + " updated)" }); refresh(); }}
        />
      )}

      {toast && (
        <div role="status" className="fixed bottom-5 right-5 z-[110] flex max-w-sm items-start gap-3 rounded-2xl border border-emerald-200 bg-white p-4 shadow-2xl dark:border-emerald-900/60 dark:bg-zinc-950">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400"><Check className="h-4 w-4" /></span>
          <div className="min-w-0">
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">{toast.title}</p>
            <p className="mt-0.5 text-sm font-medium text-zinc-800 dark:text-zinc-200">{toast.message}</p>
          </div>
        </div>
      )}
    </div>
  );
}
