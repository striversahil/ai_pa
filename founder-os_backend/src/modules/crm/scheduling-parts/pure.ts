// Extracted verbatim from scheduling.ts by scripts/refactor/split-module.mjs.
// scheduling.ts re-exports everything public here, so existing imports keep working.
import { CANCELLED_STATUSES, isDayString, REASON_MIN } from "../types";
import type { ItemState, Lifecycle } from "../types";
import type { ItemLike, OrderLike, ValidationOk, ValidationFail, Validation, ScheduleArgs, RescheduleArgs, DispatchArgs, DispatchEntry, AmendRename, AmendUnit, AmendRate, AmendGst, DetailsEditArgs, DetailsHeaderPatch } from "./types";
import { HEADER_LOCKED_MESSAGE, MONEY_LOCKED_MESSAGE, headerEditBlocked, lineMoneyLocked } from "./details";

/**
 * Invoice-gate sentinel (2026-11-26): when Setting `crm:invoice_gate` is `off`
 * the floor may dispatch without an invoice PDF, and the proof row stores
 * `invoiceId = 'no-invoice:<uuid>'` instead. `CrmDispatchProof.invoiceId` — and
 * the core mirror's `core_dispatch_proof.invoiceId` — are NOT NULL + UNIQUE, so
 * a real sentinel string is the only shape that keeps the batch row (day, actor,
 * items snapshot) without a migration or a locked-core edit. It is never a
 * file: readers expose it as `noInvoice` and never build a file tile from it.
 */
export const NO_INVOICE_PREFIX = 'no-invoice:';

export function isNoInvoiceId(v: unknown): boolean {
  return String(v ?? '').trim().startsWith(NO_INVOICE_PREFIX);
}

/** Quantity the floor works against: the amended override wins over Zoho qty. */
export function effectiveQty(item: Pick<ItemLike, 'qty' | 'amendedQty'> | undefined | null): number {
  if (!item) return 0;
  const over = item.amendedQty;
  if (over !== null && over !== undefined) return Number(over);
  return Number(item.qty ?? 0);
}

/** Line name the floor works against: the amended name wins over Zoho's. */
export function effectiveName(item: Pick<ItemLike, 'name' | 'amendedName'> | undefined | null): string {
  if (!item) return '';
  const over = item.amendedName;
  if (over !== null && over !== undefined && String(over).trim() !== '') return String(over);
  return String(item.name ?? '');
}

/** Line description the floor works against: the amended description wins
 *  over the source description. MIRROR: frontend crm/lifecycle.ts#effectiveDescription. */
export function effectiveDescription(item: Pick<ItemLike, 'description' | 'amendedDescription'> | undefined | null): string {
  if (!item) return '';
  const over = item.amendedDescription;
  if (over !== null && over !== undefined && String(over).trim() !== '') return String(over);
  return String(item.description ?? '');
}

/** True once the floor removes a line — it stays in DB but leaves every queue. */
export function isRemovedItem(item: Pick<ItemLike, 'removedAt'> | undefined | null): boolean {
  return !!item?.removedAt;
}

/** A print-only group header row: no qty, no price, never dispatchable work. */
export function isSectionItem(item: Pick<ItemLike, 'kind'> | undefined | null): boolean {
  return String((item as any)?.kind ?? '') === 'section';
}

/** Live work on an order: present, not removed, not a section header. */
export function isLiveLine(item: ItemLike | undefined | null): boolean {
  return !!item && !isRemovedItem(item) && !isSectionItem(item);
}

/** Zoho says this order was cancelled/voided → it leaves the working queues. */
export function isCancelledOrder(order?: OrderLike | null): boolean {
  const status = String(order?.status ?? '').toLowerCase();
  return CANCELLED_STATUSES.has(status);
}

/**
 * Derive the local lifecycle from item state. `cancelled` wins over everything
 * (kept for audit — never silently dropped).
 */
export function deriveLifecycle(items: readonly ItemLike[], order?: OrderLike | null): Lifecycle {
  if (isCancelledOrder(order)) return 'cancelled';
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
    if (Number((it as any)?.dispatchedQty ?? 0) > 1e-6 || it?.dispatchState === 'dispatched') shipped = true;
  }
  let dispatched = 0;
  let scheduled = 0;
  let outstanding = 0;
  for (const it of list) {
    const done = Number((it as any)?.dispatchedQty ?? 0);
    if (it?.dispatchState === 'dispatched') dispatched++;
    else {
      if (it?.dispatchState === 'scheduled' && isDayString(it?.tentativeDispatchDate)) scheduled++;
      if (effectiveQty(it) - done > 1e-6) outstanding++;
    }
  }
  const total = list.length;
  if (shipped) return outstanding === 0 ? 'dispatched' : 'partially_dispatched';
  if (total === 0) return 'unscheduled';
  if (dispatched === total) return 'dispatched';
  if (dispatched > 0) return 'partially_dispatched';
  if (scheduled === total) return 'scheduled';
  if (scheduled > 0) return 'partially_scheduled';
  return 'unscheduled';
}

/**
 * Item state after the floor amends a line (qty and/or name). The QUANTITY
 * decides, exactly as it does in deriveLifecycle:
 * - shipped > 0 and the line now holds no more than what went out -> 'dispatched'
 *   (an amend DOWN to the dispatched qty concludes the line instead of leaving a
 *   scheduled line with nothing to send - SO-11633, 2026-12-03);
 * - a dispatched line raised above what went out reopens to 'scheduled' (its
 *   committed date is kept) or 'unscheduled' (no date), so the remainder can be
 *   dispatched;
 * - every other line keeps the state it had.
 * Mirrors the shipped branch of deriveLifecycle; used by the amend write path.
 */
export function nextItemStateOnAmend(args: {
 dispatchState: ItemState;
 tentativeDispatchDate: string | null;
 dispatchedQty: number;
 qty: number;
}): ItemState {
 const done = Number(args.dispatchedQty ?? 0);
 const total = Number(args.qty ?? 0);
 if (done > 1e-6 && done >= total - 1e-6) return 'dispatched';
 if (args.dispatchState === 'dispatched') {
  return isDayString(args.tentativeDispatchDate) ? 'scheduled' : 'unscheduled';
 }
 return args.dispatchState;
}

/** A scheduled item whose committed date is before today and not dispatched. */
export function isOverdueItem(item: ItemLike, today: string): boolean {
  if (!item || isRemovedItem(item) || item.dispatchState !== 'scheduled') return false;
  if (!isDayString(item.tentativeDispatchDate)) return false;
  return item.tentativeDispatchDate < today;
}

/** Scheduled exactly for today. */
export function isDueTodayItem(item: ItemLike, today: string): boolean {
  if (!item || isRemovedItem(item) || item.dispatchState !== 'scheduled') return false;
  return item.tentativeDispatchDate === today;
}

/** Any scheduled-but-missed item on the order. */
export function isOrderOverdue(items: readonly ItemLike[], today: string): boolean {
  return (items || []).some((it) => isOverdueItem(it, today));
}

/** Scheduled items dated today — the Dispatch Floor counter. */
export function countDueToday(items: readonly ItemLike[], today: string): number {
  return (items || []).filter((it) => isDueTodayItem(it, today)).length;
}

/**
 * Live scheduled lines of ONE order that fall inside an inclusive IST day
 * window - the dispatch floor's floating schedule calendar (2026-12-04).
 *
 * Membership mirrors the "Scheduled" tab (queues.ts) with the quantity truth of
 * deriveLifecycle: the order is live, the line is unremoved and still reads
 * scheduled, its tentative date is a real day inside [from, to], and there is
 * still something left to ship. A line whose amended qty is already covered by
 * dispatchedQty has nothing left to send (repair 0204), so it never appears on
 * a day it can no longer leave on.
 *
 * No FE mirror: the server groups the window (schedule-window.ts) and the
 * floating window renders exactly what it is sent - the UI never re-derives it.
 */
export function scheduledWindowLines<T extends ItemLike>(
  order:
    | (OrderLike & {
        sourceState?: string | null;
        lifecycle?: string | null;
        items?: readonly T[];
      })
    | null
    | undefined,
  from: string,
  to: string,
): T[] {
  if (!order) return [];
  if (String(order.sourceState ?? '') !== 'active') return [];
  if (String(order.lifecycle ?? '') === 'cancelled' || isCancelledOrder(order)) return [];
  if (!isDayString(from) || !isDayString(to)) return [];
  const start = from.slice(0, 10);
  const end = to.slice(0, 10);
  if (start > end) return [];
  return (order.items || [])
    .filter((it) => {
      if (!it || !isLiveLine(it)) return false;
      if (String(it.dispatchState ?? '') !== 'scheduled') return false;
      if (!isDayString(it.tentativeDispatchDate)) return false;
      const day = String(it.tentativeDispatchDate).slice(0, 10);
      if (day < start || day > end) return false;
      return effectiveQty(it) - Number(it.dispatchedQty ?? 0) > 1e-6;
    })
    .sort((a, b) => String(a.tentativeDispatchDate).localeCompare(String(b.tentativeDispatchDate)));
}

export const ok: ValidationOk = { ok: true };

export function fail(code: string, message: string, itemId?: string): ValidationFail {
  return itemId ? { ok: false, code, message, itemId } : { ok: false, code, message };
}

/** Non-blank string (proof IDs, dates) — trims so whitespace can't pass. */
export function str3(v: unknown): string {
  return String(v ?? '').trim();
}

/** Reasons must clear REASON_MIN so "na" can't become a delay reason. */
export function validateReason(reason: unknown, label = 'Reason'): Validation {
  const text = String(reason ?? '').trim();
  if (text.length < REASON_MIN) {
    return fail('reason_required', `${label} is mandatory — at least ${REASON_MIN} characters.`);
  }
  return ok;
}

/**
 * Validate a scheduling call.
 *
 * - every date must be a real day and today or later
 * - dispatched items cannot be re-scheduled
 * - all items dated      → `scheduled`
 * - some items dated     → each remaining item needs its own reason (`partially_scheduled`)
 * - nothing dated        → the SO-level reason is mandatory (`unscheduled`)
 */
export function validateSchedule(args: ScheduleArgs): Validation {
  const { today } = args;
  const items = args.items || [];
  const entries = (args.entries || []).filter((e) => e && e.itemId);
  if (entries.length === 0) {
    return fail('no_items', 'Select at least one item to schedule, or record an order-level delay reason.');
  }
  const byId = new Map(items.map((it) => [it.id, it]));
  const dated: string[] = [];
  for (const e of entries) {
    const item = byId.get(e.itemId);
    if (!item) return fail('unknown_item', 'That item is not on this sales order.', e.itemId);
    if (isRemovedItem(item)) {
      return fail('removed_item', 'That item was removed from this sales order — it cannot be scheduled.', e.itemId);
    }
    if (item.dispatchState === 'dispatched') {
      return fail('already_dispatched', 'Item is already dispatched — it cannot be scheduled again.', e.itemId);
    }
    if (e.date === undefined || e.date === null || e.date === '') continue;
    if (!isDayString(e.date)) {
      return fail('bad_date', 'Pick a valid dispatch date (YYYY-MM-DD).', e.itemId);
    }
    if (e.date < today) {
      return fail('past_date', 'Dispatch date cannot be in the past.', e.itemId);
    }
    dated.push(e.itemId);
  }

  if (dated.length === 0) {
    // Whole order stays unscheduled — the reason is the entire audit trail.
    return validateReason(args.soReason, 'Order delay reason');
  }

  // Partial scheduling: every entry left undated needs its own reason.
  for (const e of entries) {
    if (dated.includes(e.itemId)) continue;
    const item = byId.get(e.itemId);
    if (item?.dispatchState === 'dispatched') continue;
    if (!String(e.reason ?? '').trim() && !String(args.soReason ?? '').trim()) {
      return fail('reason_required', 'Every item you cannot schedule needs a delay reason.', e.itemId);
    }
  }
  return ok;
}

/**
 * Validate a reschedule: only items that are currently `scheduled` (committed
 * but not yet dispatched) can move, each to a valid future/today date, and the
 * whole call requires a comprehensive reason.
 */
export function validateReschedule(args: RescheduleArgs): Validation {
  const reasonCheck = validateReason(args.reason, 'Reschedule reason');
  if (!reasonCheck.ok) return reasonCheck;
  const entries = (args.entries || []).filter((e) => e && e.itemId);
  if (entries.length === 0) return fail('no_items', 'Select at least one scheduled item to reschedule.');
  const byId = new Map((args.items || []).map((it) => [it.id, it]));
  for (const e of entries) {
    const item = byId.get(e.itemId);
    if (!item) return fail('unknown_item', 'That item is not on this sales order.', e.itemId);
    if (isRemovedItem(item)) {
      return fail('removed_item', 'That item was removed from this sales order — it cannot be rescheduled.', e.itemId);
    }
    if (item.dispatchState !== 'scheduled') {
      return fail('not_scheduled', 'Only scheduled, undispatched items can be rescheduled.', e.itemId);
    }
    if (!isDayString(e.date)) {
      return fail('bad_date', 'Pick the new dispatch date (YYYY-MM-DD).', e.itemId);
    }
    if (e.date < args.today) {
      return fail('past_date', 'The new dispatch date cannot be in the past.', e.itemId);
    }
  }
  return ok;
}

/**
 * Validate a dispatch: only scheduled items can go out, quantity must be
 * positive and no more than what remains. Early dispatch (before the committed
 * date) is allowed and recorded with the actual date.
 *
 * PROOF GATE (2026-11-04, relaxable 2026-11-26): every dispatch needs a fresh
 * invoice PDF — unless `requireInvoice` is false (Setting `crm:invoice_gate` =
 * `off`: the accounting check is temporarily lifted and the store records a
 * `no-invoice:` sentinel instead of a file). Before/after packing photos are
 * optional extras. Shape-only here (invoice ID present); the store verifies the
 * files exist, belong to this SO, have the right kind/mime and were never used
 * before.
 */
export function validateDispatch(args: DispatchArgs): Validation {
  const entries = (args.entries || []).filter((e) => e && e.itemId);
  if (entries.length === 0) return fail('no_items', 'Select at least one item to dispatch.');
  const p = args.proof || null;
  // Only this branch relaxes when the accounting gate is off — the
  // scheduled-only, removed-line and quantity rules below stay untouched.
  const requireInvoice = args.requireInvoice !== false;
  if (requireInvoice && (!p || !str3(p.invoiceId))) {
    return fail(
      'proof_required',
      'Add the invoice PDF before dispatching. Packing photos can be added if available.',
    );
  }
  const byId = new Map((args.items || []).map((it) => [it.id, it]));
  for (const e of entries) {
    const item = byId.get(e.itemId);
    if (!item) return fail('unknown_item', 'That item is not on this sales order.', e.itemId);
    if (isRemovedItem(item)) {
      return fail('removed_item', 'That item was removed from this sales order — it cannot be dispatched.', e.itemId);
    }
    if (item.dispatchState === 'dispatched') {
      return fail('already_dispatched', 'Item is already fully dispatched.', e.itemId);
    }
    if (item.dispatchState !== 'scheduled') {
      return fail('not_scheduled', 'Schedule the item before dispatching it.', e.itemId);
    }
    const qty = effectiveQty(item);
    const done = Number(item.dispatchedQty ?? 0);
    const remaining = Math.max(0, qty - done);
    if (e.qty === undefined || e.qty === null) continue;
    const want = Number(e.qty);
    if (!Number.isFinite(want) || want <= 0) {
      return fail('bad_qty', 'Dispatch quantity must be greater than zero.', e.itemId);
    }
    if (remaining > 0 && want > remaining + 1e-6) {
      return fail('bad_qty', `Only ${remaining} left on this item.`, e.itemId);
    }
  }
  return ok;
}

/** Effective dispatch quantity for an entry (defaults to full remaining). */
export function resolveDispatchQty(item: ItemLike | undefined, entry: DispatchEntry | undefined): number {
  if (!item || isRemovedItem(item)) return 0;
  const remaining = Math.max(0, effectiveQty(item) - Number(item.dispatchedQty ?? 0));
  const wanted = entry?.qty;
  if (wanted === undefined || wanted === null) return remaining;
  const n = Number(wanted);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, remaining);
}

/**
 * Validate a dispatch "Edit Details" batch (the ONE editor behind both the
 * item amend and the header): at least one change, a mandatory reason
 * (REASON_MIN characters), per-line guards and the shipped-money lock.
 *
 * Per line: qty never below what shipped, a line cannot be edited and removed
 * in one batch, added lines need a name + qty (a section needs only a name),
 * and a line that already shipped keeps its rate/GST (qty may still grow).
 * Header: every charge range-checked, and once ANY line shipped the money keys
 * are frozen — notes and terms stay editable.
 */
export function validateDetailsEdit(args: DetailsEditArgs): Validation {
  const reasonCheck = validateReason(args?.reason, 'Edit reason');
  if (!reasonCheck.ok) return reasonCheck;
  const items = args.items || [];
  const byId = new Map(items.map((it) => [it.id, it]));
  const qtyChanges = (args.qtyChanges || []).filter((c) => c && c.itemId);
  const removals = (args.removals || []).filter((r) => r && r.itemId);
  const additions = (args.additions || []).filter((a) => a);
  // Label overlays: one entry per line, and legal in the same batch as a qty
  // change on that line (the client confirms both at once).
  const renames = onePerLine<AmendRename>(args.nameChanges, (c) => ({ itemId: String((c as any).itemId), name: str3((c as any).name) }));
  if (!renames.ok) return renames.fail;
  const descriptions = onePerLine<{ itemId: string; description: string }>(args.descriptionChanges, (c) => ({ itemId: String((c as any).itemId), description: String((c as any).description ?? '').trim() }));
  if (!descriptions.ok) return descriptions.fail;
  const units = onePerLine<AmendUnit>(args.unitChanges, (c) => ({ itemId: String((c as any).itemId), unit: str3((c as any).unit).slice(0, 40) }));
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
    return fail('no_changes', 'Nothing to change — edit a line, a charge or the notes, or add/remove one.');
  }

  const touched = new Set<string>();
  for (const c of [...qtyChanges, ...removals]) {
    const id = String((c as any)?.itemId || '');
    if (!id) continue;
    if (touched.has(id)) return fail('duplicate_item', 'An item can only appear once per amendment.', id);
    touched.add(id);
  }
  // Every overlay edit targets a live line — a section header has no qty, no
  // price and no unit (only its label can change).
  const priced = [
    ...qtyChanges.map((c) => ({ id: c.itemId, what: 'quantity' })),
    ...[...units.map.values()].map((c) => ({ id: c.itemId, what: 'unit' })),
    ...[...rates.map.values()].map((c) => ({ id: c.itemId, what: 'rate' })),
    ...[...gsts.map.values()].map((c) => ({ id: c.itemId, what: 'GST' })),
  ];
  for (const c of priced) {
    if (isSectionItem(byId.get(c.id))) {
      return fail('section_line', 'A section header has no quantity, unit or price.', c.id);
    }
  }
  const liveLine = (id: string): { item: ItemLike } | { fail: ValidationFail } => {
    const item = byId.get(id);
    if (!item) return { fail: fail('unknown_item', 'That item is not on this sales order.', id) };
    if (isRemovedItem(item)) return { fail: fail('removed_item', 'That item was already removed from this sales order.', id) };
    return { item };
  };

  for (const c of qtyChanges) {
    const found = liveLine(c.itemId);
    if ('fail' in found) return found.fail;
    const want = Number(c.qty);
    if (!Number.isFinite(want) || want <= 0) {
      return fail('bad_qty', 'The amended quantity must be greater than zero.', c.itemId);
    }
    const done = Number(found.item.dispatchedQty ?? 0);
    if (want < done - 1e-6) {
      return fail('qty_below_dispatched', `Already dispatched ${done} — the amended quantity cannot go below that. Cancel the rest of the line instead (it settles as Dispatched).`, c.itemId);
    }
  }
  for (const c of renames.map.values()) {
    const found = liveLine(c.itemId);
    if ('fail' in found) return found.fail;
    if (!c.name) return fail('bad_name', 'An amended line needs an item name.', c.itemId);
  }
  for (const c of descriptions.map.values()) {
    const found = liveLine(c.itemId);
    if ('fail' in found) return found.fail;
  }
  for (const c of units.map.values()) {
    const found = liveLine(c.itemId);
    if ('fail' in found) return found.fail;
  }
  // Money lock: once a line has left the floor its rate/GST is history.
  for (const c of [...rates.map.values(), ...gsts.map.values()]) {
    const found = liveLine(c.itemId);
    if ('fail' in found) return found.fail;
    if (lineMoneyLocked(found.item)) {
      return fail('money_locked', MONEY_LOCKED_MESSAGE, c.itemId);
    }
  }
  for (const c of rates.map.values()) {
    if (!Number.isFinite(c.rate) || c.rate < 0) {
      return fail('bad_rate', 'The amended rate cannot be negative.', c.itemId);
    }
  }
  for (const c of gsts.map.values()) {
    if (!Number.isFinite(c.gstPct) || c.gstPct < 0 || c.gstPct > 100) {
      return fail('bad_gst', 'GST must be between 0 and 100.', c.itemId);
    }
  }
  for (const r of removals) {
    if (renames.map.has(r.itemId) || descriptions.map.has(r.itemId) || units.map.has(r.itemId) || rates.map.has(r.itemId) || gsts.map.has(r.itemId)) {
      return fail('conflicting_change', 'A line cannot be edited and removed in the same amendment.', r.itemId);
    }
    const item = byId.get(r.itemId);
    if (!item) return fail('unknown_item', 'That item is not on this sales order.', r.itemId);
    if (isRemovedItem(item)) {
      return fail('removed_item', 'That item was already removed from this sales order.', r.itemId);
    }
    // A section header never shipped — it is always removable.
    if (isSectionItem(item)) continue;
    if (item.dispatchState === 'dispatched' || Number(item.dispatchedQty ?? 0) > 1e-6) {
      return fail('already_dispatched', 'Dispatched quantities cannot be removed — amend the remainder instead.', r.itemId);
    }
  }
  for (const a of additions) {
    if (!str3(a.name)) return fail('bad_name', 'An added line needs an item name.');
    if (str3((a as any).kind) === 'section') continue;
    const want = Number(a.qty);
    if (!Number.isFinite(want) || want <= 0) {
      return fail('bad_qty', 'An added line needs a quantity greater than zero.');
    }
    const rate = a.rate === undefined || a.rate === null || (a.rate as any) === '' ? 0 : Number(a.rate);
    if (!Number.isFinite(rate) || rate < 0) {
      return fail('bad_rate', 'An added line needs a rate of zero or more.');
    }
    const gst = a.gstPct === undefined || a.gstPct === null ? 0 : Number(a.gstPct);
    if (!Number.isFinite(gst) || gst < 0 || gst > 100) {
      return fail('bad_gst', 'GST must be between 0 and 100.');
    }
  }
  // Header lock is checked LAST so a pure line/notes edit on a shipped order
  // still goes through.
  if (headerEditBlocked(items, args.currentHeader, header)) {
    return fail('money_locked', HEADER_LOCKED_MESSAGE);
  }
  return ok;
}

/** Item-only name kept for the pre-existing callers and guard mirrors. */
export const validateAmend = validateDetailsEdit;

/** Group one-per-line overlay changes, failing on a repeat. */
function onePerLine<T>(
  rows: readonly any[] | undefined | null,
  make: (row: any) => T,
): { ok: true; map: Map<string, T> } | { ok: false; fail: ValidationFail } {
  const map = new Map<string, T>();
  for (const row of rows || []) {
    const id = String((row as any)?.itemId || '');
    if (!id) continue;
    if (map.has(id)) return { ok: false, fail: fail('duplicate_item', 'An item can only appear once per amendment.', id) };
    map.set(id, make(row));
  }
  return { ok: true, map };
}

/** Range-check the order-header patch of an Edit Details save. */
export function validateHeaderPatch(header: DetailsHeaderPatch): Validation {
  if (header.txDiscountMode !== undefined && !['before_tax', 'after_tax'].includes(String(header.txDiscountMode))) {
    return fail('bad_header', 'The transaction discount must be applied before or after tax.');
  }
  if (header.txDiscountKind !== undefined && !['pct', 'amount'].includes(String(header.txDiscountKind))) {
    return fail('bad_header', 'The transaction discount must be a % or an amount.');
  }
  if (header.txDiscountValue !== undefined) {
    const v = Number(header.txDiscountValue);
    if (!Number.isFinite(v) || v < 0) return fail('bad_header', 'The transaction discount cannot be negative.');
    if (String(header.txDiscountKind ?? 'pct') === 'pct' && v > 100) return fail('bad_header', 'A percentage discount cannot exceed 100%.');
  }
  if (header.shippingCharge !== undefined) {
    const v = Number(header.shippingCharge);
    if (!Number.isFinite(v) || v < 0) return fail('bad_header', 'Packaging & Forwarding cannot be negative.');
  }
  if (header.shippingGstPct !== undefined) {
    const v = Number(header.shippingGstPct);
    if (!Number.isFinite(v) || v < 0 || v > 100) return fail('bad_header', 'Packaging & Forwarding GST must be between 0 and 100.');
  }
  if (header.roundOff !== undefined && !Number.isFinite(Number(header.roundOff))) {
    return fail('bad_header', 'Round-off must be a number.');
  }
  if (header.notes !== undefined && String(header.notes).length > 3000) return fail('bad_header', 'Notes are limited to 3000 characters.');
  if (header.terms !== undefined && String(header.terms).length > 3000) return fail('bad_header', 'Terms are limited to 3000 characters.');
  return ok;
}

/**
 * Validate a line-level floor cancel (unavailable stock): needs a
 * client-confirmation reason and at least one cancellable line. Each entry
 * cancels `qty` (omitted = full remaining); a partial qty leaves the line
 * open with a smaller balance, a full remainder removes the line. Fully
 * dispatched lines (nothing left) are never cancellable; partially-dispatched
 * lines can cancel up to their remaining balance. Cancelling every live line
 * in full stays a whole-SO cancel so partial vs full stays unambiguous.
 */
export function validateCancelItems(args: {
  items?: ItemLike[] | null;
  itemIds?: Array<string | { itemId: string }> | null;
  entries?: Array<{ itemId: string; qty?: number | null }> | null;
  reason?: string | null;
}): Validation {
  const reasonCheck = validateReason(args?.reason, 'Cancellation reason');
  if (!reasonCheck.ok) return reasonCheck;
  const fromIds = (args.itemIds || [])
    .map((e) => String((e as any)?.itemId ?? e ?? '').trim())
    .filter(Boolean)
    .map((itemId) => ({ itemId }));
  const raw = Array.isArray(args.entries) && args.entries.length > 0 ? args.entries : fromIds;
  const ids = raw.map((e) => String((e as any)?.itemId ?? '').trim()).filter(Boolean);
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    return fail('no_items', 'Select at least one pending item to cancel.');
  }
  if (unique.length !== ids.length) {
    return fail('duplicate_item', 'An item can only be cancelled once per action.');
  }
  const byId = new Map((args.items || []).map((it) => [it.id, it]));
  const open = (args.items || []).filter((it) => isLiveLine(it));
  let fullLines = 0;
  for (const entry of raw) {
    const id = String((entry as any)?.itemId ?? '').trim();
    const item = byId.get(id);
    if (!item) return fail('unknown_item', 'That item is not on this sales order.', id);
    if (isRemovedItem(item)) {
      return fail('removed_item', 'That item was already removed from this sales order.', id);
    }
    const total = effectiveQty(item);
    const done = Number(item.dispatchedQty ?? 0);
    const remaining = Math.max(0, total - done);
    if (remaining <= 1e-6) {
      return fail('already_dispatched', 'Nothing left to cancel on this line — the goods already left.', id);
    }
    const rawQty = (entry as any)?.qty;
    if (rawQty === undefined || rawQty === null || rawQty === '') continue;
    const want = Number(rawQty);
    if (!Number.isFinite(want) || want <= 0) {
      return fail('bad_qty', 'Cancel quantity must be greater than zero.', id);
    }
    if (want > remaining + 1e-6) {
      return fail('bad_qty', `Only ${remaining} left on this line.`, id);
    }
    if (want >= remaining - 1e-6) fullLines++;
    else {
      // Partial qty on a line — leaves live work, never counts as a full line.
    }
  }
  // Entries without an explicit qty default to the full remainder.
  for (const entry of raw) {
    const rawQty = (entry as any)?.qty;
    if (rawQty === undefined || rawQty === null || rawQty === '') fullLines++;
  }
  // Cancelling every open line in full after something already shipped is a
  // legit item-level cancel: the shipped qty stands, the pending remainder is
  // written off, and the order concludes as dispatched (see deriveLifecycle).
  // With nothing shipped yet it would be indistinguishable from a whole-SO
  // cancel, so that case still redirects to Cancel SO.
  const anyShipped = (args.items || []).some(
    (it) => Number((it as any)?.dispatchedQty ?? 0) > 1e-6 || it?.dispatchState === 'dispatched',
  );
  if (!anyShipped && fullLines >= open.length && open.length > 0) {
    return fail('last_line', 'That is every pending item — use Cancel SO for the whole order instead.');
  }
  return ok;
}

/**
 * Validate a full-SO floor cancel: needs a client-confirmation reason and the
 * order must not already be out (floor-cancelled or Zoho cancelled/void).
 */
export function validateLocalCancel(args: { reason?: string | null; order?: OrderLike | null; localCancelledAt?: string | null }): Validation {
  if (args?.localCancelledAt) {
    return fail('already_cancelled', 'This sales order is already cancelled on the floor.');
  }
  if (isCancelledOrder(args?.order)) {
    return fail('already_cancelled', 'The source already cancelled this sales order — nothing to cancel.');
  }
  return validateReason(args?.reason, 'Cancellation reason');
}
