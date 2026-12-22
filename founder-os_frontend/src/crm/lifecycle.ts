// crm/lifecycle.ts — the dispatch floor's state machine, frontend copy.
//
// MIRROR of `founder-os_backend/src/modules/crm/scheduling.ts`. Same names,
// same semantics — change both together. `scripts/guards/crm-lifecycle.test.mjs`
// runs both over a shared fixture corpus and fails on any disagreement.
//
// Lifecycle:
//   unscheduled → partially_scheduled → scheduled → partially_dispatched → dispatched
//   cancelled  (the source said cancelled/void — out of the queues, kept)
import type { ItemState, Lifecycle } from "./types";

export const REASON_MIN = 10;

export interface ItemLike {
  id: string;
  dispatchState: ItemState;
  tentativeDispatchDate?: string | null;
  delayReason?: string | null;
  qty?: number;
  dispatchedQty?: number;
  /** Client-confirmed qty override (null = follow the source qty). */
  amendedQty?: number | null;
  /** Line name as the source / the floor wrote it. */
  name?: string;
  /** Line description as the source wrote it. */
  description?: string;
  /** Client-confirmed name override (null = follow the source name). */
  amendedName?: string | null;
  /** Client-confirmed description override (null = follow the source description). */
  amendedDescription?: string | null;
  /** Floor removal marker — removed lines leave every queue. */
  removedAt?: string | null;
  /** True for lines added by the floor (no source lineKey). */
  isLocalAdded?: boolean | null;
}

/** Quantity the floor works against: the amended override wins over the source qty. */
export function effectiveQty(item: Pick<ItemLike, "qty" | "amendedQty"> | undefined | null): number {
  if (!item) return 0;
  const over = item.amendedQty;
  if (over !== null && over !== undefined) return Number(over);
  return Number(item.qty ?? 0);
}

/** Line name the floor works against: the amended name wins over the source name. */
export function effectiveName(item: Pick<ItemLike, "name" | "amendedName"> | undefined | null): string {
  if (!item) return "";
  const over = item.amendedName;
  if (over !== null && over !== undefined && String(over).trim() !== "") return String(over);
  return String(item.name ?? "");
}

/** Line description the floor works against: the amended description wins
 *  over the source description. MIRROR: backend crm/scheduling-parts/pure.ts. */
export function effectiveDescription(item: Pick<ItemLike, "description" | "amendedDescription"> | undefined | null): string {
  if (!item) return "";
  const over = item.amendedDescription;
  if (over !== null && over !== undefined && String(over).trim() !== "") return String(over);
  return String(item.description ?? "");
}

/** True once the floor removes a line — it stays in DB but leaves every queue. */
export function isRemovedItem(item: Pick<ItemLike, "removedAt"> | undefined | null): boolean {
  return !!(item as any)?.removedAt;
}

export interface OrderLike {
  status?: string | null;
  orderStatus?: string | null;
}

const isDayString = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function isCancelledOrder(order?: OrderLike | null): boolean {
  const status = String(order?.status ?? "").toLowerCase();
  return status === "cancelled" || status === "void";
}

export function deriveLifecycle(items: readonly ItemLike[], order?: OrderLike | null): Lifecycle {
  if (isCancelledOrder(order)) return "cancelled";
  const all = Array.isArray(items) ? items : [];
  const list = all.filter((it) => !isRemovedItem(it));
  // Quantity truth: a shipped qty is final even after its pending remainder is
  // cancelled (a full-remainder cancel removes the line from the queues, never
  // from the dispatch history). The order is concluded once nothing is left to
  // ship - dispatched whenever any quantity actually went out.
  let shipped = false;
  for (const it of all) {
    if (Number((it as any)?.dispatchedQty ?? 0) > 1e-6 || it?.dispatchState === "dispatched") shipped = true;
  }
  let dispatched = 0;
  let scheduled = 0;
  let outstanding = 0;
  for (const it of list) {
    const done = Number((it as any)?.dispatchedQty ?? 0);
    if (it?.dispatchState === "dispatched") dispatched++;
    else {
      if (it?.dispatchState === "scheduled" && isDayString(it?.tentativeDispatchDate)) scheduled++;
      if (effectiveQty(it) - done > 1e-6) outstanding++;
    }
  }
  const total = list.length;
  if (shipped) return outstanding === 0 ? "dispatched" : "partially_dispatched";
  if (total === 0) return "unscheduled";
  if (dispatched === total) return "dispatched";
  if (dispatched > 0) return "partially_dispatched";
  if (scheduled === total) return "scheduled";
  if (scheduled > 0) return "partially_scheduled";
  return "unscheduled";
}

export function isOverdueItem(item: ItemLike, today: string): boolean {
  if (!item || isRemovedItem(item) || item.dispatchState !== "scheduled") return false;
  if (!isDayString(item.tentativeDispatchDate)) return false;
  return item.tentativeDispatchDate < today;
}

export function isDueTodayItem(item: ItemLike, today: string): boolean {
  if (!item || isRemovedItem(item) || item.dispatchState !== "scheduled") return false;
  return item.tentativeDispatchDate === today;
}

export function isOrderOverdue(items: readonly ItemLike[], today: string): boolean {
  return (items || []).some((it) => isOverdueItem(it, today));
}

export function countDueToday(items: readonly ItemLike[], today: string): number {
  return (items || []).filter((it) => isDueTodayItem(it, today)).length;
}

// ── Validation (same rules the server enforces — the UI shows them early) ───

export type Validation =
  | { ok: true }
  | { ok: false; code: string; message: string; itemId?: string };

const ok: Validation = { ok: true };

function fail(code: string, message: string, itemId?: string): Validation {
  return itemId ? { ok: false, code, message, itemId } : { ok: false, code, message };
}

export function validateReason(reason: unknown, label = "Reason"): Validation {
  const text = String(reason ?? "").trim();
  if (text.length < REASON_MIN) {
    return fail("reason_required", `${label} is mandatory — at least ${REASON_MIN} characters.`);
  }
  return ok;
}

export interface ScheduleEntry {
  itemId: string;
  date?: string | null;
  reason?: string | null;
}

export function validateSchedule(args: {
  today: string;
  items: readonly ItemLike[];
  entries: readonly ScheduleEntry[];
  soReason?: string | null;
}): Validation {
  const { today } = args;
  const entries = (args.entries || []).filter((e) => e && e.itemId);
  if (entries.length === 0) {
    return fail("no_items", "Select at least one item to schedule, or record an order-level delay reason.");
  }
  const byId = new Map((args.items || []).map((it) => [it.id, it]));
  const dated: string[] = [];
  for (const e of entries) {
    const item = byId.get(e.itemId);
    if (!item) return fail("unknown_item", "That item is not on this sales order.", e.itemId);
    if (isRemovedItem(item)) {
      return fail("removed_item", "That item was removed from this sales order — it cannot be scheduled.", e.itemId);
    }
    if (item.dispatchState === "dispatched") {
      return fail("already_dispatched", "Item is already dispatched — it cannot be scheduled again.", e.itemId);
    }
    if (e.date === undefined || e.date === null || e.date === "") continue;
    if (!isDayString(e.date)) return fail("bad_date", "Pick a valid dispatch date (YYYY-MM-DD).", e.itemId);
    if (e.date < today) return fail("past_date", "Dispatch date cannot be in the past.", e.itemId);
    dated.push(e.itemId);
  }
  if (dated.length === 0) return validateReason(args.soReason, "Order delay reason");
  for (const e of entries) {
    if (dated.includes(e.itemId)) continue;
    const item = byId.get(e.itemId);
    if (item?.dispatchState === "dispatched") continue;
    if (!String(e.reason ?? "").trim() && !String(args.soReason ?? "").trim()) {
      return fail("reason_required", "Every item you cannot schedule needs a delay reason.", e.itemId);
    }
  }
  return ok;
}

export function validateReschedule(args: {
  today: string;
  items: readonly ItemLike[];
  entries: readonly { itemId: string; date?: string | null }[];
  reason?: string | null;
}): Validation {
  const reasonCheck = validateReason(args.reason, "Reschedule reason");
  if (!reasonCheck.ok) return reasonCheck;
  const entries = (args.entries || []).filter((e) => e && e.itemId);
  if (entries.length === 0) return fail("no_items", "Select at least one scheduled item to reschedule.");
  const byId = new Map((args.items || []).map((it) => [it.id, it]));
  for (const e of entries) {
    const item = byId.get(e.itemId);
    if (!item) return fail("unknown_item", "That item is not on this sales order.", e.itemId);
    if (isRemovedItem(item)) {
      return fail("removed_item", "That item was removed from this sales order — it cannot be rescheduled.", e.itemId);
    }
    if (item.dispatchState !== "scheduled") {
      return fail("not_scheduled", "Only scheduled, undispatched items can be rescheduled.", e.itemId);
    }
    if (!isDayString(e.date)) return fail("bad_date", "Pick the new dispatch date (YYYY-MM-DD).", e.itemId);
    if (e.date < args.today) return fail("past_date", "The new dispatch date cannot be in the past.", e.itemId);
  }
  return ok;
}

export interface DispatchProof {
  invoiceId?: string | null;
  beforeId?: string | null;
  afterId?: string | null;
  transportId?: string | null;
  courierId?: string | null;
  packingListId?: string | null;
}

export function validateDispatch(args: {
  items: readonly ItemLike[];
  entries: readonly { itemId: string; qty?: number | null }[];
  proof?: DispatchProof | null;
  /** Invoice gate: required unless false (Setting `crm:invoice_gate` = `off`). */
  requireInvoice?: boolean;
}): Validation {
  const entries = (args.entries || []).filter((e) => e && e.itemId);
  if (entries.length === 0) return fail("no_items", "Select at least one item to dispatch.");
  const p = args.proof || null;
  const s = (v: unknown) => String(v ?? "").trim();
  if (args.requireInvoice !== false && (!p || !s(p.invoiceId))) {
    return fail(
      "proof_required",
      "Add the invoice PDF before dispatching. Packing photos can be added if available.",
    );
  }
  const byId = new Map((args.items || []).map((it) => [it.id, it]));
  for (const e of entries) {
    const item = byId.get(e.itemId);
    if (!item) return fail("unknown_item", "That item is not on this sales order.", e.itemId);
    if (isRemovedItem(item)) {
      return fail("removed_item", "That item was removed from this sales order — it cannot be dispatched.", e.itemId);
    }
    if (item.dispatchState === "dispatched") {
      return fail("already_dispatched", "Item is already fully dispatched.", e.itemId);
    }
    if (item.dispatchState !== "scheduled") {
      return fail("not_scheduled", "Schedule the item before dispatching it.", e.itemId);
    }
    const qty = effectiveQty(item);
    const done = Number(item.dispatchedQty ?? 0);
    const remaining = Math.max(0, qty - done);
    if (e.qty === undefined || e.qty === null) continue;
    const want = Number(e.qty);
    if (!Number.isFinite(want) || want <= 0) {
      return fail("bad_qty", "Dispatch quantity must be greater than zero.", e.itemId);
    }
    if (remaining > 0 && want > remaining + 1e-6) {
      return fail("bad_qty", `Only ${remaining} left on this item.`, e.itemId);
    }
  }
  return ok;
}

export function resolveDispatchQty(
  item: ItemLike | undefined,
  entry: { itemId: string; qty?: number | null } | undefined,
): number {
  if (!item || isRemovedItem(item)) return 0;
  const remaining = Math.max(0, effectiveQty(item) - Number(item.dispatchedQty ?? 0));
  const wanted = entry?.qty;
  if (wanted === undefined || wanted === null) return remaining;
  const n = Number(wanted);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, remaining);
}

// ── Amendments (floor overlay, client-confirmed) ─────────────────────────────

export interface AmendQtyChange {
  itemId: string;
  qty: number;
}

export interface AmendRemove {
  itemId: string;
}

/** Client confirmed a different line name (the label, never the line identity). */
export interface AmendRename {
  itemId: string;
  name: string;
}

/** Client confirmed a different line description (blank = follow source again). */
export interface AmendDescription {
  itemId: string;
  description: string;
}

export interface AmendAdd {
  name: string;
  qty: number;
  unit?: string | null;
  rate?: number | null;
  description?: string | null;
}

export function validateAmend(args: {
  items: readonly ItemLike[];
  qtyChanges?: readonly AmendQtyChange[];
  nameChanges?: readonly AmendRename[];
  descriptionChanges?: readonly AmendDescription[];
  removals?: readonly AmendRemove[];
  additions?: readonly AmendAdd[];
  reason?: string | null;
}): Validation {
  const reasonCheck = validateReason(args?.reason, "Client confirmation note");
  if (!reasonCheck.ok) return reasonCheck;
  const qtyChanges = (args.qtyChanges || []).filter((c) => c && (c as any).itemId);
  const removals = (args.removals || []).filter((r) => r && (r as any).itemId);
  const additions = (args.additions || []).filter((a) => a);
  // Re-names are a label overlay of their own: one per line, and legal in the
  // same batch as a qty change on that line (the client confirms both at once).
  const renames = new Map<string, AmendRename>();
  for (const c of args.nameChanges || []) {
    const id = String((c as any)?.itemId || "");
    if (!id) continue;
    if (renames.has(id)) return fail("duplicate_item", "An item can only appear once per amendment.", id);
    renames.set(id, { itemId: id, name: String((c as any)?.name ?? "").trim() });
  }
  // Descriptions are a label overlay too — blank clears back to the source.
  const descriptions = new Map<string, { itemId: string; description: string }>();
  for (const c of args.descriptionChanges || []) {
    const id = String((c as any)?.itemId || "");
    if (!id) continue;
    if (descriptions.has(id)) return fail("duplicate_item", "An item can only appear once per amendment.", id);
    descriptions.set(id, { itemId: id, description: String((c as any)?.description ?? "").trim() });
  }
  if (qtyChanges.length + renames.size + descriptions.size + removals.length + additions.length === 0) {
    return fail("no_changes", "Nothing to amend — change a name, description or quantity, remove a line, or add one.");
  }
  const byId = new Map((args.items || []).map((it) => [it.id, it]));
  const touched = new Set<string>();
  for (const c of [...qtyChanges, ...removals]) {
    const id = String((c as any)?.itemId || "");
    if (!id) continue;
    if (touched.has(id)) return fail("duplicate_item", "An item can only appear once per amendment.", id);
    touched.add(id);
  }
  for (const c of qtyChanges) {
    const item = byId.get(c.itemId);
    if (!item) return fail("unknown_item", "That item is not on this sales order.", c.itemId);
    if (isRemovedItem(item)) {
      return fail("removed_item", "That item was already removed from this sales order.", c.itemId);
    }
    const want = Number(c.qty);
    if (!Number.isFinite(want) || want <= 0) {
      return fail("bad_qty", "The amended quantity must be greater than zero.", c.itemId);
    }
    const done = Number(item.dispatchedQty ?? 0);
    if (want < done - 1e-6) {
      return fail("qty_below_dispatched", `Already dispatched ${done} — the amended quantity cannot go below that. Cancel the rest of the line instead (it settles as Dispatched).`, c.itemId);
    }
  }
  for (const [id, c] of renames) {
    const item = byId.get(id);
    if (!item) return fail("unknown_item", "That item is not on this sales order.", id);
    if (isRemovedItem(item)) {
      return fail("removed_item", "That item was already removed from this sales order.", id);
    }
    if (!c.name) return fail("bad_name", "An amended line needs an item name.", id);
  }
  for (const [id] of descriptions) {
    const item = byId.get(id);
    if (!item) return fail("unknown_item", "That item is not on this sales order.", id);
    if (isRemovedItem(item)) {
      return fail("removed_item", "That item was already removed from this sales order.", id);
    }
  }
  for (const r of removals) {
    if (renames.has(r.itemId) || descriptions.has(r.itemId)) {
      return fail("conflicting_change", "A line cannot be edited and removed in the same amendment.", r.itemId);
    }
    const item = byId.get(r.itemId);
    if (!item) return fail("unknown_item", "That item is not on this sales order.", r.itemId);
    if (isRemovedItem(item)) {
      return fail("removed_item", "That item was already removed from this sales order.", r.itemId);
    }
    if (item.dispatchState === "dispatched" || Number(item.dispatchedQty ?? 0) > 1e-6) {
      return fail("already_dispatched", "Dispatched quantities cannot be removed — amend the remainder instead.", r.itemId);
    }
  }
  for (const a of additions) {
    if (!String((a as any)?.name ?? "").trim()) return fail("bad_name", "An added line needs an item name.");
    const want = Number((a as any)?.qty);
    if (!Number.isFinite(want) || want <= 0) {
      return fail("bad_qty", "An added line needs a quantity greater than zero.");
    }
  }
  return ok;
}

export function validateCancelItems(args: {
  items?: readonly ItemLike[] | null;
  itemIds?: Array<string | { itemId: string }> | null;
  entries?: Array<{ itemId: string; qty?: number | null }> | null;
  reason?: string | null;
}): Validation {
  // Mirror of backend modules/crm/scheduling-parts/pure.ts — same names,
  // same semantics (guard: scripts/guards/crm-lifecycle.test.mjs).
  const reasonCheck = validateReason(args?.reason, "Cancellation reason");
  if (!reasonCheck.ok) return reasonCheck;
  const fromIds = (args.itemIds || [])
    .map((e) => String((e as any)?.itemId ?? e ?? "").trim())
    .filter(Boolean)
    .map((itemId) => ({ itemId }));
  const raw = Array.isArray(args.entries) && args.entries.length > 0 ? args.entries : fromIds;
  const ids = raw.map((e) => String((e as any)?.itemId ?? "").trim()).filter(Boolean);
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    return fail("no_items", "Select at least one pending item to cancel.");
  }
  if (unique.length !== ids.length) {
    return fail("duplicate_item", "An item can only be cancelled once per action.");
  }
  const byId = new Map((args.items || []).map((it) => [it.id, it]));
  const open = (args.items || []).filter((it) => !isRemovedItem(it));
  let fullLines = 0;
  for (const entry of raw) {
    const id = String((entry as any)?.itemId ?? "").trim();
    const item = byId.get(id);
    if (!item) return fail("unknown_item", "That item is not on this sales order.", id);
    if (isRemovedItem(item)) {
      return fail("removed_item", "That item was already removed from this sales order.", id);
    }
    const total = effectiveQty(item);
    const done = Number(item.dispatchedQty ?? 0);
    const remaining = Math.max(0, total - done);
    if (remaining <= 1e-6) {
      return fail("already_dispatched", "Nothing left to cancel on this line — the goods already left.", id);
    }
    const rawQty = (entry as any)?.qty;
    if (rawQty === undefined || rawQty === null || rawQty === "") continue;
    const want = Number(rawQty);
    if (!Number.isFinite(want) || want <= 0) {
      return fail("bad_qty", "Cancel quantity must be greater than zero.", id);
    }
    if (want > remaining + 1e-6) {
      return fail("bad_qty", `Only ${remaining} left on this line.`, id);
    }
    if (want >= remaining - 1e-6) fullLines++;
  }
  for (const entry of raw) {
    const rawQty = (entry as any)?.qty;
    if (rawQty === undefined || rawQty === null || rawQty === "") fullLines++;
  }
  // Cancelling every open line in full after something already shipped is a
  // legit item-level cancel: the shipped qty stands, the pending remainder is
  // written off, and the order concludes as dispatched (see deriveLifecycle).
  // With nothing shipped yet it would be indistinguishable from a whole-SO
  // cancel, so that case still redirects to Cancel SO.
  const anyShipped = (args.items || []).some(
    (it) => Number((it as any)?.dispatchedQty ?? 0) > 1e-6 || it?.dispatchState === "dispatched",
  );
  if (!anyShipped && fullLines >= open.length && open.length > 0) {
    return fail("last_line", "That is every pending item — use Cancel SO for the whole order instead.");
  }
  return ok;
}

export function validateLocalCancel(args: {
  reason?: string | null;
  order?: OrderLike | null;
  localCancelledAt?: string | null;
}): Validation {
  if (args?.localCancelledAt) {
    return fail("already_cancelled", "This sales order is already cancelled on the floor.");
  }
  if (isCancelledOrder(args?.order)) {
    return fail("already_cancelled", "The source already cancelled this sales order — nothing to cancel.");
  }
  return validateReason(args?.reason, "Cancellation reason");
}
