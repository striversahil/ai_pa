// inventory-summary.ts — the ONE stock roll-up. The inventory board's KPI
// strip (scoped to one category) and the category headers both call this, so
// a column can never disagree with the numbers above it.
// mirror: founder-os_frontend/src/hr/inventory.ts
export interface InventorySummaryRow {
  stockValue: number | null;
  lowStock: boolean;
  outOfStock: boolean;
  movementCount: number;
}

export interface InventorySummary {
  itemCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  movementCount: number;
  stockValue: number;
}

export function inventorySummary(items: readonly InventorySummaryRow[]): InventorySummary {
  let stockValue = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let movementCount = 0;
  for (const item of items) {
    stockValue += Number(item.stockValue) || 0;
    if (item.lowStock) lowStockCount += 1;
    if (item.outOfStock) outOfStockCount += 1;
    movementCount += Number(item.movementCount) || 0;
  }
  return {
    itemCount: items.length,
    lowStockCount,
    outOfStockCount,
    movementCount,
    stockValue: Math.round(stockValue * 100) / 100,
  };
}
