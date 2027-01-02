// queues-cache.ts — KV-cached Management Review queues (single source of truth).
//
// Why this exists: the Active / Unprocessed tabs must be COMPLETE (every open
// row, however old — a Geetu-style miss is unacceptable) WITHOUT scanning D1
// on every render. The cursor-capped list endpoint bills a flat ~100 rows per
// page, so it can never serve a complete open queue once the table outgrows
// one page. Instead this module scans once per TTL (single-flight coalesced
// across isolates via `cached()`), partitions with the backend `queues.ts`
// predicates, and serves every render from KV after that.
//
// Cost contract:
//   - Per render: one 1-row D1 read (data revision) + one cache read.
//   - After any Enquiry / quotation write: the next read refreshes ONLY the
//     enquiries that changed (mig 0275) and never serves a copy older than the
//     database. See readQueues / refreshRows.
//   - Full scan: cold cache, or more than REFRESH_MAX changed enquiries.
//
// Frontend mirror: `ManagementReview.tsx` reads Active/Unprocessed whole and
// History whole (`GET /api/enquiries/queues?queue=history&all=1`).
// Queue semantics live in `queues.ts` — this file only caches + partitions.
import { cached, cacheSet } from '../../shared/cache';
import { shareFlight, type Flight } from '../../shared/single-flight';
import {
  isManagementPendingEnquiry,
  isManagementHistoryEnquiry,
  isProcurementPendingEnquiry,
  isProcurementHistoryEnquiry,
  isSentReopened,
  hasOpenQuery,
  hasResolvedQuery,
  isSalesPendingEnquiry,
  isQuoteUnderReview,
} from './queues';
import type { EnquiryStore } from './types';
import { attachLocalQuoteState } from './quote-state';

export const MGMT_QUEUES_KEY = 'enquiries:queues:v7';
export const MGMT_QUEUES_TTL_MS = 60_000;
/** With the database revision the copy is verified on every read, so its age
 *  only bounds how often the table is re-read from scratch. */
const VERIFIED_TTL_MS = 30 * 60_000;
/** Above this many changed enquiries a full scan is cheaper. */
const REFRESH_MAX = 180;
const SALES_QUOTED_CAP = 100;

export interface ManagementQueues {
  active: any[];
  unprocessed: any[];
  history: any[];
  historyTotal: number;
  /** Item-less rows: in NO predicate queue (every predicate needs items), so
   *  they ship separately and the dashboard renders them as their own
   *  "waiting on sales" section — otherwise a fresh enquiry is invisible. */
  empty: any[];
  /** Procurement partitions (same scan — the redacted queue endpoints serve
   *  these; redaction itself is applied at serve time, never cached). */
  procPending: any[];
  procHistory: any[];
  /** Sales-query partitions: open queries (Query tab Needs action) + recently
   *  answered (Query tab Resolved filter). Same scan, complete sets. */
  query: any[];
  queryResolved: any[];
  /** Sales Lead Engine work queue (no quotation yet / back in Lead Stage for revision). */
  salesPending: any[];
  /** Newest-touched quoted enquiries ("Quotation created" stage, capped). */
  salesQuoted: any[];
  /** Quote Stage rows whose local quotation is still under active review. */
  quoteReview: any[];
  computedAt: string;
}

/** What actually sits in KV: rows stored ONCE keyed by id, queues as id
 *  lists. Item bodies carry embedded media (a single row can be ~2.5MB), so
 *  caching the same row inside 5+ queue arrays duplicates ~17MB past KV's
 *  25MB value cap — the write then fails on every compute and each isolate
 *  re-scans D1+Zoho every TTL. Store-once keeps the value small enough to
 *  persist, which is what makes the flat-cost contract above real. */
interface CachedQueues {
  byId: Record<string, any>;
  active: string[];
  unprocessed: string[];
  history: string[];
  empty: string[];
  procPending: string[];
  procHistory: string[];
  query: string[];
  queryResolved: string[];
  salesPending: string[];
  salesQuoted: string[];
  quoteReview: string[];
  historyTotal: number;
  computedAt: string;
  /** EnquiryDataRev.rev read before the scan (null = unavailable). */
  rev: number | null;
}

/** Every live enquiry, newest first, with its quotation state: Quote Stage and
 *  the dead-requirement rule both read it, so a failed quotation read fails the
 *  build (the previous copy is served) instead of caching rows without it. */
async function scanRows(store: EnquiryStore): Promise<any[]> {
  const all = (await store.listEnquiries()) as any[];
  await attachLocalQuoteState(all, { strict: true });
  return all;
}

/** The previous copy with only the changed enquiries re-read, or null when a
 *  full scan is needed. Same rows and order as `scanRows`. */
async function refreshRows(store: EnquiryStore, prev: CachedQueues): Promise<any[] | null> {
  if (typeof prev.rev !== 'number' || !store.changedEnquiryIds || !store.listEnquiriesByIds) return null;
  const ids = await store.changedEnquiryIds(prev.rev, REFRESH_MAX + 1);
  if (!ids || ids.length > REFRESH_MAX) return null;
  if (ids.length === 0) return Object.values(prev.byId);
  const fresh = (await store.listEnquiriesByIds(ids)) as any[];
  await attachLocalQuoteState(fresh, { strict: true });
  const byId: Record<string, any> = { ...prev.byId };
  for (const k of ids) delete byId[k]; // deleted enquiries simply do not come back
  for (const e of fresh) byId[String(e.id)] = e;
  return Object.values(byId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function partitionQueues(all: any[], rev: number | null): CachedQueues {
  // Same partition as the frontend (`ManagementReview.tsx`): pending ⊂ open,
  // history disjoint, unprocessed = every non-history row carrying items,
  // empty = item-less rows that are NOT concluded (terminal rows live in
  // history even with zero items — otherwise they'd sit in both tabs).
  // Procurement partitions use the procurement predicates (`ProcurementQueue.tsx`).
  const id = (e: any) => String((e as any)?.id ?? '');
  const byId: Record<string, any> = {};
  for (const e of (all as any[])) { const k = id(e); if (k) byId[k] = e; }
  const ids = (rows: any[]) => rows.map(id).filter((k) => k && byId[k]);
  const active = (all as any[]).filter((e) => isManagementPendingEnquiry(e as any));
  const history = (all as any[]).filter((e) => isManagementHistoryEnquiry(e as any));
  const unprocessed = (all as any[]).filter(
    (e) => !isManagementHistoryEnquiry(e as any) && (((e as any).items ?? []).length > 0),
  );
  const empty = (all as any[]).filter((e) => (((e as any).items ?? []).length === 0) && !isManagementHistoryEnquiry(e as any));
  const procPending = (all as any[]).filter((e) => isProcurementPendingEnquiry(e as any));
  const procHistory = (all as any[]).filter((e) => isProcurementHistoryEnquiry(e as any));
  // Sales queries: open asks (needs action — management answers or forwards)
  // plus recently answered (resolved filter). Membership is orthogonal to
  // the Active/History partition — a query row keeps its decision tab too.
  const query = (all as any[]).filter((e) => hasOpenQuery(e as any));
  const queryResolved = (all as any[]).filter((e) => hasResolvedQuery(e as any));
  const salesPending = (all as any[]).filter((e) => isSalesPendingEnquiry(e as any));
  const quoteReview = (all as any[]).filter((e) => isQuoteUnderReview(e));
  // "Quotation created" stage: the most recently touched quoted enquiries
  // (older ones are found by search — the list never pages the whole table).
  const salesQuoted = (all as any[])
    .filter((e) => !isSalesPendingEnquiry(e as any) && String((e as any)?.rateStatus ?? '') === 'sent')
    .sort((a, b) => String((b as any)?.updatedAt ?? '').localeCompare(String((a as any)?.updatedAt ?? '')))
    .slice(0, SALES_QUOTED_CAP);
  return {
    byId,
    active: ids(active),
    unprocessed: ids(unprocessed),
    history: ids(history),
    empty: ids(empty),
    procPending: ids(procPending),
    procHistory: ids(procHistory),
    query: ids(query),
    queryResolved: ids(queryResolved),
    salesPending: ids(salesPending),
    salesQuoted: ids(salesQuoted),
    quoteReview: ids(quoteReview),
    historyTotal: history.length,
    computedAt: new Date().toISOString(),
    rev,
  };
}

/** Cached read: at most one full scan per TTL no matter how many viewers.
 *  Expands the store-once KV value back into row arrays (same shapes as
 *  before — consumers are untouched). `defer` (waitUntil) stores the
 *  refreshed copy after the response instead of before it. */
export async function getManagementQueues(store: EnquiryStore, defer?: Defer): Promise<ManagementQueues> {
  const c = await readQueues(store, defer);
  const rows = (keys: string[]) => keys.map((k) => c.byId[k]).filter(Boolean);
  return {
    active: rows(c.active),
    unprocessed: rows(c.unprocessed),
    history: rows(c.history),
    historyTotal: c.historyTotal,
    empty: rows(c.empty),
    procPending: rows(c.procPending),
    procHistory: rows(c.procHistory),
    query: rows(c.query),
    queryResolved: rows(c.queryResolved),
    salesPending: rows(c.salesPending ?? []),
    salesQuoted: rows(c.salesQuoted ?? []),
    quoteReview: rows(c.quoteReview ?? []),
    computedAt: c.computedAt,
  };
}

// Freshness is decided by the DATABASE, not by timers or KV flags (fix
// 2026-12-17: a save was routinely overwritten on screen by a queue copy built
// before it — the old dirty flag only forced a rebuild once the copy was 45s
// old, each isolate kept its own memory copy, and KV propagates late).
// Mig 0251 triggers bump `EnquiryDataRev.rev` on every Enquiry/Estimate write,
// whatever code path made it. Each read costs one 1-row D1 read; a copy built
// from an older revision is rebuilt before it is served. The revision is read
// BEFORE the scan, so a write landing mid-scan leaves the copy marked older
// and the next read rebuilds again — a stale copy can never pass as current.
const rebuilding = new Map<string, Flight>();
type Defer = (work: Promise<unknown>) => void;

async function readQueues(store: EnquiryStore, defer?: Defer): Promise<CachedQueues> {
  const rev = store.dataRevision ? await store.dataRevision() : null;
  const ttl = rev === null ? MGMT_QUEUES_TTL_MS : VERIFIED_TTL_MS;
  const c = await cached<CachedQueues>(MGMT_QUEUES_KEY, ttl, async () => partitionQueues(await scanRows(store), rev));
  // No revision available (non-D1 runtime): plain TTL semantics.
  if (rev === null || (typeof c.rev === 'number' && c.rev >= rev)) return c;
  // Concurrent readers of one revision share one refresh (single-flight.ts).
  return shareFlight(rebuilding, String(rev), async () => {
    const fresh = partitionQueues((await refreshRows(store, c)) ?? (await scanRows(store)), rev);
    const saved = cacheSet(MGMT_QUEUES_KEY, fresh, ttl);
    if (defer) defer(saved);
    else await saved;
    return fresh;
  });
}

/** Kept for existing callers (Worker routes, cron, frozen Express). Queue
 *  freshness no longer depends on it: the database revision above detects
 *  every write, including ones that never call this. */
export async function invalidateManagementQueues(): Promise<void> {
  /* no-op since mig 0251 — see readQueues */
}
