// crm/hooks.ts — data + mutations for the dispatch floor.
//
// Reads are live: the backend auto-broadcasts `data-changed` for every
// mutating /api route and a typed `crm` event for sync + floor actions, so
// `useLiveDashboard` refetches without any per-view wiring. Mutations go
// through the API and then refresh — the server returns the refreshed order,
// so the panel never shows a stale lifecycle.
import { useCallback, useState } from "react";
import { useLiveDashboard } from "@/hooks/useLiveData";
import { usePagedQuery } from "@/hooks/usePagedQuery";
import { crmApi, ORDERS_URL, type CashResponse, type ListResponse, type ScheduleItemInput, type SummaryResponse } from "./api";
import type { CrmOrder, ScheduleWindow, View } from "./types";

/** One tab of orders, 50 per page with a server total + search over every
 *  order; live writes show the "N new changes" banner (never reload under
 *  the user). Counters stay live via useCrmSummary. */
export function useCrmOrders(view: View, region = "", org = "", surface?: "sales", bucket = "") {
  return usePagedQuery<CrmOrder, ListResponse>(ORDERS_URL, { events: ["crm"], filters: { view, region, org, surface, bucket } });
}

export function useCrmSummary(region = "", org = "", view: View | "" = "", bucket = "") {
  return useLiveDashboard<SummaryResponse>(() => crmApi.summary(region, org, view, bucket), { events: ["crm"], deps: [region, org, view, bucket], pollMs: 180_000 });
}

/** Scheduled lines in an inclusive IST day window — the floor's floating
 *  schedule calendar (2026-12-04). The window is always complete (never paged),
 *  and reads ride the same crm live event as the rest of the floor; the poll is
 *  only the safety net for a missed broadcast. */
export function useCrmSchedule(from: string, to: string) {
  return useLiveDashboard<ScheduleWindow>(() => crmApi.scheduleWindow(from, to), {
    events: ["crm"],
    deps: [from, to],
    pollMs: 180_000,
  });
}

/** Dispatch cash ledger. Written under the `accounts` live event (the ledger's
 *  bus), so an entry booked on one floor screen lands on every other screen. */
export function useCrmCash() {
  return useLiveDashboard<CashResponse>(() => crmApi.cash(), { events: ["accounts"], pollMs: 120_000 });
}

/** IST calendar day (YYYY-MM-DD) — the floor runs on IST, never UTC. */
export function istToday(): string {
  return new Date(Date.now() + (5 * 60 + 30) * 60 * 1000).toISOString().slice(0, 10);
}

/** Add N days to a YYYY-MM-DD string (pure date math, no timezone drift). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface ActionState {
  busy: boolean;
  error: string | null;
}

/**
 * One mutation runner shared by all three drawers: it flips a busy flag,
 * surfaces the server's message verbatim (they're written for humans) and
 * asks the caller to refresh on success.
 */
export function useCrmAction(onDone?: (order: CrmOrder) => void) {
  const [state, setState] = useState<ActionState>({ busy: false, error: null });

  const run = useCallback(
    async (fn: () => Promise<{ order: CrmOrder }>) => {
      setState({ busy: true, error: null });
      try {
        const res = await fn();
        setState({ busy: false, error: null });
        onDone?.(res.order);
        return res.order;
      } catch (e: any) {
        setState({ busy: false, error: String(e?.message || e) });
        return null;
      }
    },
    [onDone],
  );

  const schedule = useCallback(
    (id: string, items: ScheduleItemInput[], soReason?: string | null) =>
      run(() => crmApi.schedule(id, items, soReason)),
    [run],
  );

  /** Promise dates — sales agents (own region) + floor. */
  const promise = useCallback(
    (id: string, items: ScheduleItemInput[], soReason?: string | null) =>
      run(() => crmApi.promise(id, items, soReason)),
    [run],
  );

  const reschedule = useCallback(
    (id: string, items: Array<{ itemId: string; date: string }>, reason: string) =>
      run(() => crmApi.reschedule(id, items, reason)),
    [run],
  );

  const dispatch = useCallback(
    (
      id: string,
      items: Array<{ itemId: string; qty?: number | null }>,
      proof?: { invoiceId: string | null; beforeId: string | null; afterId: string | null; transportId: string | null; courierId: string | null; packingListId: string | null } | null,
    ) => run(() => crmApi.dispatch(id, items, proof)),
    [run],
  );

  const confirmRemoval = useCallback(
    async (id: string) => {
      setState({ busy: true, error: null });
      try {
        await crmApi.confirmSourceDeletion(id);
        setState({ busy: false, error: null });
        return true;
      } catch (e: any) {
        setState({ busy: false, error: String(e?.message || e) });
        return false;
      }
    },
    [],
  );

  const updateAddresses = useCallback(
    (id: string, addresses: { billingAddress?: string; shippingAddress?: string }) =>
      run(() => crmApi.updateAddresses(id, addresses)),
    [run],
  );

  const updatePackaging = useCallback(
    (id: string, payload: { charge: number; note?: string; gstPct?: number }) =>
      run(() => crmApi.updatePackaging(id, payload)),
    [run],
  );

  const amendItems = useCallback(
    (
      id: string,
      payload: {
        qtyChanges: Array<{ itemId: string; qty: number }>;
        nameChanges: Array<{ itemId: string; name: string }>;
        removals: Array<{ itemId: string }>;
        additions: Array<{ name: string; qty: number; unit?: string | null; rate?: number | null }>;
        reason: string;
      },
    ) => run(() => crmApi.amendItems(id, payload)),
    [run],
  );

  const cancelLocal = useCallback(
    (id: string, reason: string) => run(() => crmApi.cancelLocal(id, reason)),
    [run],
  );

  const cancelItems = useCallback(
    (id: string, entries: Array<{ itemId: string; qty?: number | null }>, reason: string) =>
      run(() => crmApi.cancelItems(id, entries, reason)),
    [run],
  );

  const reopen = useCallback((id: string) => run(() => crmApi.reopen(id)), [run]);

  return { ...state, schedule, promise, reschedule, dispatch, confirmRemoval, updateAddresses, updatePackaging, amendItems, cancelItems, cancelLocal, reopen };
}
