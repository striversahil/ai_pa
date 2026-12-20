"use client";
import { useState, useEffect, useCallback, useRef } from "react";

interface UseApiOptions {
  immediate?: boolean;
  pollIntervalMs?: number;
}

export function useApi<T>(fetcher: () => Promise<T>, options: UseApiOptions = {}) {
  const { immediate = true, pollIntervalMs } = options;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(immediate);
  const [error, setError] = useState<string | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const dataRef = useRef<T | null>(null);

  const run = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const result = await fetcherRef.current();
      dataRef.current = result;
      setData(result);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      if (!silent || dataRef.current === null) setLoading(false);
    }
  }, []);

  const refetch = useCallback(() => run(false), [run]);

  useEffect(() => {
    if (!immediate) return;
    void run(false);
    if (pollIntervalMs && pollIntervalMs > 0) {
      // Background polls never blank the screen or burn reads in hidden tabs.
      const id = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        void run(true);
      }, pollIntervalMs);
      return () => clearInterval(id);
    }
  }, [immediate, pollIntervalMs, run]);

  return { data, loading, error, refetch };
}
