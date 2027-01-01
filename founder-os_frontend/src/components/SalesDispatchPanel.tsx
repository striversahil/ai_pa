"use client";

// SalesDispatchPanel — the sales team's side of the dispatch floor.
//
// The old CRM dashboard is the floor's full workflow (schedule → dispatch →
// confirm removals). Sales needs a narrower question: "which of MY region's
// orders are still owed, and which are done?" So this panel is two buckets:
//
//   Incomplete — everything still owed: undated → dated → dispatched, right up
//                until the payment process completes.
//   Completed  — legacy mirrored rows that were paid in full (`paid_status =
//                paid`, or a closed order with nothing outstanding). Orders
//                raised locally have no completion step yet, so they stay
//                under Incomplete.
//
// Viewing is open (founder decision 2026-12-08): everyone sees every region's
// orders through the region chips. An agent OPENS on their own roster region
// and the other regions stay closed until they click a chip. Acting on an
// order (promise dates etc.) stays own-region — the server enforces it, and
// the card/panel only offer actions on the agent's own region.
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Package,
  RefreshCw,
  Search,
  Truck,
} from "lucide-react";
import OrderPanel, { type PanelMode } from "@/crm/OrderPanel";
import { DispatchSkeleton } from "@/crm/DispatchSkeleton";
import { MemoSalesOrderCard } from "@/crm/SalesOrderCard";
import { istToday, useCrmOrders, useCrmSummary } from "@/crm/hooks";
import { useLiveQuery } from "@/hooks/useLiveData";
import { useSavedFilterViews } from "@/hooks/useSavedFilterViews";
import { fetchOrganizations, ORG_EVENTS } from "@/sales/organizations";
import type { CrmOrder, CrmSummary, SalesBucket, View } from "@/crm/types";
import { REGIONS } from "@/telecalling/regions";
import { ActiveFilterChips, ChangesBanner, FilterPopover, Pager, type ActiveChip, type FilterGroup, type FilterOption } from "@/components/ui";
import { BTN, CARD, LABEL, PILL } from "@/components/telecalling/surface";



const regionName = (id: string) => REGIONS.find((r) => r.id === id)?.name ?? "";
const STATUS_TABS: Array<{ key: View; label: string }> = [
  { key: "all", label: "All SOs" },
  { key: "dispatch-floor", label: "Today's Dispatches" },
  { key: "unscheduled", label: "To Schedule" },
  { key: "scheduled", label: "Scheduled" },
  { key: "dispatched", label: "Dispatched" },
  { key: "cancelled", label: "Cancelled" },
  { key: "source-deleted", label: "Source Deleted" },
];
function statusCount(view: View, counts?: CrmSummary): number {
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

export default function SalesDispatchPanel() {
  const today = istToday();
  const [bucket, setBucket] = useState<SalesBucket>("incomplete");
  const [statusView, setStatusView] = useState<View>("all");
  const [regions, setRegions] = useState<string[]>([]);
  const [orgs, setOrgs] = useState<string[]>([]);
  const [panel, setPanel] = useState<{ order: CrmOrder; mode: PanelMode } | null>(null);

  const regionParam = regions.join(",");
  const orgParam = orgs.join(",");
  // 50 per page; search runs on the server over every order in scope.
  // `surface=sales` asks the server for the sales-safe projection (no CRM
  // internal notes/reasons/audit) — enforced server-side for non-managers too.
  const list = useCrmOrders(statusView, regionParam, orgParam, "sales", bucket);
  const summary = useCrmSummary(regionParam, orgParam, statusView, bucket);
  const orgsLive = useLiveQuery(fetchOrganizations, { events: ORG_EVENTS, pollMs: 120_000 });
  const organizations = orgsLive.data?.organizations ?? [];
  const saved = useSavedFilterViews("sales-dispatch-filter-views");

  const viewer = list.data?.viewer ?? summary.data?.viewer;
  const isManager = !!viewer?.isManager;
  const canPromise = !!viewer?.canPromise;
  const canEditDetails = viewer?.canEditDetails !== false;
  const counts = summary.data?.counts;
  const orders = list.rows;
  const regionCounts = counts?.regions ?? {};
  const ownRegion = viewer?.region ?? "";
  // Agents may act only on their own region's orders (server-enforced).
  const canActOn = (order: CrmOrder) => canPromise && (isManager || String(order.region ?? "") === ownRegion);

  // Open an agent on their own region once, the first time the viewer
  // resolves; after that the filter they pick wins.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !viewer) return;
    seeded.current = true;
    if (!isManager && ownRegion) setRegions([ownRegion]);
  }, [viewer, isManager, ownRegion]);

  const regionFacets = counts?.facets?.regionCounts ?? {};
  const orgFacets = counts?.facets?.orgCounts ?? {};
  const regionOptions = useMemo<FilterOption[]>(() => {
    const out: FilterOption[] = REGIONS.map((r) => ({
      key: r.id as string,
      label: r.id,
      count: regionFacets[r.id] ?? regionCounts[r.id]?.[bucket] ?? 0,
      title: r.name,
    }));
    const unmapped = regionFacets[""] ?? regionCounts[""]?.[bucket] ?? 0;
    if (unmapped > 0) out.push({ key: "unmapped", label: "Unmapped", count: unmapped });
    return out;
  }, [regionFacets, regionCounts, bucket]);

  const orgOptions = useMemo<FilterOption[]>(() => {
    const out: FilterOption[] = organizations.map((o) => ({
      key: o.code,
      label: o.shortName || o.name || o.code,
      count: orgFacets[o.code] ?? counts?.orgs?.[o.code]?.[bucket] ?? 0,
    }));
    const unmapped = orgFacets[""] ?? counts?.orgs?.[""]?.[bucket] ?? 0;
    if (unmapped > 0) out.push({ key: "unmapped", label: "Unmapped", count: unmapped });
    return out;
  }, [organizations, orgFacets, counts, bucket]);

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
  const resetFilters = () => {
    setRegions([]);
    setOrgs([]);
  };

  const openPanel = (order: CrmOrder, mode: PanelMode) => setPanel({ order, mode });

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-bold tracking-tight text-[var(--text-primary)]">Dispatch</h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {isManager || !ownRegion
              ? "Every region's sales orders in one place. Incomplete runs until payment is complete; completed means paid in full."
              : `Opens on your region (${ownRegion}); pick another region to view its orders. Dispatch dates can be set on your region's orders.`}
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <span className={`${PILL} border-[var(--border-card)] bg-[var(--surface-sunken)] text-[var(--text-tertiary)]`}>
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            Live · {today}
          </span>
          <button onClick={() => { list.refresh(); summary.refresh(); }} className={BTN}>
            <RefreshCw className={`h-3.5 w-3.5 ${list.loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </header>

      {/* The counters are per-region, so they dim while the newly selected
          region loads instead of showing the previous region's numbers as if
          they were current (live polls refetch behind `refreshing`, no dim). */}
      <div
        aria-busy={summary.loading}
        className={`grid grid-cols-2 gap-3 transition-opacity duration-150 lg:grid-cols-4 ${summary.loading ? "opacity-50" : ""}`}
      >
        <Kpi label="Incomplete" value={counts?.incomplete ?? 0} icon={Package} accent="text-amber-600 dark:text-amber-400" />
        <Kpi label="Completed" value={counts?.completed ?? 0} icon={CheckCircle2} accent="text-emerald-600 dark:text-emerald-400" />
        <Kpi label="Due today" value={counts?.floorToday ?? 0} icon={Truck} accent="text-indigo-600 dark:text-indigo-400" />
        <Kpi label="Overdue" value={counts?.overdue ?? 0} icon={AlertTriangle} accent="text-rose-600 dark:text-rose-400" />
      </div>

      <div className="space-y-2">
        <nav className="flex w-full gap-1 overflow-x-auto rounded-xl border border-[var(--border-card)] bg-[var(--surface-soft)] p-1 sm:w-fit" aria-label="Dispatch bucket">
          {(["incomplete", "completed"] as SalesBucket[]).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBucket(b)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                bucket === b ? "bg-indigo-600 text-white shadow-sm" : "text-[var(--text-secondary)] hover:bg-[var(--bg-input)]"
              }`}
            >
              {b === "incomplete" ? "Incomplete" : "Completed"}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${bucket === b ? "bg-white/20" : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"}`}>
                {b === "incomplete" ? counts?.incomplete ?? 0 : counts?.completed ?? 0}
              </span>
            </button>
          ))}
        </nav>
        <nav className="flex gap-1 overflow-x-auto rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-1 md:flex-wrap" aria-label="Dispatch status">
          {STATUS_TABS.map((t) => {
            const count = statusCount(t.key, counts);
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setStatusView(t.key)}
                className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors md:min-h-0 ${
                  statusView === t.key ? "bg-indigo-600 text-white shadow-sm" : "text-[var(--text-secondary)] hover:bg-[var(--bg-input)]"
                }`}
              >
                {t.label}
                {count > 0 && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${statusView === t.key ? "bg-white/20" : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"}`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-0 max-w-xl flex-1 basis-full sm:min-w-[220px] sm:basis-auto">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input
            value={list.q}
            onChange={(e) => list.setQ(e.target.value)}
            placeholder="SO number, customer, ref no., note…"
            className="w-full rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] py-2 pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500"
          />
        </div>
        <FilterPopover
          title="Filter Dispatch"
          subtitle="Combine regions and business units in one place."
          groups={groups}
          activeCount={activeChips.length}
          onReset={resetFilters}
          savedViews={saved.views}
          onSaveView={(label) => saved.save(label, { status: "", groups: { regions, orgs } })}
          onApplyView={(v) => {
            setRegions(Array.isArray(v.groups?.regions) ? v.groups.regions : []);
            setOrgs(Array.isArray(v.groups?.orgs) ? v.groups.orgs : []);
          }}
          onDeleteView={saved.remove}
        />
        <div className="w-full text-left text-[11px] text-[var(--text-secondary)] sm:ml-auto sm:w-auto sm:text-right">
          <div>
            <span className="font-semibold text-[var(--text-primary)]">{list.total} order{list.total === 1 ? "" : "s"}</span>
            {" · "}
            <span className="font-semibold text-amber-600 dark:text-amber-400">{counts?.incomplete ?? 0} incomplete</span>
            {" · "}
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">{counts?.completed ?? 0} completed</span>
          </div>
          {list.q.trim() ? (
            <div className="text-[10px] text-[var(--text-tertiary)]">Searching every tab · {list.total} match{list.total === 1 ? "" : "es"}</div>
          ) : null}
        </div>
      </div>

      <ActiveFilterChips chips={activeChips} onClearAll={resetFilters} />

      {!!list.error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
          Could not load dispatch: {list.error instanceof Error ? list.error.message : String(list.error)}
        </div>
      )}

      <ChangesBanner count={list.changes} onRefresh={list.refresh} />

      {/* A region/bucket/search/page switch loads a DIFFERENT list while the
          hook keeps the previous payload on screen — the shimmer owns the slot
          instead of rows from the region we just left. Live events refetch
          behind `refreshing`, so this never blanks a live view. */}
      {list.loading ? (
        <DispatchSkeleton />
      ) : orders.length === 0 ? (
        <div className={`${CARD} p-10 text-center`}>
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {bucket === "completed" ? "Nothing completed yet" : "Nothing pending here"}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {bucket === "completed"
              ? "Orders raised here have no completion step yet, so nothing lands here — every sales order stays under Incomplete."
              : regions.length > 0
                ? `No incomplete orders in ${regions.map((r) => (r === "unmapped" ? "the unmapped bucket" : r)).join(", ")}.`
                : "No incomplete sales orders for this view."}
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-2.5">
            {orders.map((order) => (
              <MemoSalesOrderCard
                key={order.id}
                order={order}
                today={today}
                bucket={bucket}
                showRegion={regions.length !== 1 || regions[0] === "unmapped"}
                canPromise={canActOn(order)}
                onOpen={openPanel}
              />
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
          canWrite={canActOn(panel.order)}
          canEditDetails={canEditDetails}
          canViewInvoice={viewer?.canViewInvoice ?? false}
          promiseOnly={!viewer?.canWrite}
          salesView
          onClose={() => setPanel(null)}
          onChanged={() => {
            list.refresh();
            summary.refresh();
          }}
          invoiceGate={viewer?.invoiceGate ?? "enforce"}
        />
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  icon: Icon,
  accent,
}: {
  label: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}) {
  return (
    <div className={`${CARD} p-3`}>
      <div className="flex items-center justify-between">
        <span className={LABEL}>{label}</span>
        <Icon className={`h-3.5 w-3.5 ${accent}`} />
      </div>
      <div className={`mt-1 text-xl font-bold tabular-nums ${accent}`}>{value}</div>
    </div>
  );
}
