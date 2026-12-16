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
import type { CrmOrder, SalesBucket } from "@/crm/types";
import { REGIONS } from "@/telecalling/regions";
import { ChangesBanner, Pager, TabBar } from "@/components/ui";
import { BTN, CARD, LABEL, PILL } from "@/components/telecalling/surface";



const regionName = (id: string) => REGIONS.find((r) => r.id === id)?.name ?? "";

export default function SalesDispatchPanel() {
  const today = istToday();
  const [bucket, setBucket] = useState<SalesBucket>("incomplete");
  const [region, setRegion] = useState("");
  const [panel, setPanel] = useState<{ order: CrmOrder; mode: PanelMode } | null>(null);

  // 50 per page; search runs on the server over every order in scope.
  const list = useCrmOrders(bucket, region);
  const summary = useCrmSummary(region);

  const viewer = list.data?.viewer ?? summary.data?.viewer;
  const isManager = !!viewer?.isManager;
  const canPromise = !!viewer?.canPromise;
  const counts = summary.data?.counts;
  const orders = list.rows;
  const regionCounts = counts?.regions ?? {};
  const ownRegion = viewer?.region ?? "";
  // Agents may act only on their own region's orders (server-enforced).
  const canActOn = (order: CrmOrder) => canPromise && (isManager || String(order.region ?? "") === ownRegion);

  // Open an agent on their own region once, the first time the viewer
  // resolves; after that the chip they pick wins.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !viewer) return;
    seeded.current = true;
    if (!isManager && ownRegion) setRegion(ownRegion);
  }, [viewer, isManager, ownRegion]);

  const chips = useMemo<Array<{ key: string; label: string; count: number }>>(() => {
    const items: Array<{ key: string; label: string; count: number }> = [
      {
        key: "",
        label: "All regions",
        count: REGIONS.reduce((sum, r) => sum + (regionCounts[r.id]?.[bucket] ?? 0), 0) + (regionCounts[""]?.[bucket] ?? 0),
      },
      ...REGIONS.map((r) => ({ key: r.id, label: r.id, count: regionCounts[r.id]?.[bucket] ?? 0 })),
    ];
    const unmapped = regionCounts[""]?.[bucket] ?? 0;
    if (unmapped > 0) items.push({ key: "unmapped", label: "Unmapped", count: unmapped });
    return items;
  }, [regionCounts, bucket]);

  const openPanel = (order: CrmOrder, mode: PanelMode) => setPanel({ order, mode });

  const regionControls: React.ReactNode = (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((chip) => {
        const activeChip = region === chip.key;
        return (
          <button
            key={chip.key || "all"}
            type="button"
            onClick={() => setRegion(chip.key)}
            title={chip.key && chip.key !== "unmapped" ? regionName(chip.key) : undefined}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition-colors ${
              activeChip
                ? "border-transparent bg-[var(--color-brand-indigo)] text-white"
                : "border-[var(--border-card)] bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {chip.label}
            {!isManager && chip.key === ownRegion && ownRegion && (
              <span className={`text-[9px] font-semibold uppercase ${activeChip ? "text-white/80" : "text-[var(--text-tertiary)]"}`}>yours</span>
            )}
            <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${activeChip ? "bg-white/25 text-white" : "bg-[var(--surface-soft)] text-[var(--text-tertiary)]"}`}>
              {chip.count}
            </span>
          </button>
        );
      })}
    </div>
  );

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
        <div className="flex items-center gap-2">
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabBar
          ariaLabel="Dispatch buckets"
          items={[
            { key: "incomplete", label: "Incomplete", icon: "📦", count: counts?.incomplete ?? 0, tone: "danger" },
            { key: "completed", label: "Completed", icon: "✅", count: counts?.completed ?? 0 },
          ]}
          active={bucket}
          onChange={(k) => setBucket(k as SalesBucket)}
        />
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-tertiary)]" />
          <input
            value={list.q}
            onChange={(e) => list.setQ(e.target.value)}
            placeholder="SO number, customer, EST no…"
            className="w-64 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Region chips — every reader; an agent opens on their own region. */}
      {regionControls}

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
              : region
                ? `No incomplete orders in ${region === "unmapped" ? "the unmapped bucket" : region}.`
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
                showRegion={!region || region === "unmapped"}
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
          promiseOnly={!viewer?.canWrite}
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
