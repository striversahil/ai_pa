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
import { HEADER_LOCKED_MESSAGE, MONEY_LOCKED_MESSAGE, headerEditBlocked, lineMoneyLocked } from "./details";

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
  /** Line kind: `section` rows are print-only group headers (no qty, no work). */
  kind?: "item" | "section" | string | null;
  /** Line description as the source wrote it. */
  description?: string;
  /** Client-confirmed name override (null = follow the source name). */
  amendedName?: string | null;
  /** Client-confirmed description override (null = follow the source description). */
  amendedDescription?: string | null;
  /** Line unit / net rate / GST% as the source wrote them. */
  unit?: string;
  rate?: number;
  gstPct?: number;
  /** Client-confirmed unit / net-rate / GST% overrides (null = follow source). */
  amendedUnit?: string | null;
  amendedRate?: number | null;
  amendedGstPct?: number | null;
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

/** A print-only group header row: no qty, no price, never dispatchable work. */
export function isSectionItem(item: Pick<ItemLike, "kind"> | undefined | null): boolean {
  return String((item as any)?.kind ?? "") === "section";
}

/** Live work on an order: present, not removed, not a section header. */
export function isLiveLine(item: ItemLike | undefined | null): boolean {
  return !!item && !isRemovedItem(item) && !isSectionItem(item);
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
  // Section headers and floor-removed lines are never live work.
  const list = all.filter((it) => isLiveLine(it));
  // Quantity truth: a shipped qty is final even after its pending remainder is
  // cancelled (a full-remainder cancel removes the line from the queues, never
  // from the dispatch history). The order is concluded once nothing is left to
  // ship - dispatched whenever any quantity actually went out.
  let shipped = false;
  // A shipped qty stays final even after the line's remainder is cancelled —
  // only section headers are excluded here.
  for (const it of all) {
    if (isSectionItem(it)) continue;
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

export type ValidationFail = { ok: false; code: string; message: string; itemId?: string };
export type Validation = { ok: true } | ValidationFail;

const ok: Validation = { ok: true };

function fail(code: string, message: string, itemId?: string): ValidationFail {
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
  /** GST % of the new line. */
  gstPct?: number | null;
  /** `section` = a print-only group header (no qty, no rate, no work). */
  kind?: "item" | "section" | null;
}

export interface AmendUnit {
  itemId: string;
  unit: string;
}

export interface AmendRate {
  itemId: string;
  rate: number;
}

export interface AmendGst {
  itemId: string;
  gstPct: number;
}

/** The order-header half of an Edit Details save (absent key = keep stored). */
export interface DetailsHeaderPatch {
  txDiscountMode?: string;
  txDiscountKind?: string;
  txDiscountValue?: number;
  shippingCharge?: number;
  shippingGstPct?: number;
  roundOff?: number;
  notes?: string;
  terms?: string;
}

export interface DetailsEditArgs {
  items: readonly ItemLike[];
  currentHeader?: DetailsHeaderPatch | null;
  header?: DetailsHeaderPatch | null;
  qtyChanges?: readonly AmendQtyChange[];
  nameChanges?: readonly AmendRename[];
  descriptionChanges?: readonly AmendDescription[];
  unitChanges?: readonly AmendUnit[];
  rateChanges?: readonly AmendRate[];
  gstChanges?: readonly AmendGst[];
  removals?: readonly AmendRemove[];
  additions?: readonly AmendAdd[];
  reason?: string | null;
}

/**
 * The ONE dispatch "Edit Details" validator — items & sections plus the
 * document header. MIRROR: backend crm/scheduling-parts/pure.ts
 * #validateDetailsEdit (same codes, same sentences).
 */
export function validateDetailsEdit(args: DetailsEditArgs): Validation {
  const reasonCheck = validateReason(args?.reason, "Edit reason");
  if (!reasonCheck.ok) return reasonCheck;
  const items = args.items || [];
  const byId = new Map(items.map((it) => [it.id, it]));
  const qtyChanges = (args.qtyChanges || []).filter((c) => c && (c as any).itemId);
  const removals = (args.removals || []).filter((r) => r && (r as any).itemId);
  const additions = (args.additions || []).filter((a) => a);
  const renames = onePerLine<AmendRename>(args.nameChanges, (c) => ({ itemId: String((c as any).itemId), name: String((c as any).name ?? "").trim() }));
  if (!renames.ok) return renames.fail;
  const descriptions = onePerLine<{ itemId: string; description: string }>(args.descriptionChanges, (c) => ({ itemId: String((c as any).itemId), description: String((c as any).description ?? "").trim() }));
  if (!descriptions.ok) return descriptions.fail;
  const units = onePerLine<AmendUnit>(args.unitChanges, (c) => ({ itemId: String((c as any).itemId), unit: String((c as any).unit ?? "").trim().slice(0, 40) }));
  if (!units.ok) return units.fail;
  const rates = onePerLine<AmendRate>(args.rateChanges, (c) => ({ itemId: String((c as any).itemId), rate: Number((c as any).rate) }));
  if (!rates.ok) return rates.fail;
  const gsts = onePerLine<AmendGst>(args.gstChanges, (c) => ({ itemId: String((c as any).itemId), gstPct: Number((c as any).gstPct) }));
  if (!gsts.ok) return gsts.fail;

  const header = args.header || null;
  if (header) {
    const headerCheck = validateHeaderPatch(header);
    if (!headerCheck.ok) return headerCheck;
  }
  const headerCount = header ? Object.keys(header).filter((k) => (header as any)[k] !== undefined).length : 0;
  if (
    qtyChanges.length + renames.map.size + descriptions.map.size + units.map.size + rates.map.size +
    gsts.map.size + removals.length + additions.length + headerCount === 0
  ) {
    return fail("no_changes", "Nothing to change — edit a line, a charge or the notes, or add/remove one.");
  }

  const touched = new Set<string>();
  for (const c of [...qtyChanges, ...removals]) {
    const id = String((c as any)?.itemId || "");
    if (!id) continue;
    if (touched.has(id)) return fail("duplicate_item", "An item can only appear once per amendment.", id);
    touched.add(id);
  }
  const priced = [
    ...qtyChanges.map((c) => ({ id: c.itemId, what: "quantity" })),
    ...[...units.map.values()].map((c) => ({ id: c.itemId, what: "unit" })),
    ...[...rates.map.values()].map((c) => ({ id: c.itemId, what: "rate" })),
    ...[...gsts.map.values()].map((c) => ({ id: c.itemId, what: "GST" })),
  ];
  for (const c of priced) {
    if (isSectionItem(byId.get(c.id))) {
      return fail("section_line", "A section header has no quantity, unit or price.", c.id);
    }
  }
  const liveLine = (id: string): { item: ItemLike } | { fail: ValidationFail } => {
    const item = byId.get(id);
    if (!item) return { fail: fail("unknown_item", "That item is not on this sales order.", id) };
    if (isRemovedItem(item)) return { fail: fail("removed_item", "That item was already removed from this sales order.", id) };
    return { item };
  };
  for (const c of qtyChanges) {
    const found = liveLine(c.itemId);
    if ("fail" in found) return found.fail;
    const want = Number(c.qty);
    if (!Number.isFinite(want) || want <= 0) {
      return fail("bad_qty", "The amended quantity must be greater than zero.", c.itemId);
    }
    const done = Number(found.item.dispatchedQty ?? 0);
    if (want < done - 1e-6) {
      return fail("qty_below_dispatched", `Already dispatched ${done} — the amended quantity cannot go below that. Cancel the rest of the line instead (it settles as Dispatched).`, c.itemId);
    }
  }
  for (const c of renames.map.values()) {
    const found = liveLine(c.itemId);
    if ("fail" in found) return found.fail;
    if (!c.name) return fail("bad_name", "An amended line needs an item name.", c.itemId);
  }
  for (const c of descriptions.map.values()) {
    const found = liveLine(c.itemId);
    if ("fail" in found) return found.fail;
  }
  for (const c of units.map.values()) {
    const found = liveLine(c.itemId);
    if ("fail" in found) return found.fail;
  }
  // Money lock: once a line has left the floor its rate/GST is history.
  for (const c of [...rates.map.values(), ...gsts.map.values()]) {
    const found = liveLine(c.itemId);
    if ("fail" in found) return found.fail;
    if (lineMoneyLocked(found.item)) {
      return fail("money_locked", MONEY_LOCKED_MESSAGE, c.itemId);
    }
  }
  for (const c of rates.map.values()) {
    if (!Number.isFinite(c.rate) || c.rate < 0) {
      return fail("bad_rate", "The amended rate cannot be negative.", c.itemId);
    }
  }
  for (const c of gsts.map.values()) {
    if (!Number.isFinite(c.gstPct) || c.gstPct < 0 || c.gstPct > 100) {
      return fail("bad_gst", "GST must be between 0 and 100.", c.itemId);
    }
  }
  for (const r of removals) {
    if (renames.map.has(r.itemId) || descriptions.map.has(r.itemId) || units.map.has(r.itemId) || rates.map.has(r.itemId) || gsts.map.has(r.itemId)) {
      return fail("conflicting_change", "A line cannot be edited and removed in the same amendment.", r.itemId);
    }
    const item = byId.get(r.itemId);
    if (!item) return fail("unknown_item", "That item is not on this sales order.", r.itemId);
    if (isRemovedItem(item)) {
      return fail("removed_item", "That item was already removed from this sales order.", r.itemId);
    }
    // A section header never shipped — it is always removable.
    if (isSectionItem(item)) continue;
    if (item.dispatchState === "dispatched" || Number(item.dispatchedQty ?? 0) > 1e-6) {
      return fail("already_dispatched", "Dispatched quantities cannot be removed — amend the remainder instead.", r.itemId);
    }
  }
  for (const a of additions) {
    if (!String((a as any)?.name ?? "").trim()) return fail("bad_name", "An added line needs an item name.");
    if (String((a as any)?.kind ?? "") === "section") continue;
    const want = Number((a as any)?.qty);
    if (!Number.isFinite(want) || want <= 0) {
      return fail("bad_qty", "An added line needs a quantity greater than zero.");
    }
    const rate = (a as any)?.rate === undefined || (a as any)?.rate === null || (a as any)?.rate === "" ? 0 : Number((a as any).rate);
    if (!Number.isFinite(rate) || rate < 0) {
      return fail("bad_rate", "An added line needs a rate of zero or more.");
    }
    const gst = (a as any)?.gstPct === undefined || (a as any)?.gstPct === null ? 0 : Number((a as any).gstPct);
    if (!Number.isFinite(gst) || gst < 0 || gst > 100) {
      return fail("bad_gst", "GST must be between 0 and 100.");
    }
  }
  if (headerEditBlocked(items, args.currentHeader, header)) {
    return fail("money_locked", HEADER_LOCKED_MESSAGE);
  }
  return ok;
}

/** Item-only name kept for the pre-existing callers and guard mirrors. */
export const validateAmend = validateDetailsEdit;

function onePerLine<T>(
  rows: readonly any[] | undefined | null,
  make: (row: any) => T,
): { ok: true; map: Map<string, T> } | { ok: false; fail: ValidationFail } {
  const map = new Map<string, T>();
  for (const row of rows || []) {
    const id = String((row as any)?.itemId || "");
    if (!id) continue;
    if (map.has(id)) return { ok: false, fail: fail("duplicate_item", "An item can only appear once per amendment.", id) };
    map.set(id, make(row));
  }
  return { ok: true, map };
}

/** Range-check the order-header patch. MIRROR: backend #validateHeaderPatch. */
export function validateHeaderPatch(header: DetailsHeaderPatch): Validation {
  if (header.txDiscountMode !== undefined && !["before_tax", "after_tax"].includes(String(header.txDiscountMode))) {
    return fail("bad_header", "The transaction discount must be applied before or after tax.");
  }
  if (header.txDiscountKind !== undefined && !["pct", "amount"].includes(String(header.txDiscountKind))) {
    return fail("bad_header", "The transaction discount must be a % or an amount.");
  }
  if (header.txDiscountValue !== undefined) {
    const v = Number(header.txDiscountValue);
    if (!Number.isFinite(v) || v < 0) return fail("bad_header", "The transaction discount cannot be negative.");
    if (String(header.txDiscountKind ?? "pct") === "pct" && v > 100) return fail("bad_header", "A percentage discount cannot exceed 100%.");
  }
  if (header.shippingCharge !== undefined) {
    const v = Number(header.shippingCharge);
    if (!Number.isFinite(v) || v < 0) return fail("bad_header", "Packaging & Forwarding cannot be negative.");
  }
  if (header.shippingGstPct !== undefined) {
    const v = Number(header.shippingGstPct);
    if (!Number.isFinite(v) || v < 0 || v > 100) return fail("bad_header", "Packaging & Forwarding GST must be between 0 and 100.");
  }
  if (header.roundOff !== undefined && !Number.isFinite(Number(header.roundOff))) {
    return fail("bad_header", "Round-off must be a number.");
  }
  if (header.notes !== undefined && String(header.notes).length > 3000) return fail("bad_header", "Notes are limited to 3000 characters.");
  if (header.terms !== undefined && String(header.terms).length > 3000) return fail("bad_header", "Terms are limited to 3000 characters.");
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
