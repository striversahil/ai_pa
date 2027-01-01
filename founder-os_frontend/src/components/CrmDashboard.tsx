"use client";

// ─────────────────────────────────────────────────────────────────────────────
// CrmDashboard — the dispatch floor.
//
// Replaces the old department-desk control room (Overview / CRM Desk / Accounts
// / Dispatch / Procurement). The floor is ONE flow:
//
//   new SO → Unscheduled (red) → Schedule → Scheduled → Dispatch → Dispatched
//                                  ↘ partially scheduled   ↘ partially dispatched
//                                  ↘ reschedule (mandatory reason) when a date slips
//
// Tabs are workflow states, never Zoho statuses: Accounts / procurement data
// survives as search inside "All SOs". Everything here is a view over D1 rows
// synced from Zoho Books — Zoho stays read-only.
//
// Filter UI (2026-12-22): status tabs stay horizontal (master filter); regions
// + business units live in the shared Filters popover (sub filters) with active
// chips and local saved views.
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock,
  Package,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  Wallet,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import OrderPanel, { type PanelMode } from "@/crm/OrderPanel";
import { DispatchSkeleton } from "@/crm/DispatchSkeleton";
import { MemoOrderCard } from "@/crm/OrderCard";
import ScheduleWindow from "@/crm/ScheduleWindow";
import { istToday, useCrmOrders, useCrmSummary } from "@/crm/hooks";
import { useLiveQuery } from "@/hooks/useLiveData";
import { useSavedFilterViews } from "@/hooks/useSavedFilterViews";
import { fetchOrganizations, ORG_EVENTS } from "@/sales/organizations";
import type { CrmOrder, CrmSummary, View } from "@/crm/types";
import { ActiveFilterChips, ChangesBanner, FilterPopover, Pager, type ActiveChip, type FilterGroup, type FilterOption } from "@/components/ui";
import CrmCashPanel from "@/components/CrmCashPanel";
import { REGIONS } from "@/telecalling/regions";

const TABS: Array<{ key: View; label: string; icon: LucideIcon }> = [
  { key: "dispatch-floor", label: "Today's Dispatches", icon: Truck },
  { key: "unscheduled", label: "To Schedule", icon: CalendarClock },
  { key: "scheduled", label: "Scheduled", icon: Clock },
  { key: "dispatched", label: "Dispatched", icon: CheckCircle2 },
  { key: "cancelled", label: "Cancelled", icon: XCircle },
  { key: "source-deleted", label: "Source Deleted", icon: Trash2 },
  { key: "all", label: "All SOs", icon: Package },
];

const regionName = (id: string) => REGIONS.find((r) => r.id === id)?.name ?? "";

function viewCount(view: View, counts?: CrmSummary): number {
  if (!counts) return 0;
  switch (view) {
    case "dispatch-floor": return counts.tabFloor ?? 0;
    case "unscheduled": return counts.tabUnscheduled ?? 0;
    case "scheduled": return counts.tabScheduled ?? 0;
    case "dispatched": return counts.tabDispatched ?? 0;
    case "cancelled": return counts.tabCancelled ?? 0;
    case "source-deleted": return counts.deletedSource ?? 0;
    case "all": return counts.total ?? 0;
    default: return 0;
  }
}

export default function CrmDashboard() {
  const today = istToday();
  const [view, setView] = useState<View>("dispatch-floor");
  const [cashOpen, setCashOpen] = useState(false);
  const [regions, setRegions] = useState<string[]>([]);
  const [orgs, setOrgs] = useState<string[]>([]);
  const [panel, setPanel] = useState<{ order: CrmOrder; mode: PanelMode } | null>(null);
  const [calOpen, setCalOpen] = useState(false);

  const regionParam = regions.join(",");
  const orgParam = orgs.join(",");
  const list = useCrmOrders(view, regionParam, orgParam);
  const summary = useCrmSummary(regionParam, orgParam, view);
  const orgsLive = useLiveQuery(fetchOrganizations, { events: ORG_EVENTS, pollMs: 120_000 });
  const organizations = orgsLive.data?.organizations ?? [];
  const saved = useSavedFilterViews("crm-floor-filter-views");

  const orders = list.rows;
  const counts = summary.data?.counts;
  const viewer = summary.data?.viewer ?? list.data?.viewer ?? null;
  const canCash = viewer ? viewer.isManager : true;

  const regionOptions = useMemo<FilterOption[]>(() => {
    const fc = counts?.facets?.regionCounts ?? {};
    const out: FilterOption[] = REGIONS.map((r) => ({ key: r.id as string, label: r.id, count: fc[r.id] ?? 0, title: r.name }));
    const unmapped = fc[""] ?? 0;
    if (unmapped > 0 || (counts?.regions?.[""]?.total ?? 0) > 0) out.push({ key: "unmapped", label: "Unmapped", count: unmapped });
    return out;
  }, [counts]);

  const orgOptions = useMemo<FilterOption[]>(() => {
    const fc = counts?.facets?.orgCounts ?? {};
    const out: FilterOption[] = organizations.map((o) => ({
      key: o.code,
      label: o.shortName || o.name || o.code,
      count: fc[o.code] ?? 0,
    }));
    const unmapped = fc[""] ?? 0;
    if (unmapped > 0) out.push({ key: "unmapped", label: "Unmapped", count: unmapped });
    return out;
  }, [counts, organizations]);

  const groups: FilterGroup[] = [
    { key: "regions", label: "Regions", options: regionOptions, selected: regions, onChange: setRegions },
    ...(organizations.length > 0 || orgOptions.length > 0
      ? [{ key: "orgs", label: "Business units", options: orgOptions, selected: orgs, onChange: setOrgs }]
      : []),
  ];

  const activeChips: ActiveChip[] = [
    ...regions.map((r) => ({
      key: `region:${r}`,
      label: r === "unmapped" ? "Unmapped region" : `${r}${regionName(r) ? ` · ${regionName(r)}` : ""}`,
      onRemove: () => setRegions((prev) => prev.filter((x) => x !== r)),
    })),
    ...orgs.map((o) => {
      const label = organizations.find((x) => x.code === o)?.shortName || organizations.find((x) => x.code === o)?.name || o;
      return { key: `org:${o}`, label, onRemove: () => setOrgs((prev) => prev.filter((x) => x !== o)) };
    }),
  ];
  const activeCount = activeChips.length;

  const resetFilters = () => {
    setRegions([]);
    setOrgs([]);
  };

  const openPanel = (order: CrmOrder, mode: PanelMode) => {
    setCalOpen(false);
    setPanel({ order, mode });
  };

  const toggleCalendar = () => {
    if (calOpen) { setCalOpen(false); return; }
    setPanel(null);
    setCalOpen(true);
  };

  const toggleCash = () => {
    setCashOpen((open) => !open);
    setPanel(null);
    setCalOpen(false);
  };

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-6 text-zinc-900 md:px-8 dark:text-zinc-100">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Today&apos;s Dispatches</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Every sales order from Zoho Books, scheduled and dispatched from here. New orders land red — nothing ships until it is dated.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-500 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            Live · {today}
          </div>
          {canCash ? (
            <button
              onClick={toggleCash}
              aria-pressed={cashOpen}
              className={"inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-sm " +
                (cashOpen
                  ? "border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-500"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800")}
            >
              <Wallet className="h-3.5 w-3.5" />
              Dispatch cash
            </button>
          ) : null}
          {view === "dispatch-floor" && !cashOpen && (
            <button
              onClick={toggleCalendar}
              aria-pressed={calOpen}
              title="Scheduled orders in the upcoming days"
              className={"inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-sm cursor-pointer " +
                (calOpen
                  ? "border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-500"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800")}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Calendar
            </button>
          )}
          <button
            onClick={() => { list.refresh(); summary.refresh(); }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 shadow-sm hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${list.loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </header>

      {!cashOpen && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Kpi label="Due today" value={counts?.floorToday ?? 0} hint={itemHint(counts?.dueTodayItems)} accent="text-indigo-600 dark:text-indigo-400" icon={Truck} />
          <Kpi label="Overdue" value={counts?.overdue ?? 0} hint={itemHint(counts?.overdueItems)} accent="text-rose-600 dark:text-rose-400" icon={AlertTriangle} />
          <Kpi label="Unscheduled" value={counts?.tabUnscheduled ?? 0} accent="text-red-600 dark:text-red-400" icon={CalendarClock} />
          <Kpi label="Partially sched." value={counts?.partiallyScheduled ?? 0} title="Mixed stage: some lines are dated or dispatched while others are still open, so these SOs also appear in the other tabs." accent="text-amber-600 dark:text-amber-400" icon={Clock} />
          <Kpi label="Scheduled" value={counts?.tabScheduled ?? 0} accent="text-sky-600 dark:text-sky-400" icon={CalendarClock} />
          <Kpi label="Dispatched" value={counts?.tabDispatched ?? 0} accent="text-emerald-600 dark:text-emerald-400" icon={CheckCircle2} />
        </div>
      )}

      {cashOpen ? (
        <CrmCashPanel canWrite={canCash} />
      ) : (
        <>
          <nav className="flex flex-wrap gap-1 rounded-xl border border-zinc-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60" aria-label="Dispatch status">
            {TABS.map((t) => {
              const Icon = t.icon;
              const count = viewCount(t.key, counts);
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setView(t.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    view === t.key ? "bg-indigo-600 text-white shadow-sm" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                  {count > 0 && (
                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${view === t.key ? "bg-white/20" : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"}`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px] flex-1 max-w-xl">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                value={list.q}
                onChange={(e) => list.setQ(e.target.value)}
                placeholder="Search quote no., SO no., client, ref no., note…"
                className="w-full rounded-xl border border-zinc-200 bg-white py-2 pl-9 pr-3 text-xs shadow-sm outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900/60"
              />
            </div>
            <FilterPopover
              title="Filter Sales Orders"
              subtitle="Combine regions and business units in one place."
              groups={groups}
              activeCount={activeCount}
              onReset={resetFilters}
              savedViews={saved.views}
              onSaveView={(label) => saved.save(label, { status: "", groups: { regions, orgs } })}
              onApplyView={(v) => {
                setRegions(Array.isArray(v.groups?.regions) ? v.groups.regions : []);
                setOrgs(Array.isArray(v.groups?.orgs) ? v.groups.orgs : []);
              }}
              onDeleteView={saved.remove}
            />
            <div className="ml-auto text-right text-[11px] text-zinc-500 dark:text-zinc-400">
              <div>
                <span className="font-semibold text-zinc-700 dark:text-zinc-200">{list.total} order{list.total === 1 ? "" : "s"}</span>
                {" · "}
                <span className="font-semibold text-indigo-600 dark:text-indigo-400">{counts?.floorToday ?? 0} due today</span>
                {" · "}
                <span className="font-semibold text-rose-600 dark:text-rose-400">{counts?.overdue ?? 0} overdue</span>
              </div>
              {list.q.trim() ? (
                <div className="text-[10px] text-zinc-400">Searching every tab · {list.total} match{list.total === 1 ? "" : "es"}</div>
              ) : null}
            </div>
          </div>

          <ActiveFilterChips chips={activeChips} onClearAll={resetFilters} />

          {!!list.error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              Could not load the floor: {list.error instanceof Error ? list.error.message : String(list.error)}
            </div>
          )}

          <ChangesBanner count={list.changes} onRefresh={list.refresh} />

          {list.loading ? (
            <DispatchSkeleton />
          ) : orders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
              {view === "dispatch-floor"
                ? "Nothing due today — dated orders land here on their day."
                : view === "cancelled"
                  ? "No cancelled orders — full SO cancels and unavailable-line cancels land here."
                  : view === "source-deleted"
                    ? "No orders were dropped by Zoho. Nothing to confirm."
                    : "No orders in this view."}
            </div>
          ) : (
            <>
              <div className="space-y-2.5">
                {orders.map((order) => (
                  <MemoOrderCard key={order.id} order={order} today={today} view={view} onOpen={openPanel} />
                ))}
              </div>

              {list.total > 0 && (
                <Pager page={list.page} limit={list.limit} total={list.total} totalPages={list.totalPages} onPage={list.setPage} noun="orders" />
              )}
            </>
          )}

          {panel && (
            <OrderPanel
              order={panel.order}
              initialMode={panel.mode}
              canWrite
              canEditDetails
              canViewInvoice={list.data?.viewer?.canViewInvoice ?? false}
              onClose={() => setPanel(null)}
              onChanged={() => {
                list.refresh();
                summary.refresh();
              }}
              invoiceGate={list.data?.viewer?.invoiceGate ?? "enforce"}
            />
          )}
        </>
      )}
      {calOpen && view === "dispatch-floor" && !cashOpen && (
        <ScheduleWindow onClose={() => setCalOpen(false)} onOpen={(order) => openPanel(order, "view")} />
      )}
    </div>
  );
}

function Kpi({ label, value, hint, title, accent, icon: Icon }: { label: string; value: number; hint?: string; title?: string; accent: string; icon: LucideIcon }) {
  return (
    <div title={title} className="rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">{label}</span>
        <Icon className={`h-3.5 w-3.5 ${accent}`} />
      </div>
      <div className={`mt-1 flex items-baseline gap-1.5 text-xl font-semibold tabular-nums ${accent}`}>
        {value}
        {hint && <span className="text-[10px] font-medium tabular-nums text-zinc-400 dark:text-zinc-500">{hint}</span>}
      </div>
    </div>
  );
}

/** Orders stay the headline (one card = one order, like every other KPI);
 *  this is the item count the order pills show, so a two-line order reads
 *  "1 · 2 items" instead of a number that looks too small. */
function itemHint(items?: number): string | undefined {
  if (!items || items <= 0) return undefined;
  return `${items} item${items === 1 ? "" : "s"}`;
}
