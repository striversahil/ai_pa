"use client";

// owns the Debtors Tracker payload query: the "as of" range + the local
// collection-performance period, plus the echo-suppressed live refresh.
import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { getDebtorsTrackerData } from "./api";
import {
  addDaysIso, isLiveRange, loadStoredRange, normalizeRange, storeRange, type DebtorsRange,
} from "./range";
import {
  defaultPerformancePeriod, loadStoredPerformancePeriod, normalizePerformancePeriod,
  storePerformancePeriod, type PerformancePeriod,
} from "./performance-period";
import { todayIST } from "./promise";
import type { DebtorsTrackerPayload } from "./types";

/** Ignore socket echoes of our own writes inside this window (debounce is 1.5s). */
const ECHO_SUPPRESS_MS = 2000;

export interface UseDebtorsQueryResult {
  range: DebtorsRange;
  setRange: (next: DebtorsRange) => void;
  performancePeriod: PerformancePeriod;
  setPerformancePeriod: (next: PerformancePeriod) => void;
  /** Effective period sent to the API (follows the as-of range when set). */
  effectivePerformancePeriod: { from: string; to: string };
  /** True while the performance card is following the historical as-of range. */
  performanceLockedToRange: boolean;
  data: DebtorsTrackerPayload | null;
  loading: boolean;
  errorMsg: string | null;
  refresh: () => void;
  refreshAfterMutation: () => void;
}

export function useDebtorsQuery(): UseDebtorsQueryResult {
  const lastMutatedRef = useRef(0);
  // Loaded after mount so the static export never hydrates from localStorage.
  const [range, setRangeState] = useState<DebtorsRange>({ from: null, to: null });
  const [storedPerformance, setStoredPerformance] = useState<PerformancePeriod | null>(null);
  useEffect(() => {
    const stored = loadStoredRange();
    if (!isLiveRange(stored)) setRangeState(stored);
    setStoredPerformance(loadStoredPerformancePeriod());
  }, []);

  const setRange = (next: DebtorsRange) => {
    const normalized = normalizeRange(next);
    setRangeState(normalized);
    storeRange(normalized);
  };
  const performancePeriod = storedPerformance ?? defaultPerformancePeriod(todayIST());
  const setPerformancePeriod = (next: PerformancePeriod) => {
    const normalized = normalizePerformancePeriod(next);
    setStoredPerformance(normalized);
    storePerformancePeriod(normalized);
  };

  // A historical as-of comparison (from → to) drives the performance period
  // (opening at `from`, movement from+1..to) so the two never disagree.
  const performanceLockedToRange = !!range.from;
  const effectivePerformancePeriod = range.from
    ? { from: addDaysIso(range.from, 1), to: range.to ?? todayIST() }
    : { from: performancePeriod.from, to: performancePeriod.to };

  const fetchData = () => getDebtorsTrackerData({
    asOf: range.to,
    from: range.from,
    perfFrom: effectivePerformancePeriod.from,
    perfTo: effectivePerformancePeriod.to,
  });
  const dash = useLiveQuery<DebtorsTrackerPayload>(fetchData, {
    deps: [range.from, range.to, effectivePerformancePeriod.from, effectivePerformancePeriod.to],
    events: (e) => e.type === "debtors" && Date.now() - lastMutatedRef.current > ECHO_SUPPRESS_MS,
  });

  const refreshAfterMutation = () => {
    lastMutatedRef.current = Date.now();
    dash.refresh();
  };

  return {
    range,
    setRange,
    performancePeriod,
    setPerformancePeriod,
    effectivePerformancePeriod,
    performanceLockedToRange,
    data: dash.data ?? null,
    loading: dash.loading && !dash.data,
    errorMsg: dash.error ? String(dash.error) : null,
    refresh: dash.refresh,
    refreshAfterMutation,
  };
}
