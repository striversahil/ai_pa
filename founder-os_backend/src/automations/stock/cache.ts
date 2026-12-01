// cache.ts — stock KV keys + the ONE invalidator.
// Every stock write calls invalidateStock() (the list/detail themselves are not
// cached — they must reflect a just-posted movement on the next read).
import { cacheDelPrefix } from '../../shared/cache';

export const STOCK_OVERVIEW_KEY = 'stock:overview:v1';
export const STOCK_ABC_KEY = 'stock:abc:v1';
export const STOCK_DATA_KEY = 'stock:data:v3';

export async function invalidateStock(): Promise<void> {
  try {
    await cacheDelPrefix('stock:');
  } catch {
    /* cache is an optimisation only */
  }
}
