'use client';
// useHeldSaves — keeps a server-confirmed save on screen until every list
// reload has caught up with it (fix 2026-12-17: saves "undoing themselves").
//
// A queue reload that left the server before the save lands after it and
// replaces the whole payload with the older copy. Each confirmed save is held
// here; whenever the lists change, a held row whose on-screen copy is older
// (or missing) is spliced back in, and released once the server copy is at
// least as new. Only server-confirmed rows are held — never an optimistic
// paint — so a failed save can never be kept on screen.
import { useCallback, useEffect, useRef } from 'react';
import type { Enquiry } from '../types';
import { isOlderCopy } from '@/enquiry/merge';

const HOLD_MS = 2 * 60_000;

export function useHeldSaves(
  findRow: (id: string) => Enquiry | null,
  spliceRow: (row: Enquiry) => void,
  lists: unknown[],
): (row: Enquiry) => void {
  const held = useRef(new Map<string, { row: Enquiry; at: number }>());
  const hold = useCallback((row: Enquiry) => {
    if (row?.id) held.current.set(row.id, { row, at: Date.now() });
  }, []);
  useEffect(() => {
    const now = Date.now();
    for (const [id, h] of [...held.current]) {
      const shown = findRow(id);
      if (shown && !isOlderCopy(h.row, shown)) { held.current.delete(id); continue; }
      if (now - h.at > HOLD_MS) { held.current.delete(id); continue; }
      spliceRow(h.row);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, lists);
  return hold;
}
