// hr/inventory.ts — stock roll-up mirrored from the backend so the inventory
// board's KPI strip and a category column always agree.
// mirror: founder-os_backend/src/automations/human-resources/inventory-summary.ts
import type { HrInventoryItem, HrInventorySummary } from "./types";

export function inventorySummary(items: readonly HrInventoryItem[]): HrInventorySummary {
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

export function stockTone(item: HrInventoryItem): "out" | "low" | "ok" {
  if (item.outOfStock) return "out";
  if (item.lowStock) return "low";
  return "ok";
}
