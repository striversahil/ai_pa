// ── Schedule window: the dispatch floor's floating calendar read ────────────
//
// ONE projection behind GET /api/crm/schedule: every live scheduled line in an
// inclusive IST day window, across the WHOLE floor (never paged - a calendar
// that silently misses a day is worse than no calendar). The membership rule is
// scheduledWindowLines (scheduling-parts/pure.ts; mirror note there), the
// grouping happens here, and the backend stays the only source of truth: the
// floating window renders exactly what it is sent, never a re-derivation.
//
// Region scoping is the caller's floor scope (scopedRegion in the route) and
// rides regionMatches, the same predicate the floor lists use. A window that
// starts in the past is clamped to IST today: the calendar only ever projects
// the upcoming days.
import { effectiveName, effectiveQty, scheduledWindowLines } from './scheduling-parts/pure';
import type { CrmItemRow, CrmOrderRow } from './types';
import { isDayString, istToday } from './types';
import { regionMatches } from './region';
import { floorSnapshot, withFlags, withProofDocs } from './store-parts/io';
import { CrmError, toOrderView } from './store-parts/pure';

/** Widest span the calendar may ask for: a quarter (matches the daily export). */
export const SCHEDULE_WINDOW_MAX_DAYS = 93;

/** One scheduled line on one IST day, already vendor-free. */
export interface ScheduleWindowEntry {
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

export interface ScheduleWindowResult {
  from: string;
  to: string;
  today: string;
  entries: ScheduleWindowEntry[];
  /** The orders backing the entries - opening a line opens the panel. */
  orders: CrmOrderRow[];
}

export interface ScheduleWindowArgs {
  from?: unknown;
  to?: unknown;
  region?: unknown;
}

const DAY_MS = 86_400_000;

/**
 * Read the schedule window. The route owns auth/scope; this module owns the
 * window validation + the projection. Throws CrmError: bad_day, bad_range,
 * range_too_long - and an all-past window returns an empty, well-formed body.
 */
export async function scheduleWindow(args: ScheduleWindowArgs): Promise<ScheduleWindowResult> {
  const today = istToday();
  const from = String(args.from ?? '').trim();
  const to = String(args.to ?? '').trim();
  if (!isDayString(from) || !isDayString(to)) {
    throw new CrmError('The schedule window needs real from/to days (YYYY-MM-DD).', 400, 'bad_day');
  }
  if (from > to) throw new CrmError('The schedule window starts after it ends.', 400, 'bad_range');
  const span = Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY_MS) + 1;
  if (span > SCHEDULE_WINDOW_MAX_DAYS) {
    throw new CrmError('The schedule window can span at most ' + SCHEDULE_WINDOW_MAX_DAYS + ' days.', 400, 'range_too_long');
  }

  // Never project the past: a caller asking for an earlier start gets today.
  const start = from < today ? today : from;
  if (start > to) return { from, to, today, entries: [], orders: [] };

  const scope = String(args.region ?? '').trim();
  const snapshot = await floorSnapshot();
  const ordersById = new Map<string, CrmOrderRow>();
  const entries: ScheduleWindowEntry[] = [];
  for (const row of snapshot.rows) {
    const items = (snapshot.items[String((row as any).id)] || []) as CrmItemRow[];
    const order = toOrderView(row, items);
    if (!regionMatches(order.region, scope)) continue;
    const lines = scheduledWindowLines(order, start, to);
    if (lines.length === 0) continue;
    ordersById.set(order.id, order);
    for (const line of lines) {
      entries.push({
        date: String(line.tentativeDispatchDate).slice(0, 10),
        orderId: String(order.id),
        itemId: String(line.id),
        soNumber: String(order.soNumber ?? ''),
        customerName: String(order.customerName ?? ''),
        region: String(order.region ?? ''),
        name: effectiveName(line),
        qty: Math.round((effectiveQty(line) - Number(line.dispatchedQty ?? 0)) * 1000) / 1000,
        unit: String(line.unit ?? ''),
      });
    }
  }
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.soNumber.localeCompare(b.soNumber) || a.name.localeCompare(b.name));

  const orders = await withProofDocs([...ordersById.values()].map((o) => withFlags(o, today)));
  return { from: start, to, today, entries, orders };
}
