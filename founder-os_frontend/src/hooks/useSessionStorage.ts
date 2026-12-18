'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SetStateAction } from 'react';

/** sessionStorage-backed state (Sales Lead Engine view persistence, 2026-12-18).
 *  Survives list ↔ detail, pane switches, tab switches and reloads in the same
 *  browser tab; a new tab starts clean. Same read-on-mount contract as
 *  useLocalStorage so SSR never reads window. */
export function useSessionStorage<T>(key: string, initialValue: T): [T, (value: SetStateAction<T>) => void] {
  const [storedValue, setStoredValue] = useState<T>(initialValue);

  useEffect(() => {
    try {
      const item = sessionStorage.getItem(key);
      if (item !== null) setStoredValue(JSON.parse(item) as T);
    } catch { /* private mode / malformed value — keep defaults */ }
  }, [key]);

  const setValue = useCallback((value: SetStateAction<T>) => {
    setStoredValue((prev) => {
      const next = typeof value === 'function' ? (value as (p: T) => T)(prev) : value;
      try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore quota */ }
      return next;
    });
  }, [key]);

  return [storedValue, setValue];
}
