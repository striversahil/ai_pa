// invalidate.ts — Customer Master cache invalidation (one home, no cycles).
import { cacheDel, cacheDelPrefix } from '../../shared/cache';
import { invalidateMasterSummaries } from './list-query';

/** Legacy whole-book payload key (rows left the payload 2026-11-21). */
export const MASTER_CACHE_KEY = 'master:data:v2';

export async function invalidateMasterDataCache(): Promise<void> {
  await Promise.all([
    cacheDel(MASTER_CACHE_KEY),
    invalidateMasterSummaries(),
    cacheDelPrefix('zoho:segments'),
  ]);
}
