'use client';

import { useEffect } from 'react';

/** Stale-while-revalidate follow-up: the server paints the last good snapshot
 *  immediately (`meta.swrPending`) and refreshes in the background; pull the
 *  fresh copy once shortly after. */
export function useSwrRefresh(meta: { swrPending?: boolean } | null | undefined, refresh: () => void, delayMs = 3000): void {
  const pending = !!meta?.swrPending;
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(refresh, delayMs);
    return () => clearTimeout(t);
  }, [pending, refresh, delayMs]);
}
