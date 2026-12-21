/**
 * Debtors Tracker — region-wise collection performance for an inclusive day
 * period. Pure: no DB/framework imports, so guards and both runtimes share it.
 *
 * The roll-forward is exact by construction:
 *   closing = opening + invoiced − preReceiptsOnNew − otherAdjustments − invoiceCollections
 * where opening/closing are the same total receivable snapshots the dashboard
 * shows, invoiceCollections are receipts dated inside the period applied to
 * bills, and advances are reported separately (they reduce Net due, not Total
 * receivable). Region comes from the customer mapping (live Customer Master
 * for master-sourced rows), never from the receipt row.
 */
import {
  AS_OF_MAX_SPAN_DAYS, collectionDay, invoiceDay, rowVisibleAt,
} from './as-of';
import { buildLiveInvoices } from './ledger';
import {
  daysBetween, isAdvanceCollection, isIsoDate, round2, weekStart,
} from './shared';

export const PERFORMANCE_REGIONS = ['R1', 'R2', 'R3', 'R4', ''] as const;

export interface PerformanceRegionRow {
  /** R1–R4, '' for unmapped, 'ALL' on the totals row. */
  region: string;
  /** Total receivable at close of the day before the period. */
  opening: number;
  /** Gross invoice value booked inside the period. */
  invoiced: number;
  /** Receipts dated before the period applied to bills booked in the period. */
  preReceiptsOnNew: number;
  /** Exact receivable increase not explained by period invoice collections. */
  netAddition: number;
  /** Non-cash residual (sheet-received deltas etc.); 0 on the clean path. */
  otherAdjustments: number;
  /** All receipts dated inside the period (including advances/unmatched). */
  collections: number;
  /** Period receipts that settled invoice balances. */
  invoiceCollections: number;
  /** Period receipts booked as customer advances. */
  advanceCollections: number;
  /** Period receipts with no invoice resolution (never touch balances). */
  unmatchedCollections: number;
  /** Total receivable at close of the period end day. */
  closing: number;
  receivableChange: number;
  /** Invoice collections ÷ (opening + netAddition), percent (2dp). */
  collectionRate: number;
  invoiceCount: number;
  receiptCount: number;
}

export interface DebtorsPerformance {
  /** Inclusive period start (YYYY-MM-DD). */
  from: string;
  /** Inclusive period end (YYYY-MM-DD). */
  to: string;
  /** Snapshot date for opening receivable (day before `from`). */
  openingDate: string;
  /** Always R1, R2, R3, R4, then Unmapped (''). */
  rows: PerformanceRegionRow[];
  totals: PerformanceRegionRow;
}

export interface PerformanceParams {
  from: string;
  to: string;
  openingDate: string;
  error?: string;
}

export function addDaysIso(iso: string, days: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(t)) return iso;
  return new Date(t + Math.trunc(days) * 86_400_000).toISOString().slice(0, 10);
}

/** Monday–Sunday of the calendar week before the week containing `iso`. */
export function lastWeekFor(iso: string): { from: string; to: string } {
  const monday = weekStart(iso) || iso;
  return { from: addDaysIso(monday, -7), to: addDaysIso(monday, -1) };
}

/**
 * Resolve `?perfFrom=&perfTo=` (inclusive). Both or neither:
 * - explicit pair → clamped to the snapshot date, validated, span-capped
 * - neither + historical comparison `rangeFrom` → follows the range (from+1..asOf)
 * - neither, live → last completed week (Mon–Sun)
 */
export function parsePerformanceParams(
  input: { perfFrom?: unknown; perfTo?: unknown },
  opts: { asOf: string; today: string; rangeFrom?: string | null },
): PerformanceParams {
  const rawFrom = String(input.perfFrom ?? '').trim();
  const rawTo = String(input.perfTo ?? '').trim();
  const fallback = () => {
    if (opts.rangeFrom) {
      const from = addDaysIso(opts.rangeFrom, 1);
      if (from <= opts.asOf) return { from, to: opts.asOf, openingDate: opts.rangeFrom };
    }
    const week = lastWeekFor(opts.asOf);
    return { ...week, openingDate: addDaysIso(week.from, -1) };
  };
  if (!rawFrom && !rawTo) return fallback();
  if (!rawFrom || !rawTo) {
    return { ...fallback(), error: 'perfFrom and perfTo must be supplied together' };
  }
  if (!isIsoDate(rawFrom)) return { ...fallback(), error: 'perfFrom must be YYYY-MM-DD' };
  if (!isIsoDate(rawTo)) return { ...fallback(), error: 'perfTo must be YYYY-MM-DD' };
  let to = rawTo < opts.today ? rawTo : opts.today;
  if (opts.asOf < to) to = opts.asOf;
  if (rawFrom > to) return { ...fallback(), error: 'perfFrom must be on or before perfTo' };
  if (daysBetween(rawFrom, to) > AS_OF_MAX_SPAN_DAYS) {
    return { ...fallback(), error: `Performance range is limited to ${AS_OF_MAX_SPAN_DAYS} days` };
  }
  return { from: rawFrom, to, openingDate: addDaysIso(rawFrom, -1) };
}

function emptyRow(region: string): PerformanceRegionRow {
  return {
    region,
    opening: 0, invoiced: 0, preReceiptsOnNew: 0, netAddition: 0, otherAdjustments: 0,
    collections: 0, invoiceCollections: 0, advanceCollections: 0, unmatchedCollections: 0,
    closing: 0, receivableChange: 0, collectionRate: 0, invoiceCount: 0, receiptCount: 0,
  };
}

function normalizeRegion(value: string): string {
  const r = String(value || '').trim().toUpperCase();
  return r === 'R1' || r === 'R2' || r === 'R3' || r === 'R4' ? r : '';
}

export function buildPerformance(input: {
  invoices: any[];
  collections: any[];
  eventsByInvoice?: Map<string, Array<{ day?: string | null; amount?: number | null }>>;
  from: string;
  to: string;
  /** Customer-name → R1–R4 ('' unmapped); must match the payload's mapping. */
  regionOf: (customerName: string) => string;
}): DebtorsPerformance {
  const { invoices, collections, eventsByInvoice, from, to } = input;
  const openingDate = addDaysIso(from, -1);
  const regionOf = (name: string) => normalizeRegion(input.regionOf(name));
  const rows = new Map<string, PerformanceRegionRow>();
  for (const id of PERFORMANCE_REGIONS) rows.set(id, emptyRow(id));
  const rowFor = (name: string) => rows.get(regionOf(name))!;

  // Opening + closing snapshots use the exact same effective-received rules
  // as the dashboard payload, grouped into the five region buckets.
  const opening = buildLiveInvoices(invoices, collections, openingDate, { asOf: openingDate, eventsByInvoice });
  for (const inv of opening.liveInvoices) {
    rowFor(inv.customerName).opening = round2(rowFor(inv.customerName).opening + (Number(inv.balance) || 0));
  }
  const closing = buildLiveInvoices(invoices, collections, to, { asOf: to, eventsByInvoice });
  for (const inv of closing.liveInvoices) {
    rowFor(inv.customerName).closing = round2(rowFor(inv.customerName).closing + (Number(inv.balance) || 0));
  }

  // Bills booked inside the period (inclusive), plus receipts dated before
  // the period that already settled those new bills.
  const bookings = invoices.filter((inv) => {
    const day = invoiceDay(inv);
    return !!day && day >= from && day <= to && rowVisibleAt(inv, to);
  });
  const bookedIds = new Set(bookings.map((inv) => String(inv.id)));
  for (const inv of bookings) {
    const row = rowFor(inv.customerName);
    row.invoiced = round2(row.invoiced + (Number(inv.invoiceAmount) || 0));
    row.invoiceCount += 1;
  }
  for (const c of collections) {
    if (isAdvanceCollection(c) || !c.resolvedInvoiceId) continue;
    if (!bookedIds.has(String(c.resolvedInvoiceId))) continue;
    const day = collectionDay(c);
    if (!day || day >= from || !rowVisibleAt(c, to)) continue;
    const inv = bookings.find((x) => String(x.id) === String(c.resolvedInvoiceId));
    if (!inv) continue;
    const row = rowFor(inv.customerName);
    row.preReceiptsOnNew = round2(row.preReceiptsOnNew + (Number(c.amount) || 0));
  }

  // Receipts dated inside the period, tagged by the customer's region.
  for (const c of collections) {
    const day = collectionDay(c);
    if (!day || day < from || day > to || !rowVisibleAt(c, to)) continue;
    const row = rowFor(c.customerName);
    const amount = Number(c.amount) || 0;
    row.collections = round2(row.collections + amount);
    row.receiptCount += 1;
    if (isAdvanceCollection(c)) {
      row.advanceCollections = round2(row.advanceCollections + amount);
    } else if (c.resolvedInvoiceId) {
      row.invoiceCollections = round2(row.invoiceCollections + amount);
    } else {
      row.unmatchedCollections = round2(row.unmatchedCollections + amount);
    }
  }

  const totals = emptyRow('ALL');
  const outRows: PerformanceRegionRow[] = [];
  for (const id of PERFORMANCE_REGIONS) {
    const row = rows.get(id)!;
    row.receivableChange = round2(row.closing - row.opening);
    row.netAddition = round2(row.closing - row.opening + row.invoiceCollections);
    row.otherAdjustments = round2(row.invoiced - row.preReceiptsOnNew - row.netAddition);
    const exposed = row.opening + row.netAddition;
    row.collectionRate = exposed > 0 ? round2((row.invoiceCollections / exposed) * 100) : 0;
    outRows.push(row);

    totals.opening = round2(totals.opening + row.opening);
    totals.invoiced = round2(totals.invoiced + row.invoiced);
    totals.preReceiptsOnNew = round2(totals.preReceiptsOnNew + row.preReceiptsOnNew);
    totals.netAddition = round2(totals.netAddition + row.netAddition);
    totals.otherAdjustments = round2(totals.otherAdjustments + row.otherAdjustments);
    totals.collections = round2(totals.collections + row.collections);
    totals.invoiceCollections = round2(totals.invoiceCollections + row.invoiceCollections);
    totals.advanceCollections = round2(totals.advanceCollections + row.advanceCollections);
    totals.unmatchedCollections = round2(totals.unmatchedCollections + row.unmatchedCollections);
    totals.closing = round2(totals.closing + row.closing);
    totals.invoiceCount += row.invoiceCount;
    totals.receiptCount += row.receiptCount;
  }
  totals.receivableChange = round2(totals.closing - totals.opening);
  const totalExposed = totals.opening + totals.netAddition;
  totals.collectionRate = totalExposed > 0 ? round2((totals.invoiceCollections / totalExposed) * 100) : 0;

  return { from, to, openingDate, rows: outRows, totals };
}
