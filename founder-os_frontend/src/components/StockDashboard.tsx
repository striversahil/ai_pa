"use client";

// StockDashboard.tsx — Stock is PRODUCT LINE inventory: every variant is a
// KYP product + validated specs, every movement points at that variant.
// All lists are server-paged/filtered; the KPI strip is one cached aggregate.
import React from "react";
import { ArrowRightLeft, Calculator, Download, PackagePlus, RefreshCw } from "lucide-react";
import { useAuth } from "@/auth/AuthContext";
import { TabBar } from "@/components/ui/TabBar";
import { ChangesBanner, Pager } from "@/components/ui/Pager";
import { ghostBtn, panel, primaryBtn } from "@/components/ui/tokens";
import { stockApi } from "@/stock/api";
import { useStockCatalog, useStockItems, useStockLocations, useStockOverview } from "@/stock/hooks";
import { specToExpr } from "@/stock/spec-expr";
import { fmtQty } from "@/stock/format";
import type { StockLine } from "@/stock/types";
import { OverviewCards } from "./stock/OverviewCards";
import { InventoryTable } from "./stock/InventoryTable";
import { MovementsTab } from "./stock/MovementsTab";
import { LocationsTab } from "./stock/LocationsTab";
import { StockFilters, EMPTY_STOCK_FILTERS, activeFilterCount, type StockFilterState } from "./stock/StockFilters";
import { ItemDrawer } from "./stock/ItemDrawer";
import { MovementDrawer } from "./stock/MovementDrawer";
import { ErrorLine } from "./stock/shared";

type Tab = "inventory" | "movements" | "reorder" | "locations";

export default function StockDashboard() {
  const { me } = useAuth();
  const canEdit = !!me && (!!me.isAdmin || (me.scopes ?? []).includes("stock"));
  const overview = useStockOverview();
  const catalog = useStockCatalog();
  const locations = useStockLocations();

  const [tab, setTab] = React.useState<Tab>("inventory");
  const [filters, setFilters] = React.useState<StockFilterState>(EMPTY_STOCK_FILTERS);
  const [reorderFilters, setReorderFilters] = React.useState<StockFilterState>({ ...EMPTY_STOCK_FILTERS, sort: "pending" });
  const [itemDrawer, setItemDrawer] = React.useState<{ id: string | null } | null>(null);
  const [moveFor, setMoveFor] = React.useState<{ preset: StockLine | null } | null>(null);
  const [busy, setBusy] = React.useState("");
  const [err, setErr] = React.useState("");

  const catalogData = catalog.data;
  const products = catalogData?.products ?? [];
  const locRows = locations.data?.rows ?? [];
  const categories = React.useMemo(
    () => [...new Set([...((catalogData?.categories ?? []) as string[]), ...products.map((p) => p.category)])].filter(Boolean).sort(),
    [catalogData, products],
  );

  const specExprs = (f: StockFilterState) => f.specs.filter((s) => s.key.trim() && s.value.trim()).map(specToExpr);
  const inventoryFilters = React.useMemo(
    () => ({
      category: filters.category || undefined,
      product: filters.product || undefined,
      status: filters.status || undefined,
      sort: filters.sort || "sku",
      location: filters.location || undefined,
      spec: specExprs(filters),
    }),
    [filters],
  );
  const reorderQuery = React.useMemo(
    () => ({
      category: reorderFilters.category || undefined,
      product: reorderFilters.product || undefined,
      status: "reorder" as const,
      sort: "pending",
      spec: specExprs(reorderFilters),
    }),
    [reorderFilters],
  );

  const list = useStockItems(inventoryFilters, tab === "inventory");
  const reorder = useStockItems(reorderQuery, tab === "reorder");
  const current = tab === "reorder" ? reorder : list;

  const refreshAll = () => {
    overview.refresh(); locations.refresh(); list.refresh(); reorder.refresh();
  };

  const recalc = async () => {
    setBusy("recalc"); setErr("");
    try { await stockApi.recalc(); refreshAll(); }
    catch (e: any) { setErr(String(e?.message ?? "recalc failed")); }
    finally { setBusy(""); }
  };

  const openItem = (id: string | null) => { setMoveFor(null); setItemDrawer({ id }); };
  const openMove = (preset: StockLine | null) => { setItemDrawer(null); setMoveFor({ preset }); };

  const tabs = [
    { key: "inventory" as const, label: "Inventory", count: overview.data?.items ?? null },
    { key: "movements" as const, label: "Movements", icon: "🔄" },
    { key: "reorder" as const, label: "Reorder", icon: "📋", count: (overview.data?.out ?? 0) + (overview.data?.low ?? 0) || null, tone: "danger" as const },
    { key: "locations" as const, label: "Locations", count: locRows.length || null },
  ];

  const filtersBar = tab === "inventory" || tab === "reorder";
  const shownFilters = tab === "reorder" ? reorderFilters : filters;

  return (
    <div className="space-y-4 p-1">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-[var(--text-primary)]">Stock</h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Product Line variants · {fmtQty(products.length)} products · {fmtQty(overview.data?.items ?? 0)} variants · {fmtQty(locRows.length)} locations
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={ghostBtn} onClick={() => { overview.refresh(); list.refresh(); }} title="Refresh">
            <RefreshCw size={13} className={overview.refreshing ? "animate-spin" : ""} /> Refresh
          </button>
          <a className={ghostBtn} href={stockApi.exportUrl(inventoryFilters)} target="_blank" rel="noreferrer">
            <Download size={13} /> Export CSV
          </a>
          {me?.isAdmin ? (
            <button type="button" className={ghostBtn} disabled={busy === "recalc"} onClick={recalc} title="Rebuild balances/costs from the movement ledger">
              <Calculator size={13} /> Recalc
            </button>
          ) : null}
          {canEdit ? (
            <>
              <button type="button" className={ghostBtn} onClick={() => openMove(null)}><ArrowRightLeft size={13} /> Movement</button>
              <button type="button" className={primaryBtn} onClick={() => openItem(null)}><PackagePlus size={13} /> New variant</button>
            </>
          ) : null}
        </div>
      </div>

      <OverviewCards data={overview.data} />
      <ErrorLine>{err}{overview.error ? " Overview failed to load — retry." : ""}</ErrorLine>

      <TabBar items={tabs} active={tab} onChange={setTab} variant="segmented" />

      {filtersBar ? (
        <div className={panel + " p-3"}>
          <StockFilters
            value={shownFilters}
            onChange={tab === "reorder" ? setReorderFilters : setFilters}
            categories={categories}
            products={products}
            locations={locRows}
            showStatus={tab === "inventory"}
          />
        </div>
      ) : null}

      {tab === "inventory" || tab === "reorder" ? (
        <div className={panel + " overflow-hidden"}>
          <ChangesBanner count={current.changes} onRefresh={current.refresh} />
          {current.error ? (
            <div className="p-6 text-center text-xs text-[var(--color-danger)]">Inventory failed to load — <button type="button" className={ghostBtn} onClick={current.refresh}>Retry</button></div>
          ) : (
            <InventoryTable
              rows={current.rows}
              loading={current.loading}
              catalog={products}
              onOpen={openItem}
              onMove={(r) => openMove(r)}
              canEdit={canEdit}
              reorder={tab === "reorder"}
            />
          )}
          <div className="border-t border-[var(--border-card)] px-3 py-2">
            <Pager page={current.page} limit={current.limit} total={current.total} totalPages={current.totalPages} onPage={current.setPage} noun="variants" />
          </div>
          {activeFilterCount(shownFilters) ? (
            <div className="border-t border-[var(--border-card)] px-3 py-1.5 text-[10px] text-[var(--text-tertiary)]">
              {activeFilterCount(shownFilters)} filter{activeFilterCount(shownFilters) === 1 ? "" : "s"} active · {fmtQty(current.total)} matching variants
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "movements" ? <MovementsTab canEdit={canEdit} /> : null}
      {tab === "locations" ? <LocationsTab canEdit={canEdit} /> : null}

      {itemDrawer ? (
        <ItemDrawer
          itemId={itemDrawer.id}
          catalog={catalogData}
          canEdit={canEdit}
          onClose={() => setItemDrawer(null)}
          onSaved={refreshAll}
          onMove={(r) => openMove(r)}
        />
      ) : null}

      {moveFor ? (
        <MovementDrawer
          catalog={catalogData}
          locations={locRows}
          preset={moveFor.preset}
          onClose={() => setMoveFor(null)}
          onSaved={refreshAll}
        />
      ) : null}
    </div>
  );
}
