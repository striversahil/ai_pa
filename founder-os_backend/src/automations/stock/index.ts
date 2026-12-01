// index.ts — the Stock automation module surface.
// The dashboard reads /api/stock/* (Worker); this module keeps the automation
// contract alive for the session data endpoint.
import type { AutomationContext } from '../../modules/automation/types';
import { getOverview } from './service';
import { listLocations } from './locations';

export { getOverview } from './service';
export { listLocations } from './locations';
export { postMovements, approveMovement, voidMovement, reserveStock, releaseReservation } from './movements';
export { createStockItem, updateStockItem } from './items';
export { recalcStock } from './recalc';

export async function handler(_ctx: AutomationContext): Promise<void> {
  await getOverview();
}

/** Dashboard data provider — GET /api/session/stock/data (summary only). */
export async function data(_ctx?: AutomationContext): Promise<unknown> {
  const [overview, locations] = await Promise.all([getOverview(), listLocations()]);
  return { overview, locations, generatedAt: new Date().toISOString() };
}
