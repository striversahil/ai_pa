// digital-marketing/cache.ts — KV cache invalidator shared by ADS + Open Tasks.
export const DM_CACHE_PREFIX = 'digital-marketing:dashboard:';

export async function invalidateDigitalMarketingCache(): Promise<void> {
  try {
    const { cacheDel, cacheDelPrefix } = await import('../../shared/cache');
    await cacheDel(DM_CACHE_PREFIX.slice(0, -1));
    await cacheDelPrefix(DM_CACHE_PREFIX);
  } catch { /* best-effort */ }
}
