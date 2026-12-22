// crm/types.ts — dispatch-floor view types.
//
// Shape mirrors the backend API (src/modules/crm/types.ts → CrmOrderRow /
// CrmItemRow). Read-only client model: the server owns every transition.
import type { EnquiryMedia } from "@/types";
export const LIFECYCLES = [
  "unscheduled",
  "partially_scheduled",
  "scheduled",
  "partially_dispatched",
  "dispatched",
  "cancelled",
] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];

export const ITEM_STATES = ["unscheduled", "scheduled", "dispatched"] as const;
export type ItemState = (typeof ITEM_STATES)[number];

export const VIEWS = [
  "dispatch-floor",
  "unscheduled",
  "scheduled",
  "dispatched",
  "cancelled",
  "source-deleted",
  "all",
  // Unified Sales → Dispatch buckets (region-owned view).
  "incomplete",
  "completed",
] as const;
export type View = (typeof VIEWS)[number];

/** The sales-facing split: still owed vs paid in full. Cancelled and
 *  source-deleted orders belong to neither. */
export const SALES_BUCKETS = ["incomplete", "completed"] as const;
export type SalesBucket = (typeof SALES_BUCKETS)[number];

export interface CrmItem {
  id: string;
  soId: string;
  lineKey: string;
  name: string;
  sku: string;
  description: string;
  /** Client attachments copied from the accepted quotation line. */
  media: EnquiryMedia[];
  qty: number;
  unit: string;
  rate: number;
  itemTotal: number;
  /** GST % of the line (itemTotal is the base). 0 = unknown. */
  gstPct?: number;
  dispatchState: ItemState;
  tentativeDispatchDate: string | null;
  delayReason: string | null;
  dispatchedQty: number;
  dispatchedAt: string | null;
  scheduledBy: string | null;
  scheduledAt: string | null;
  /** Client-confirmed qty override (null = follow Zoho qty). */
  amendedQty?: number | null;
  /** Client-confirmed name override (null = follow Zoho name). */
  amendedName?: string | null;
  /** Floor removal marker — removed lines stay visible but leave every queue. */
  removedAt?: string | null;
  removedBy?: string | null;
  /** True for lines added by the floor (no Zoho lineKey). */
  isLocalAdded?: boolean;
}

export interface CrmEvent {
  id: string;
  kind: string;
  itemId: string | null;
  fromDate: string | null;
  toDate: string | null;
  reason: string | null;
  actor: string;
  qty: number | null;
  day: string;
  createdAt: string | null;
}

/** One batch line of a consumed dispatch proof (what went out, how much). */
export interface CrmProofItem {
  itemId: string;
  name: string;
  qty: number;
  unit?: string;
}

/** One attachment on a consumed dispatch proof — enough to draw a thumbnail
 *  and open the image/PDF in the shared big-view components. */
export interface CrmProofFile {
  id: string;
  kind: string;
  fileName: string;
  mime: string;
  size: number;
  /** Authed file route (`/api/crm/files/:id`), never a raw KV key. */
  url: string;
  uploadedBy: string;
  createdAt: string | null;
}

/** One consumed dispatch proof: invoice (required) + optional packing photos
 *  and transport/courier/packing-list documents. */
export interface CrmDispatchProof {
  id: string;
  invoiceId: string;
  /** True when the batch went out with the invoice gate off — `invoiceId` is
   *  a `no-invoice:` sentinel, not a file. */
  noInvoice?: boolean;
  beforeId: string | null;
  afterId: string | null;
  transportId: string | null;
  courierId: string | null;
  packingListId: string | null;
  /** Batch snapshot written at dispatch time — what went out in this batch. */
  items: CrmProofItem[];
  actor: string;
  day: string;
  createdAt: string | null;
  /** Resolved attachment metadata per slot (null when that slot was empty). */
  files?: {
    invoice: CrmProofFile | null;
    before: CrmProofFile | null;
    after: CrmProofFile | null;
    transport: CrmProofFile | null;
    courier: CrmProofFile | null;
    packingList: CrmProofFile | null;
  };
}

export interface CrmOrder {
  id: string;
  org: string;
  soNumber: string;
  zohoId: string;
  customerName: string;
  customerId: string;
  value: number;
  currency: string;
  orderStatus: string;
  invoicedStatus: string;
  shippedStatus: string;
  paidStatus: string;
  status: string;
  salesperson: string;
  /** The quote this order was raised from (its EST- number). Local orders
   *  carry it; a legacy source row may carry its own reference instead. */
  referenceNumber: string;
  /** Sales region owning this order (R1–R4; '' = unmapped). A local order
   *  copies the quote's region; a legacy row derives it on sync. */
  region: string;
  /** From the Zoho detail call; empty until the detail pass reaches the order. */
  billingAddress: string;
  shippingAddress: string;
  /** Set when a human corrects the address on the floor (sync then leaves it alone). */
  billingAddressEditedAt: string | null;
  billingAddressEditedBy: string | null;
  shippingAddressEditedAt: string | null;
  shippingAddressEditedBy: string | null;
  /** Payment line extracted from Zoho's free-text terms (source-owned, display-only). */
  paymentTerms: string;
  /** Packaging & forwarding (mig 0268): custom non-dispatchable charge. */
  packagingCharge: number;
  packagingNote: string;
  packagingBase: number;
  packagingGstPct: number;
  packagingEditedAt: string | null;
  packagingEditedBy: string | null;
  txDiscountMode?: string; txDiscountKind?: string; txDiscountValue?: number;
  shippingCharge?: number; shippingGstPct?: number; roundOff?: number;
  notes?: string; terms?: string;
  createdDate: string;
  lifecycle: Lifecycle;
  sourceState: "active" | "deleted_source";
  soDelayReason: string | null;
  missCount: number;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  deletedDetectedAt: string | null;
  /** Full-SO floor cancel (client-confirmed). Distinct from Zoho status=cancelled. */
  localCancelledAt?: string | null;
  localCancelledBy?: string | null;
  localCancelReason?: string | null;
  /** Sales → dispatch hand-off written at Accept ('' on legacy orders): the
   *  note the floor must read + the sales reference it answers. */
  dispatchNote?: string;
  dispatchRefNo?: string;
  items: CrmItem[];
  itemCount: number;
  dueToday?: number;
  overdue?: boolean;
  events?: CrmEvent[];
  /** Consumed dispatch proofs, newest first (each dispatch burns one triple). */
  proofs?: CrmDispatchProof[];
  /** Dispatch-paperwork checklist (list views only): true = attached on at
   *  least one proof of this order. Absent when the list row predates the
   *  split — cards must hide chips, never show all-pending. Mirror: the
   *  backend computes it in `store-parts/io.ts#proofDocsForOrders`. */
  proofDocs?: { before: boolean; after: boolean; transport: boolean; courier: boolean; packingList: boolean };
}

export interface CrmSummary {
  total: number;
  /** Lifecycle stage per order — the pipeline view. The dashboard's
   *  Unscheduled / Scheduled / Dispatched cards read the `tab*` totals
   *  below instead, because one order legitimately sits in several tabs. */
  unscheduled: number;
  partiallyScheduled: number;
  scheduled: number;
  partiallyDispatched: number;
  dispatched: number;
  cancelled: number;
  deletedSource: number;
  floorToday: number;
  overdue: number;
  /** Tab totals — item-level membership, so an SO can be counted twice. */
  tabUnscheduled: number;
  tabScheduled: number;
  tabDispatched: number;
  /** Fully floor-cancelled + partially line-cancelled orders. */
  tabCancelled: number;
  /** "Today's Dispatches" rows — due today OR overdue, counted ONCE (the tab
   *  badge). Never `floorToday + overdue`: those overlap on one order. */
  tabFloor: number;
  /** Items behind the two cards above (their "N items" hint). */
  dueTodayItems?: number;
  overdueItems?: number;
  /** Unified Sales → Dispatch buckets (after the viewer's region filter). */
  incomplete?: number;
  completed?: number;
  /** Per-region facet counts — always global, never narrowed by the filter.
   *  Key '' = unmapped. */
  regions?: Record<string, { incomplete: number; completed: number; total: number }>;
  /** Per-business-unit facet counts — same rule as `regions`. Key '' = none. */
  orgs?: Record<string, { incomplete: number; completed: number; total: number }>;
  /** Filter-popover facets for the selected status view (mig 2026-12-21). */
  facets?: { view?: string; bucket?: string; regionCounts?: Record<string, number>; orgCounts?: Record<string, number> };
}
/** Server-resolved viewer contract for the Sales → Dispatch panel. */
export interface CrmViewerMeta {
  staffId: string | null;
  name: string;
  /** Roster region ('' = not mapped). Managers get ''. */
  region: string;
  /** Root/sales-head/crm/dispatch — sees every region. */
  isManager: boolean;
 /** Floor transitions (schedule/dispatch/addresses/removal). Always true:
  * the floor is not role-gated (founder decision 2026-12-02). */
 canWrite: boolean;
 /** Tentative dates + delay reasons — same rule, always true. */
 canPromise: boolean;
  /** Addresses, amend, cancel items/order, packaging — every sales-dashboard
   *  reader, across regions (server-enforced, 2026-12-21). */
  canEditDetails?: boolean;
  /** Invoice gate (Setting `crm:invoice_gate`): `off` = dispatch without one. */
  invoiceGate: "enforce" | "off";
}

// ── Packaging & forwarding (mig 0268) ──────────────────────────────────────
// MIRROR: founder-os_backend/src/modules/crm/store-parts/pure.ts
// (packagingDelta / payableOrderValue). Source charges already sit inside
// `value` (packagingBase), so only the manual delta changes the payable total.
export function packagingDelta(order: { packagingCharge?: number; packagingBase?: number }): number {
  const round = (n: number) => Math.round(n * 100) / 100;
  return round((Number(order.packagingCharge) || 0) - (Number(order.packagingBase) || 0));
}

export function payableOrderValue(order: { value?: number; packagingCharge?: number; packagingBase?: number }): number {
  const round = (n: number) => Math.round(n * 100) / 100;
  return round((Number(order.value) || 0) + packagingDelta(order));
}

// ── Dispatch cash ledger (moved to the floor from Accounts, 2026-11-26) ──
/** One in/out cash row; `runningBalance` is computed server-side in day order. */
export interface CashEntry {
  id: string;
  day: string;
  direction: "in" | "out";
  kind: string;
  amount: number;
  party: string;
  purpose: string;
  mode: string;
  ref: string;
  note: string;
  enteredBy: string;
  runningBalance: number;
  createdAt: string;
}

/** Opening/in/out/closing for the ledger the server just served. */
export interface CashSummary {
  opening: number;
  totalIn: number;
  totalOut: number;
  closing: number;
  count: number;
}
/** Result of an expense paste — counts only; the ledger is refetched live. */
export interface CashImportResult {
  created: number;
  skippedExisting: number;
  total: number;
  skipped: Array<{ line: number; reason: string }>;
}

export const VIEW_LABELS: Record<View, string> = {
  "dispatch-floor": "Today's Dispatches",
  unscheduled: "To Schedule",
  scheduled: "Scheduled",
  dispatched: "Dispatched",
  cancelled: "Cancelled",
  "source-deleted": "Source Deleted",
  all: "All SOs",
  incomplete: "Incomplete",
  completed: "Completed",
};

/** Colour identity per lifecycle — the floor must be readable at a glance. */
export const LIFECYCLE_META: Record<Lifecycle, { label: string; chip: string; dot: string }> = {
  unscheduled: {
    label: "Unscheduled",
    chip: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30",
    dot: "bg-red-500",
  },
  partially_scheduled: {
    label: "Partially Scheduled",
    chip: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30",
    dot: "bg-amber-500",
  },
  scheduled: {
    label: "Scheduled",
    chip: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/30",
    dot: "bg-sky-500",
  },
  partially_dispatched: {
    label: "Partially Dispatched",
    chip: "bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/30",
    dot: "bg-violet-500",
  },
  dispatched: {
    label: "Dispatched",
    chip: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
    dot: "bg-emerald-500",
  },
  cancelled: {
    label: "Cancelled",
    chip: "bg-zinc-500/10 text-zinc-500 border-zinc-500/30",
    dot: "bg-zinc-400",
  },
};

/** Free-text presets offered in the reschedule / delay dialogs. */
export const DELAY_REASON_PRESETS = [
  "Vendor delayed the material",
  "Material shortage / awaiting stock",
  "Payment hold — awaiting clearance",
  "Transporter not available",
  "Customer requested a later date",
  "Quality check pending",
];

// ── Schedule window (the floor's floating calendar, 2026-12-04) ──

/** One scheduled line on one IST day — the calendar's own read shape. */
export interface ScheduleEntry {
  date: string;
  orderId: string;
  itemId: string;
  soNumber: string;
  customerName: string;
  region: string;
  name: string;
  /** Remaining qty to ship (never zero - zero-remainder lines are excluded). */
  qty: number;
  unit: string;
}

/** GET /api/crm/schedule — the whole inclusive window, never paged. */
export interface ScheduleWindow {
  from: string;
  to: string;
  today: string;
  entries: ScheduleEntry[];
  /** The orders backing the entries - opening a line opens the panel. */
  orders: CrmOrder[];
}
