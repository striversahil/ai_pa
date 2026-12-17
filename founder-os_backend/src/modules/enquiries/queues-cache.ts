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
//   - Per TTL window (60s): at most ONE full scan per isolate when idle.
//   - After any Enquiry/Estimate write: the next read rebuilds (never serves
//     a copy older than the database). See readQueues.
//
// Frontend mirror: `ManagementReview.tsx` reads Active/Unprocessed whole and
// History whole (`GET /api/enquiries/queues?queue=history&all=1`).
// Queue semantics live in `queues.ts` — this file only caches + partitions.
import { cached, cacheSet } from '../../shared/cache';
import { estimateStatusByNumbers } from './estimate-link';
import {
  isManagementPendingEnquiry,
  isManagementHistoryEnquiry,
  isProcurementPendingEnquiry,
  isProcurementHistoryEnquiry,
  isSentReopened,
  hasOpenQuery,
  hasResolvedQuery,
  isSalesPendingEnquiry,
} from './queues';
import type { EnquiryStore } from './types';

export const MGMT_QUEUES_KEY = 'enquiries:queues:v4';
export const MGMT_QUEUES_TTL_MS = 60_000;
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
  /** Sales Lead Engine work queue (no quotation yet / under revision). */
  salesPending: any[];
  /** Newest-touched quoted enquiries ("Quotation created" stage, capped). */
  salesQuoted: any[];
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
  historyTotal: number;
  computedAt: string;
  /** EnquiryDataRev.rev read before the scan (null = unavailable). */
  rev: number | null;
}

/** Attach live Zoho status onto rows (org-preferring rule, same as
 *  `enquiryList`): Estimate.status from the 5-min sync rides each linked row,
 *  and any non-draft status derives `rateStatus: 'sent'` for the response so
 *  terminal rows never sit in an open queue. Skipped while a sent-revision is
 *  open — the row loops again and must NOT read as sent mid-revision. */
async function attachQueueZoho(rows: any[]): Promise<void> {
  const nums = rows.map((e) => String((e as any)?.estNumber ?? '').trim()).filter(Boolean);
  if (!nums.length) {
    for (const e of rows) {
      if ((e as any).zohoStatus === undefined) (e as any).zohoStatus = null;
      if ((e as any).zohoCustomerName === undefined) (e as any).zohoCustomerName = null;
    }
    return;
  }
  const orgByNum = new Map<string, string>();
  for (const e of rows) {
    const n = String((e as any)?.estNumber ?? '').trim();
    const o = String((e as any)?.organizationId ?? '').trim();
    if (n && o && !orgByNum.has(n)) orgByNum.set(n, o);
  }
  let byNum: Map<string, { status: string; customerName: string }>;
  try {
    byNum = await estimateStatusByNumbers(nums, orgByNum);
  } catch {
    for (const e of rows) if ((e as any).zohoStatus === undefined) (e as any).zohoStatus = null;
    return;
  }
  for (const e of rows) {
    const n = String((e as any)?.estNumber ?? '').trim();
    const o = String((e as any)?.organizationId ?? '').trim();
    const hit = (o && byNum.get(`${o}||${n}`)) || byNum.get(n);
    (e as any).zohoStatus = hit ? hit.status : null;
    (e as any).zohoCustomerName = hit ? hit.customerName || null : null;
    const reopened = isSentReopened(e as any);
    const zs = String(hit?.status ?? '').toLowerCase();
    if (!reopened && zs && zs !== 'draft' && String((e as any)?.rateStatus ?? '') !== 'sent') {
      (e as any).rateStatus = 'sent';
    }
  }
}

async function computeManagementQueues(store: EnquiryStore, rev: number | null): Promise<CachedQueues> {
  // Newest-first (store contract) — every queue below inherits the order.
  const all = await store.listEnquiries();
  await attachQueueZoho(all as any[]);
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
    historyTotal: history.length,
    computedAt: new Date().toISOString(),
    rev,
  };
}

/** Cached read: at most one full scan per TTL no matter how many viewers.
 *  Expands the store-once KV value back into row arrays (same shapes as
 *  before — consumers are untouched).
 *  Coalesced busts (see invalidateManagementQueues): a dirty flag only forces
 *  a recompute when the cached compute is older than COALESCE_MS, so a burst
 *  of N saves in one minute costs one rescan, not N. */
export async function getManagementQueues(store: EnquiryStore): Promise<ManagementQueues> {
  const c = await readQueues(store);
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
const rebuilding = new Map<number, Promise<CachedQueues>>();

async function readQueues(store: EnquiryStore): Promise<CachedQueues> {
  const rev = store.dataRevision ? await store.dataRevision() : null;
  const c = await cached<CachedQueues>(MGMT_QUEUES_KEY, MGMT_QUEUES_TTL_MS, () =>
    computeManagementQueues(store, rev),
  );
  // No revision available (non-D1 runtime): plain TTL semantics.
  if (rev === null || (typeof c.rev === 'number' && c.rev >= rev)) return c;
  // Single-flight per isolate and revision: concurrent readers share one scan.
  let p = rebuilding.get(rev);
  if (!p) {
    p = (async () => {
      const fresh = await computeManagementQueues(store, rev);
      await cacheSet(MGMT_QUEUES_KEY, fresh, MGMT_QUEUES_TTL_MS);
      return fresh;
    })().finally(() => rebuilding.delete(rev));
    rebuilding.set(rev, p);
  }
  return p;
}

/** Kept for existing callers (Worker routes, cron, frozen Express). Queue
 *  freshness no longer depends on it: the database revision above detects
 *  every write, including ones that never call this. */
export async function invalidateManagementQueues(): Promise<void> {
  /* no-op since mig 0251 — see readQueues */
}
