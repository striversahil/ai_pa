// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/store.ts — persistence only for Sales → Quotation.
//
// Writes go through the d1-prisma models (prisma.coreQuote*), never raw SQL
// (core-guard: no `core_*` writes outside modules/core). Reads that need a
// join/page use raw SELECTs through shared/paging.
// ─────────────────────────────────────────────────────────────────────────────
import { prisma } from '../../shared/prisma';
import { pagedQuery, searchClause, type PageRequest, type Paged } from '../../shared/paging';
import { safeJsonParse } from '../../shared/json';
import { parseItemMedia } from '../../shared/item-media';
import { normalizeRegionFilter } from '../crm/region-filter';
import { normalizeOrgFilter } from '../sales-organizations/pure';
import type { CoreQuote, CoreQuoteItem, QuoteAttachment, QuoteComment, QuoteRow, QuoteStatus } from './types';

const db = () => prisma as any;
const s = (v: unknown) => String(v ?? '');
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export function toQuote(r: any): QuoteRow {
  return {
    id: s(r.id), quoteNo: s(r.quoteNo), enquiryId: s(r.enquiryId), customerId: s(r.customerId), org: s(r.org),
    clientName: s(r.clientName), contactName: s(r.contactName), contactEmail: s(r.contactEmail),
    contactPhone: s(r.contactPhone), shipAddress: s(r.shipAddress), billingAddress: s(r.billingAddress),
    notes: s(r.notes), terms: s(r.terms), currency: s(r.currency) || 'INR',
    status: (s(r.status) || 'draft') as QuoteStatus, source: 'app',
    gstPctDefault: n(r.gstPctDefault), subTotal: n(r.subTotal), gstTotal: n(r.gstTotal), total: n(r.total),
    txDiscountMode: s(r.txDiscountMode) || 'before_tax', txDiscountKind: s(r.txDiscountKind) || 'pct',
    txDiscountValue: n(r.txDiscountValue), shippingCharge: n(r.shippingCharge),
    shippingGstPct: n(r.shippingGstPct), roundOff: n(r.roundOff),
    issuedAt: s(r.issuedAt), issuedBy: s(r.issuedBy), sentAt: s(r.sentAt), acceptedAt: s(r.acceptedAt),
    declinedAt: s(r.declinedAt), soId: s(r.soId), soNumber: s(r.soNumber),
    region: s(r.region), createdBy: s(r.createdBy), createdAt: s(r.createdAt), updatedAt: s(r.updatedAt),
    zohoEstimateId: s(r.zohoEstimateId), zohoStatus: s(r.zohoStatus),
    soLifecycle: s(r.soLifecycle), soValue: n(r.soValue),
    sourceEstimateNumber: s(r.sourceEstimateNumber), sourceEnquiryNumber: s(r.sourceEnquiryNumber),
  };
}

const toItem = (r: any): CoreQuoteItem => ({
  no: n(r.no), itemIndex: n(r.itemIndex), kind: s(r.kind) === 'section' ? 'section' : 'item',
  name: s(r.name), description: s(r.description),
  media: parseItemMedia(safeJsonParse(r.mediaJson, [])), qty: n(r.qty),
  unit: s(r.unit), rate: n(r.rate), discountPct: n(r.discountPct), gstPct: n(r.gstPct),
  gstAmount: n(r.gstAmount), amount: n(r.amount),
  rateSource: (s(r.rateSource) || 'manual') as CoreQuoteItem['rateSource'],
});

const toComment = (r: any): QuoteComment => ({
  id: s(r.id), quoteId: s(r.quoteId), author: s(r.author), text: s(r.text),
  kind: s(r.kind) === 'status' ? 'status' : 'note', at: s(r.at),
});

const toAttachment = (r: any): QuoteAttachment => ({
  id: s(r.id), quoteId: s(r.quoteId), name: s(r.name), mime: s(r.mime) || 'application/octet-stream',
  size: n(r.size), kvKey: s(r.kvKey), kind: s(r.kind) || 'other',
  createdAt: s(r.createdAt), createdBy: s(r.createdBy), url: `/api/core-quotes/files/${s(r.id)}`,
});

/** The board's "last note" column — one lookup, no cross-domain joins. */
const LISTED_SQL = `(SELECT MAX(c.at) FROM core_quote_comment c WHERE c.quoteId = cq.id AND c.kind = 'note') AS lastNoteAt`;
/** The floor's live stage for a quote that owns a sales order (`soId` is a PK
 *  read, so a linked quote shows Dispatched / Scheduled / Cancelled instead of
 *  a hard-coded "Unscheduled"). */
const SO_SQL = `so.lifecycle AS soLifecycle, so.value AS soValue`;
const SO_FROM = `core_quote cq LEFT JOIN "CrmSalesOrder" so ON so.id = cq.soId`;

export interface ListFilters {
  status: string[];
  region: string;
  /** Business-unit code; 'unmapped' = rows with no unit. */
  org?: string;
  /** Inclusive IST day window on the quote's created day ('' = open ended). */
  from?: string;
  to?: string;
}

export interface QuoteFacets {
  /** Counts per status under the active q/region/org (tab badges). */
  statusCounts: Record<string, number>;
  /** Counts per region under the active q/status/org (region chips). */
  regionCounts: Record<string, number>;
  /** Counts per org under the active q/status/region (business-unit chips). */
  orgCounts: Record<string, number>;
  openCount: number;
  openValue: number;
  stale: number;
}

const QUOTE_FROM = `core_quote cq LEFT JOIN Enquiry en ON en.id = cq.enquiryId LEFT JOIN "CrmSalesOrder" so ON so.id = cq.soId`;
const QUOTE_SEARCH_COLUMNS = [
  'cq.quoteNo', 'cq.clientName', 'cq.contactName', 'cq.contactPhone', 'cq.createdBy', 'cq.soNumber',
  'en.estNumber', 'en.enquiryNumber',
] as const;

function quoteWhere(f: ListFilters, q: string, omit?: 'status' | 'region' | 'org'): { where: string[]; binds: unknown[] } {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (omit !== 'status' && f.status.length) {
    where.push(`cq.status IN (${f.status.map(() => '?').join(',')})`);
    binds.push(...f.status);
  }
  if (omit !== 'region' && f.region) {
    const region = normalizeRegionFilter(f.region);
    if (region !== 'all') {
      const vals = region.split(',').map((t) => (t === 'unmapped' ? '' : t));
      where.push(`cq.region IN (${vals.map(() => '?').join(',')})`);
      binds.push(...vals);
    }
  }
  if (omit !== 'org' && f.org) {
    const org = normalizeOrgFilter(f.org);
    if (org !== 'all') {
      const vals = org.split(',').map((t) => (t === 'unmapped' ? '' : t));
      where.push(`COALESCE(cq.org, '') IN (${vals.map(() => '?').join(',')})`);
      binds.push(...vals);
    }
  }
  // Mirror of the FE's istDayOf: the stored instant's IST calendar day.
  if (f.from) { where.push(`date(cq.createdAt, '+330 minutes') >= ?`); binds.push(f.from); }
  if (f.to) { where.push(`date(cq.createdAt, '+330 minutes') <= ?`); binds.push(f.to); }
  const search = searchClause([...QUOTE_SEARCH_COLUMNS], q);
  if (search.sql) { where.push(search.sql); binds.push(...search.binds); }
  return { where, binds };
}

export async function listQuotes(
  d1: any, req: PageRequest, f: ListFilters,
): Promise<Paged<QuoteRow & { lastNoteAt: string; sourceEstimateNumber: string; sourceEnquiryNumber: string }> & { facets: QuoteFacets }> {
  const { where, binds } = quoteWhere(f, req.q);
  const page = await pagedQuery<any>(d1, {
    select: `cq.*, ${SO_SQL}, ${LISTED_SQL}, en.estNumber AS sourceEstimateNumber, en.enquiryNumber AS sourceEnquiryNumber`,
    from: QUOTE_FROM, where, binds, orderBy: 'cq.createdAt DESC, cq.id DESC',
  }, req);

  // Facets: three tiny grouped reads so tab/region/org counts stay exact over
  // the whole table (never over the loaded page). Same search + filters.
  const cutoff = new Date(Date.now() - 3 * 86400000).toISOString();
  const statusConds = quoteWhere(f, req.q, 'status');
  const statusWhere = statusConds.where.length ? ` WHERE ${statusConds.where.join(' AND ')}` : '';
  const regionConds = quoteWhere(f, req.q, 'region');
  const regionWhere = regionConds.where.length ? ` WHERE ${regionConds.where.join(' AND ')}` : '';
  const orgConds = quoteWhere(f, req.q, 'org');
  const orgWhere = orgConds.where.length ? ` WHERE ${orgConds.where.join(' AND ')}` : '';
  const staleExpr = `COALESCE((SELECT MAX(c2.at) FROM core_quote_comment c2 WHERE c2.quoteId = cq.id AND c2.kind = 'note'), cq.updatedAt, cq.createdAt) <= ?`;
  const [statusRes, regionRes, orgRes] = await d1.batch([
    d1.prepare(
      `SELECT cq.status AS k, COUNT(*) AS n, SUM(cq.total) AS val,
         SUM(CASE WHEN cq.status IN ('draft','issued','sent') AND ${staleExpr} THEN 1 ELSE 0 END) AS stale
       FROM ${QUOTE_FROM}${statusWhere} GROUP BY cq.status`,
    ).bind(cutoff, ...statusConds.binds),
    d1.prepare(`SELECT cq.region AS k, COUNT(*) AS n FROM ${QUOTE_FROM}${regionWhere} GROUP BY cq.region`).bind(...regionConds.binds),
    d1.prepare(`SELECT COALESCE(cq.org, '') AS k, COUNT(*) AS n FROM ${QUOTE_FROM}${orgWhere} GROUP BY COALESCE(cq.org, '')`).bind(...orgConds.binds),
  ]);
  const statusCounts: Record<string, number> = {};
  let openCount = 0;
  let openValue = 0;
  let stale = 0;
  for (const r of ((statusRes as any)?.results ?? []) as any[]) {
    const k = s(r.k);
    const n = Number(r.n) || 0;
    statusCounts[k] = n;
    if (k === 'draft' || k === 'issued' || k === 'sent') {
      openCount += n;
      openValue += Number(r.val) || 0;
    }
    stale += Number(r.stale) || 0;
  }
  const regionCounts: Record<string, number> = { '': 0 };
  for (const r of ((regionRes as any)?.results ?? []) as any[]) {
    const k = s(r.k) || 'unmapped';
    const n = Number(r.n) || 0;
    regionCounts[k] = (regionCounts[k] ?? 0) + n;
    regionCounts[''] += n;
  }
  const orgCounts: Record<string, number> = { '': 0 };
  for (const r of ((orgRes as any)?.results ?? []) as any[]) {
    const k = s(r.k) || 'unmapped';
    const n = Number(r.n) || 0;
    orgCounts[k] = (orgCounts[k] ?? 0) + n;
    orgCounts[''] += n;
  }
  return {
    ...page,
    rows: page.rows.map((r) => ({
      ...toQuote(r), lastNoteAt: s(r.lastNoteAt),
      sourceEstimateNumber: s(r.sourceEstimateNumber), sourceEnquiryNumber: s(r.sourceEnquiryNumber),
    })),
    facets: { statusCounts, regionCounts, orgCounts, openCount, openValue, stale },
  };
}

export async function getQuote(d1: any, id: string): Promise<QuoteRow | null> {
  const r = await d1.prepare(
    `SELECT cq.*, ${SO_SQL}, ${LISTED_SQL}, en.estNumber AS sourceEstimateNumber, en.enquiryNumber AS sourceEnquiryNumber FROM ${QUOTE_FROM} WHERE cq.id = ?`,
  ).bind(id).first();
  return r ? toQuote(r) : null;
}

export async function listItems(quoteId: string): Promise<CoreQuoteItem[]> {
  const rows = await db().coreQuoteItem.findMany({ where: { quoteId }, orderBy: { no: 'asc' } });
  return (rows as any[]).map(toItem);
}

export async function listComments(quoteId: string): Promise<QuoteComment[]> {
  const rows = await db().coreQuoteComment.findMany({ where: { quoteId }, orderBy: { at: 'desc' } });
  return (rows as any[]).map(toComment);
}

export async function listAttachments(quoteId: string): Promise<QuoteAttachment[]> {
  const rows = await db().coreQuoteAttachment.findMany({ where: { quoteId }, orderBy: { createdAt: 'desc' } });
  return (rows as any[]).map(toAttachment);
}

/** A quotation that still owns the enquiry (anything but declined). */
export async function liveQuoteForEnquiry(enquiryId: string): Promise<CoreQuote | null> {
  // Backfilled history (zohoEstimateId <> '') never blocks a new quote: the desk
  // may still raise one for an enquiry whose old estimate is simply history.
  const rows = await db().coreQuote.findMany({
    where: { enquiryId, status: { not: 'declined' }, zohoEstimateId: '' }, take: 1,
  });
  return rows?.[0] ? toQuote(rows[0]) : null;
}

/** Enquiry ids that already have a live quotation (Ready-to-quote exclusion). */
export async function quotedEnquiryIds(): Promise<Set<string>> {
  // Backfilled history is excluded for the same reason: it must never hide an
  // enquiry from "Ready to quote".
  const rows = await db().coreQuote.findMany({
    where: { status: { not: 'declined' }, zohoEstimateId: '' }, select: { enquiryId: true },
  });
  return new Set((rows as any[]).map((r) => s(r.enquiryId)).filter(Boolean));
}

export interface EnquiryQuoteState { id: string; status: QuoteStatus; quoteNo: string }

/** Local quotation state per enquiry, for the enquiry STATUS chip (2026-12-16).
 *  Unlike `liveQuoteForEnquiry`, this INCLUDES backfilled history — the whole
 *  point is to read the platform's own quote, not the retired Zoho status.
 *  Prefers a live (app-created) quote, then the furthest-along status; ties go
 *  to the most recently touched row. Batched (D1 binds ≤100 vars → 80 ids/query). */
export async function quoteStateByEnquiry(ids: string[]): Promise<Map<string, EnquiryQuoteState>> {
  const uniq = [...new Set((ids ?? []).map((v) => s(v)).filter(Boolean))];
  const out = new Map<string, EnquiryQuoteState>();
  if (!uniq.length) return out;
  const chunks: string[][] = [];
  for (let i = 0; i < uniq.length; i += 80) chunks.push(uniq.slice(i, i + 80));
  // D1 binds cap at 100 params/statement: one query per 80 ids, all in
  // parallel (a 100-row enquiry page used to await its chunks one by one).
  const parts = await Promise.all(chunks.map((chunk) =>
    db().coreQuote.findMany({
      where: { enquiryId: { in: chunk } },
      select: { id: true, enquiryId: true, status: true, quoteNo: true, zohoEstimateId: true, updatedAt: true },
    }).catch(() => []),
  ));
  const rows: any[] = [];
  for (const part of parts as any[]) for (const r of (part ?? [])) rows.push(r);
  const rank: Record<string, number> = { accepted: 5, declined: 4, sent: 3, issued: 2, draft: 1 };
  const byId = new Map<string, any[]>();
  for (const r of rows) {
    const id = s(r.enquiryId);
    if (!id) continue;
    const list = byId.get(id) ?? [];
    list.push(r);
    byId.set(id, list);
  }
  for (const [id, list] of byId) {
    const live = list.filter((r) => !s(r.zohoEstimateId));
    const pool = live.length ? live : list;
    pool.sort((a, b) => (rank[s(b.status)] ?? 0) - (rank[s(a.status)] ?? 0)
      || (Date.parse(s(b.updatedAt)) || 0) - (Date.parse(s(a.updatedAt)) || 0));
    const best = pool[0];
    out.set(id, { id: s(best.id), status: (s(best.status) || 'draft') as QuoteStatus, quoteNo: s(best.quoteNo) });
  }
  return out;
}

const itemRow = (quoteId: string, it: CoreQuoteItem, now: string) => ({
  id: crypto.randomUUID(), quoteId, no: it.no, itemIndex: it.itemIndex, kind: it.kind === 'section' ? 'section' : 'item',
  name: it.name, description: it.description,
  mediaJson: JSON.stringify(it.media ?? []),
  qty: it.qty, unit: it.unit, rate: it.rate, discountPct: it.discountPct, gstPct: it.gstPct,
  gstAmount: it.gstAmount, amount: it.amount,
  rateSource: it.rateSource, createdAt: now, updatedAt: now,
});

/** D1 binds ≤100 params per statement: 17 columns → 5 rows per INSERT. */
const ITEM_ROWS_PER_INSERT = 5;
async function insertItems(quoteId: string, items: CoreQuoteItem[], now: string): Promise<void> {
  const rows = items.map((it) => itemRow(quoteId, it, now));
  for (let i = 0; i < rows.length; i += ITEM_ROWS_PER_INSERT) {
    await db().coreQuoteItem.createMany({ data: rows.slice(i, i + ITEM_ROWS_PER_INSERT) });
  }
}

export async function insertQuote(header: CoreQuote & { itemsJson: string }, items: CoreQuoteItem[]): Promise<void> {
  await db().coreQuote.create({ data: header });
  await insertItems(header.id, items, header.createdAt);
}

/** Replace the live line rows (the whole list is the edit unit). */
export async function replaceItems(quoteId: string, items: CoreQuoteItem[], now: string): Promise<void> {
  await db().coreQuoteItem.deleteMany({ where: { quoteId } });
  await insertItems(quoteId, items, now);
}

export async function updateQuote(id: string, data: Record<string, unknown>): Promise<void> {
  await db().coreQuote.update({ where: { id }, data });
}

/** Customer-derived region propagation (core_quote writes stay model calls). */
export async function setQuotesRegion(ids: string[], region: string): Promise<number> {
  const uniq = [...new Set((ids ?? []).filter(Boolean))];
  if (!uniq.length) return 0;
  let changed = 0;
  for (let i = 0; i < uniq.length; i += 50) {
    const res: any = await db().coreQuote.updateMany({
      where: { id: { in: uniq.slice(i, i + 50) }, region: { not: region ?? '' } },
      data: { region: region ?? '' },
    }).catch(() => ({ count: 0 }));
    changed += Number(res?.count ?? 0) || 0;
  }
  return changed;
}

/** Fill a blank quote customerId once the ClientLink resolves it. */
export async function setQuotesCustomer(ids: string[], customerId: string): Promise<number> {
  if (!customerId) return 0;
  const uniq = [...new Set((ids ?? []).filter(Boolean))];
  if (!uniq.length) return 0;
  let changed = 0;
  for (let i = 0; i < uniq.length; i += 50) {
    const res: any = await db().coreQuote.updateMany({
      where: { id: { in: uniq.slice(i, i + 50) }, customerId: '' },
      data: { customerId },
    }).catch(() => ({ count: 0 }));
    changed += Number(res?.count ?? 0) || 0;
  }
  return changed;
}

export async function insertComment(c: QuoteComment): Promise<void> {
  await db().coreQuoteComment.create({ data: c });
}

// ── Quotation → Sales Order link (one per quotation, PK = quoteId) ─────────
export async function getSoLink(quoteId: string): Promise<{ soId: string; soNumber: string } | null> {
  const r: any = await db().coreQuoteSoLink.findUnique({ where: { quoteId } }).catch(() => null);
  return r ? { soId: s(r.soId), soNumber: s(r.soNumber) } : null;
}
/** Claim the link first: the PK makes a concurrent second Accept fail here. */
export async function claimSoLink(quoteId: string, soId: string, soNumber: string, now: string): Promise<boolean> {
  try {
    await db().coreQuoteSoLink.create({ data: { quoteId, soId, soNumber, createdAt: now } });
    return true;
  } catch { return false; }
}
export async function dropSoLink(quoteId: string): Promise<void> {
  await db().coreQuoteSoLink.deleteMany({ where: { quoteId } }).catch(() => null);
}
