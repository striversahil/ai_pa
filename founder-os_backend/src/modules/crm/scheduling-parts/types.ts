// Extracted verbatim from scheduling.ts by scripts/refactor/split-module.mjs.
// scheduling.ts re-exports everything public here, so existing imports keep working.
import type { ItemState } from "../types";

/** The minimum an item must expose for lifecycle/overdue logic. */
export interface ItemLike {
  id: string;
  dispatchState: ItemState;
  tentativeDispatchDate?: string | null;
  delayReason?: string | null;
  qty?: number;
  dispatchedQty?: number;
  /** Client-confirmed qty override (NULL = follow Zoho qty). */
  amendedQty?: number | null;
  /** Line name as Zoho / the floor wrote it. */
  name?: string;
  /** Line kind: `section` rows are print-only group headers (no qty, no work). */
  kind?: 'item' | 'section' | string | null;
  /** Line description as Zoho / the accepted quote wrote it. */
  description?: string;
  /** Client-confirmed name override (NULL = follow Zoho name). */
  amendedName?: string | null;
  /** Client-confirmed description override (NULL = follow source description). */
  amendedDescription?: string | null;
  /** Line unit / net rate / GST% as the source wrote them. */
  unit?: string;
  rate?: number;
  gstPct?: number;
  /** Client-confirmed unit / net-rate / GST% overrides (NULL = follow source). */
  amendedUnit?: string | null;
  amendedRate?: number | null;
  amendedGstPct?: number | null;
  /** Floor removal marker — removed lines leave every queue. */
  removedAt?: string | null;
  /** True for lines added by the floor (no Zoho lineKey). */
  isLocalAdded?: boolean | null;
}

/** Order-level inputs that can override the derived lifecycle. */
export interface OrderLike {
  status?: string | null;
  orderStatus?: string | null;
}

// ── Validation ──────────────────────────────────────────────────────────────

export type ValidationOk = { ok: true };

export type ValidationFail = { ok: false; code: string; message: string; itemId?: string };

export type Validation = ValidationOk | ValidationFail;

export interface ScheduleEntry {
  itemId: string;
  /** YYYY-MM-DD tentative dispatch date; omit/null when the item can't go today. */
  date?: string | null;
  /** Item-level delay reason (required for every undated item). */
  reason?: string | null;
}

export interface ScheduleArgs {
  /** IST today (YYYY-MM-DD). */
  today: string;
  /** Every item currently on the order. */
  items: readonly ItemLike[];
  /** Items the dispatch executive touched in this call. */
  entries: readonly ScheduleEntry[];
  /** Whole-order delay reason — only valid when NOTHING is scheduled. */
  soReason?: string | null;
}

export interface RescheduleEntry {
  itemId: string;
  /** New committed date (YYYY-MM-DD). */
  date?: string | null;
}

export interface RescheduleArgs {
  today: string;
  items: readonly ItemLike[];
  entries: readonly RescheduleEntry[];
  /** Comprehensive reason for the slip — always mandatory. */
  reason?: string | null;
}

export interface DispatchEntry {
  itemId: string;
  /** Quantity going out now; defaults to the full remaining quantity. */
  qty?: number | null;
}

/**
 * Fresh proof for one dispatch action (decided 2026-11-04): every Mark
 * dispatched — full or partial — consumes a fresh INVOICE PDF. Before/after
 * packing photos and the transport receipt / courier receipt / packing list are
 * optional and ride along when the floor has them. IDs reference SoAttachment
 * rows; the store verifies ownership/kind/mime/freshness (shape-only here).
 */
export interface DispatchProof {
  invoiceId?: string | null;
  beforeId?: string | null;
  afterId?: string | null;
  transportId?: string | null;
  courierId?: string | null;
  packingListId?: string | null;
}

export interface DispatchArgs {
  items: readonly ItemLike[];
  entries: readonly DispatchEntry[];
  /** Required: no proof, no dispatch (even partial) — unless `requireInvoice`
   *  is false, i.e. Setting `crm:invoice_gate` is `off`. */
  proof?: DispatchProof | null;
  /** Invoice-PDF gate (Setting `crm:invoice_gate`). Absent = required. */
  requireInvoice?: boolean;
}

// ── Amendments (floor overlay, client-confirmed) ─────────────────────────────

export interface AmendQtyChange {
  itemId: string;
  /** New total quantity (must stay ≥ already-dispatched). */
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
  /** Client-confirmed line: name + qty required, rate/unit follow when known. */
  name: string;
  qty: number;
  unit?: string | null;
  rate?: number | null;
  description?: string | null;
  /** GST % of the new line (default: the template/order default). */
  gstPct?: number | null;
  /** `section` = a print-only group header (no qty, no rate, no work). */
  kind?: 'item' | 'section' | null;
}

/** Client confirmed a different unit (blank = follow the source unit again). */
export interface AmendUnit {
  itemId: string;
  unit: string;
}

/** Client confirmed a different NET unit rate (never below 0). */
export interface AmendRate {
  itemId: string;
  rate: number;
}

/** Client confirmed a different GST % on the line (0–100). */
export interface AmendGst {
  itemId: string;
  gstPct: number;
}

/** The order-header half of a dispatch "Edit Details" save. Every key is
 *  optional: an absent key keeps the stored value, a present one replaces it. */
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
  /** Stored header, when the caller has it — enables the shipped-money lock. */
  currentHeader?: DetailsHeaderPatch | null;
  header?: DetailsHeaderPatch | null;
  qtyChanges?: readonly AmendQtyChange[];
  /** Name corrections (the client confirmed the line reads differently). */
  nameChanges?: readonly AmendRename[];
  /** Description corrections (blank = follow the source description again). */
  descriptionChanges?: readonly AmendDescription[];
  unitChanges?: readonly AmendUnit[];
  rateChanges?: readonly AmendRate[];
  gstChanges?: readonly AmendGst[];
  /** Lines the client dropped. */
  removals?: readonly AmendRemove[];
  /** Lines the client added. */
  additions?: readonly AmendAdd[];
  /** Why the document changed — mandatory, at least REASON_MIN characters. */
  reason?: string | null;
}

/** The item-only shape of a details edit (kept so existing callers/guards
 *  keep compiling — the write path is the same one). */
export type AmendArgs = DetailsEditArgs;

export interface LocalCancelArgs {
  /** Floor-cancel marker already on the order (when set, the order is out). */
  localCancelledAt?: string | null;
}

// ── Partial line cancel (floor overlay, unavailable stock) ───────────────────

export interface CancelItemEntry {
  itemId: string;
  /** Quantity to cancel; omitted/null = the full remaining quantity. */
  qty?: number | null;
}

export interface CancelItemsArgs {
  items: readonly ItemLike[];
  /** Legacy full-line path (each id = full remaining). Prefer `entries`. */
  itemIds?: Array<string | { itemId: string }> | null;
  /** Partial-quantity path (qty omitted = full remaining). */
  entries?: readonly CancelItemEntry[] | null;
  /** Client-confirmation reason — the whole audit trail. Always mandatory. */
  reason?: string | null;
}
