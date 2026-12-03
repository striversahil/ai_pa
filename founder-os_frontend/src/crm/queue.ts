// crm/queue.ts — which order sits in which tab.
//
// MIRROR of `founder-os_backend/src/modules/crm/queues.ts`. Same names, same
// semantics — change both together (guard: scripts/guards/crm-lifecycle.test.mjs).
//
// Tabs are workflow states, not Zoho statuses: Accounts / procurement data
// survives as search + filters inside "All SOs" rather than separate desks.
import { countDueToday, isOrderOverdue, isOverdueItem, type ItemLike } from "./lifecycle";
import type { Lifecycle, View } from "./types";

export interface ViewOrder {
  lifecycle: Lifecycle;
  sourceState: "active" | "deleted_source";
  items: readonly ItemLike[];
  /** Zoho statuses — only the sales bucket predicates read these. */
  status?: string;
  orderStatus?: string;
  paidStatus?: string;
}

const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** Payment finished? `paid_status === 'paid'` is the signal; a closed order
 *  with no payment flag counts as finished too. A partially-paid closed order
 *  stays INCOMPLETE. Mirror: backend crm/queues.ts. */
export function isPaymentComplete(order: Pick<ViewOrder, "status" | "orderStatus" | "paidStatus">): boolean {
  const paid = lower(order.paidStatus);
  const orderStatus = lower(order.orderStatus);
  if (paid === "paid") return true;
  if (paid === "partially_paid") return false;
  return orderStatus === "closed";
}

/** Which sales bucket the order sits in (null = neither: cancelled/deleted). */
export function salesBucket(order: ViewOrder): "incomplete" | "completed" | null {
  if (order.sourceState !== "active") return null;
  const status = lower(order.status);
  if (status === "cancelled" || status === "void" || order.lifecycle === "cancelled") return null;
  return isPaymentComplete(order) ? "completed" : "incomplete";
}

/** Partially cancelled: some lines cancelled as unavailable, live work remains.
 *  MIRROR of backend `src/modules/crm/queues.ts` — change both together. */
export function isPartiallyCancelled(order: Pick<ViewOrder, "lifecycle" | "items">): boolean {
  if (order.lifecycle === "cancelled") return false;
  const items = order.items || [];
  return items.some((it) => !!(it as any)?.removedAt) && items.some((it) => !(it as any)?.removedAt);
}

export function orderMatchesView(order: ViewOrder, view: View, today: string): boolean {
  const items = order.items || [];
  // Membership is per ITEM, not per lifecycle bucket: an order with one
  // dispatched, one dated and one undated item is still open in all three
  // states, so it shows in Unscheduled, Scheduled and Dispatched alike.
  const live = order.sourceState === "active" && order.lifecycle !== "cancelled";
  // Removed lines stay in DB for audit but never count as live work.
  const open = items.filter((it) => !(it as any)?.removedAt);
  const someItem = (state: "unscheduled" | "scheduled" | "dispatched") =>
    open.some((it) => it.dispatchState === state);
  switch (view) {
    case "source-deleted":
      return order.sourceState === "deleted_source";
    case "dispatch-floor": {
      if (!live) return false;
      if (order.lifecycle === "dispatched") return false;
      return countDueToday(open, today) > 0 || isOrderOverdue(open, today);
    }
    case "unscheduled":
      // No items captured yet counts as unscheduled — nothing ships undated.
      return live && (open.length === 0 || someItem("unscheduled"));
    case "scheduled":
      return live && someItem("scheduled");
    case "dispatched":
      // At least one line already went out - or every line is settled by a
      // dispatch/remainder-cancel, so the order lifecycle itself concludes it
      // (shipped qty survives a full-remainder cancel, which removes the line
      // from open).
      return live && (someItem("dispatched") || order.lifecycle === "dispatched");
    case "cancelled":
      // Fully floor-cancelled OR partially line-cancelled (some lines
      // removed as unavailable, live work remains).
      return order.sourceState === "active" && (order.lifecycle === "cancelled" || isPartiallyCancelled(order));
    case "all":
      return order.sourceState === "active";
    // Unified Sales → Dispatch buckets. Incomplete keeps the whole pipeline
    // (undated, dated, dispatched-not-paid); Completed is fully paid only.
    case "incomplete":
      return salesBucket(order) === "incomplete";
    case "completed":
      return salesBucket(order) === "completed";
    default:
      return false;
  }
}

export function earliestCommittedDate(items: readonly ItemLike[]): string {
  let min = "";
  for (const it of items || []) {
    if ((it as any)?.removedAt) continue;
    if (it.dispatchState !== "scheduled") continue;
    const d = String(it.tentativeDispatchDate || "");
    if (!d) continue;
    if (!min || d < min) min = d;
  }
  return min;
}

export interface OrderFlags {
  overdue: boolean;
  dueToday: number;
  canSchedule: boolean;
  canDispatch: boolean;
}

export function orderFlags(order: ViewOrder, today: string): OrderFlags {
  const items = order.items || [];
  const open = items.filter((it) => !(it as any)?.removedAt);
  return {
    overdue: isOrderOverdue(open, today),
    dueToday: countDueToday(open, today),
    canSchedule:
      order.sourceState === "active" &&
      order.lifecycle !== "cancelled" &&
      open.some((it) => it.dispatchState === "unscheduled"),
    canDispatch:
      order.sourceState === "active" &&
      order.lifecycle !== "cancelled" &&
      open.some((it) => it.dispatchState === "scheduled"),
  };
}

/**
 * Floor counters for ONE order — the single source for the "Due today" /
 * "Overdue" KPI cards AND the "Today's Dispatches" tab badge.
 *
 * `dueToday` and `overdue` describe different LINES, so one order can satisfy
 * both; they must never be added together (that over-counted the badge while
 * the list — a union — rendered the order once). `onFloor` is that union, so
 * the badge equals the rendered rows by construction. Only live (active,
 * non-cancelled) orders count, and removed lines never do.
 *
 * MIRROR of `founder-os_backend/src/modules/crm/queues.ts` — change both together.
 */
export interface FloorRowFlags {
  dueToday: boolean;
  overdue: boolean;
  /** Item counts behind the two booleans (the KPI cards' "N items" hint). */
  dueTodayItems: number;
  overdueItems: number;
  /** True when the order belongs in the "Today's Dispatches" list. */
  onFloor: boolean;
}

export function floorRowFlags(order: ViewOrder, today: string): FloorRowFlags {
  const live = order.sourceState === "active" && order.lifecycle !== "cancelled";
  const open = (order.items || []).filter((it) => !(it as any)?.removedAt);
  const flags = orderFlags(order, today);
  return {
    dueToday: live && flags.dueToday > 0,
    overdue: live && flags.overdue,
    dueTodayItems: live ? flags.dueToday : 0,
    overdueItems: live ? open.filter((it) => isOverdueItem(it, today)).length : 0,
    onFloor: orderMatchesView(order, "dispatch-floor", today),
  };
}
