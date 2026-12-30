// ── CRM order workflow: types + identity helpers ───────────────────────────
//
// The dispatch floor. A sales order syncs from Zoho Books into `CrmSalesOrder`,
// its line items become `CrmSoItem` rows, and the floor schedules each item for
// a tentative dispatch date, then dispatches it on the day.
//
// Lifecycle mirrors live in TWO places on purpose (single source of truth per
// side, same names + semantics):
//   backend  → src/modules/crm/scheduling.ts
//   frontend → src/crm/lifecycle.ts
// `scripts/guards/crm-lifecycle.test.mjs` asserts they agree on shared fixtures.
//
// Zoho stays READ-ONLY. Nothing in this module writes back to Zoho Books.
import type { ItemMedia } from '../../shared/item-media';

/** Local order lifecycle. Derived — never set by hand except for `cancelled`. */
export const LIFECYCLES = [
  'unscheduled',
  'partially_scheduled',
  'scheduled',
  'partially_dispatched',
  'dispatched',
  'cancelled',
] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];

/** Per-item dispatch state. `unscheduled` + a reason = blocked item. */
export const ITEM_STATES = ['unscheduled', 'scheduled', 'dispatched'] as const;
export type ItemState = (typeof ITEM_STATES)[number];

/** Audit kinds written to CrmScheduleEvent (append-only). */
export const EVENT_KINDS = [
  'schedule',
  'reschedule',
  'delay',
  'dispatch',
  'partial_dispatch',
  'source_deleted',
  'confirmed_removal',
  'address_updated',
  'item_amended',
  'item_removed',
  'item_added',
  'details_edited',
  'order_cancelled_local',
  'order_reopened_local',
  'item_cancelled',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** Zoho statuses that mean "this order is out of the working queues". */
export const CANCELLED_STATUSES = new Set(['cancelled', 'void']);

/** A delay/reschedule reason must actually say something. */
export const REASON_MIN = 10;

/** Free-text presets offered in the reschedule dialog (UI mirror). */
export const DELAY_REASON_PRESETS = [
  'Vendor delayed the material',
  'Material shortage / awaiting stock',
  'Payment hold — awaiting clearance',
  'Transporter not available',
  'Customer requested a later date',
  'Quality check pending',
] as const;

/** IST calendar day (YYYY-MM-DD). The dispatch floor runs on IST days. */
export function istToday(now: Date = new Date()): string {
  return new Date(now.getTime() + (5 * 60 + 30) * 60 * 1000).toISOString().slice(0, 10);
}

/** True when `day` (YYYY-MM-DD) is a valid date string. */
export function isDayString(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

/**
 * Org-scoped identity for a sales order. Identical SO numbers in two Zoho orgs
 * are distinct pipeline rows (same rule as the old KV snapshot keys).
 */
export function soKey(org: string | null | undefined, soNumber: string): string {
  return `${org || ''}:${soNumber || ''}`;
}

/** Shipped row shape (what the API returns to the dashboard). */
export interface CrmOrderRow {
  id: string;
  org: string;
  soNumber: string;
  zohoId: string;
  customerName: string;
  customerId: string;
  customerUnitId: string;
  customerUnitName: string;
  value: number;
  currency: string;
  orderStatus: string;
  invoicedStatus: string;
  shippedStatus: string;
  paidStatus: string;
  status: string;
  salesperson: string;
  /** Zoho reference number — in practice the EST number (EST-024014). */
  referenceNumber: string;
  /** Sales region owning this order (R1–R4). Derived every sync tick from the
   *  estimate behind `referenceNumber`; '' = unmapped. Never hand-edited. */
  region: string;
  billingAddress: string;
  shippingAddress: string;
  /** Set when a human edits the address on the floor — the sync then leaves it alone. */
  billingAddressEditedAt: string | null;
  billingAddressEditedBy: string | null;
  shippingAddressEditedAt: string | null;
  shippingAddressEditedBy: string | null;
  /** Payment line extracted from Zoho's free-text `terms` (source-owned, display-only). */
  paymentTerms: string;
  /** Accepted quote's charges (mig 0269) so the SO PDF prints the same totals.
   *  `shippingCharge` (base) + `shippingGstPct` are the ONE unified
   *  Packaging & Forwarding charge (2026-12-22) — quote stage and SO share it. */
  txDiscountMode: string;
  txDiscountKind: string;
  txDiscountValue: number;
  shippingCharge: number;
  shippingGstPct: number;
  roundOff: number;
  notes: string;
  terms: string;
  /** First dispatch-floor "Edit Details" header save (mig 0272). Once set the
   *  legacy sync never rewrites `value` / the shipping charge again. */
  detailsEditedAt?: string | null;
  detailsEditedBy?: string | null;
  createdDate: string;
  lifecycle: Lifecycle;
  sourceState: 'active' | 'deleted_source';
  soDelayReason: string | null;
  missCount: number;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  deletedDetectedAt: string | null;
  /** Full-SO floor cancel (client-confirmed). Distinct from Zoho status=cancelled. */
  localCancelledAt: string | null;
  localCancelledBy: string | null;
  localCancelReason: string | null;
  /** Sales → dispatch context written once at Accept ('' on legacy orders):
   *  what the dispatch team must know + the sales reference it answers. */
  dispatchNote: string;
  dispatchRefNo: string;
  /** Transport & Delivery captured at Accept: category option value + child
   *  method value (mig 0278) and optional remarks. */
  dispatchCategory: string;
  dispatchMethod: string;
  dispatchRemarks: string;
  items?: CrmItemRow[];
  /** Number of line items on this order (populated on list views). */
  itemCount?: number;
  /** Scheduled items dated today or earlier and still not dispatched. */
  dueToday?: number;
  overdue?: boolean;
}

export interface CrmItemRow {
  id: string;
  soId: string;
  lineKey: string;
  name: string;
  sku: string;
  description: string;
  /** `item` is a priced line; `section` is a non-priced group header row. */
  kind?: 'item' | 'section';
  /** Client attachments copied from the accepted quotation line. */
  media: ItemMedia[];
  qty: number;
  unit: string;
  rate: number;
  itemTotal: number;
  /** GST % of the line (itemTotal is the base). 0 = unknown. */
  gstPct: number;
  dispatchState: ItemState;
  tentativeDispatchDate: string | null;
  delayReason: string | null;
  dispatchedQty: number;
  dispatchedAt: string | null;
  scheduledBy: string | null;
  scheduledAt: string | null;
  /** Client-confirmed qty override (NULL = follow Zoho qty). Sync never clears it. */
  amendedQty: number | null;
  /** Client-confirmed net-rate / GST% / unit overlays (NULL = follow source). */
  amendedRate: number | null;
  amendedGstPct: number | null;
  amendedUnit: string | null;
  /** Client-confirmed name override (NULL = follow Zoho `name`). The sync never writes it. */
  amendedName: string | null;
  /** Client-confirmed description override (NULL = follow source `description`). */
  amendedDescription: string | null;
  /** Floor removal marker — removed lines stay in DB but leave every queue. */
  removedAt: string | null;
  removedBy: string | null;
  /** True for lines added by the floor (no Zoho lineKey; the sync ignores them). */
  isLocalAdded: boolean;
}

/** Dashboard tab → the predicate that fills it (see queues.ts semantics). */
export const VIEWS = [
  'dispatch-floor',
  'unscheduled',
  'scheduled',
  'dispatched',
  'cancelled',
  'source-deleted',
  'all',
  // Unified Sales → Dispatch buckets (region-owned view).
  'incomplete',
  'completed',
] as const;
export type View = (typeof VIEWS)[number];

/** The sales-facing split: everything still owed vs fully paid.
 *  Incomplete runs the whole pipeline — unscheduled → scheduled → dispatched —
 *  until the payment process completes. Cancelled / source-deleted belong to
 *  neither bucket. */
export const SALES_BUCKETS = ['incomplete', 'completed'] as const;
export type SalesBucket = (typeof SALES_BUCKETS)[number];

export function normalizeSalesBucket(v: unknown): SalesBucket {
  return String(v ?? '').trim() === 'completed' ? 'completed' : 'incomplete';
}

export function normalizeView(v: unknown): View {
  const s = String(v ?? '').trim();
  return (VIEWS as readonly string[]).includes(s) ? (s as View) : 'dispatch-floor';
}
