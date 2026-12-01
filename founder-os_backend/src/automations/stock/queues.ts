// queues.ts — stock predicates kept as the public vocabulary.
// Mirror: founder-os_frontend/src/stock/queue.ts (same names + semantics).
// Math lives in pure.ts (single source); this file re-exports it.
import { roundUpToMoq, stockStatus } from './pure';

export type StockStatus = 'out' | 'low' | 'ok';
export { stockStatus, roundUpToMoq };

export function isLowStock(available: number, reorderLevel: number): boolean {
  return stockStatus(available, reorderLevel) === 'low';
}

export function isOutOfStock(available: number): boolean {
  return available <= 0;
}

export function needsReorder(available: number, reorderLevel: number): boolean {
  return available <= reorderLevel;
}

/** Suggested PO qty: fill to max (or 2x reorder when max unset). */
export function suggestedOrder(available: number, maxLevel: number, reorderLevel: number): number {
  const target = maxLevel > 0 ? maxLevel : reorderLevel * 2;
  return Math.max(0, Math.ceil(target - available));
}

/** Fill-to-max, rounded up to the MOQ multiple — never stored as a movement. */
export function suggestedOrderWithMoq(available: number, maxLevel: number, reorderLevel: number, moq: number): number {
  const target = maxLevel > 0 ? maxLevel : reorderLevel * 2;
  if (target <= 0) return 0;
  return roundUpToMoq(target - available, moq);
}

/** Same fill-to-max suggestion as the dashboard's Reorder tab (0 when no target). */
export function pendingToOrder(available: number, maxLevel: number, reorderLevel: number, moq: number): number {
  return suggestedOrderWithMoq(available, maxLevel, reorderLevel, moq);
}

export function isDeadStock(deadDays: number, threshold = 90): boolean {
  return deadDays >= threshold;
}
