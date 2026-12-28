// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/store.ts — persistence only for Sales → Quotation.
//
// Writes go through the d1-prisma models (prisma.coreQuote*), never raw SQL
// (core-guard: no `core_*` writes outside modules/core). Reads that need a
// join/page use raw SELECTs through shared/paging.
// ─────────────────────────────────────────────────────────────────────────────
import { prisma } from '../../shared/prisma';
import { pageResult, type PageRequest, type Paged } from '../../shared/paging';
import { safeJsonParse } from '../../shared/json';
import { parseItemMedia } from '../../shared/item-media';
import { resolveQuoteSegments } from './segments';
import {
  orgFilterValues, QUOTE_FROM, quoteWhere, regionFilterValues, segmentFilterValues,
  type ListFilters, type QuoteFacets,
} from './query';
import type { CoreQuote, CoreQuoteItem, QuoteAttachment, QuoteComment, QuoteRow, QuoteSegment, QuoteStatus } from './types';

export type { ListFilters, QuoteFacets } from './query';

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

const OPEN_STATUSES = new Set(['draft', 'issued', 'sent']);

type MetaRow = {
  id: string; clientName: string; status: string; region: string; org: string;
  total: number; createdAt: string; updatedAt: string; zohoEstimateId: string;
  activityAt: string; segment: QuoteSegment;
};

/**
 * The Quotes board list: server paging + exact whole-table facets including
 * the customer-type segment (Consumer / Reseller / Unclassified). Segments
 * come from the SAME leaderboard classifier, so chips/filters match the board.
 */
export async function listQuotes(
  d1: any, req: PageRequest, f: ListFilters,
): Promise<Paged<QuoteRow & { lastNoteAt: string; sourceEstimateNumber: string; sourceEnquiryNumber: string }> & { facets: QuoteFacets }> {
  // Meta pass over every row matching search + date window; status/region/org/
  // segment are applied in JS so all facets can omit their own dimension.
  const base = quoteWhere({ ...f, status: [], region: '', org: '' }, req.q);
  const baseWhere = base.where.length ? ` WHERE ${base.where.join(' AND ')}` : '';
  const metaRes = await d1.prepare(
    `SELECT cq.id, cq.clientName, cq.status, cq.region, COALESCE(cq.org, '') AS org, cq.total,
            cq.createdAt, cq.updatedAt, COALESCE(cq.zohoEstimateId, '') AS zohoEstimateId,
            COALESCE((SELECT MAX(c2.at) FROM core_quote_comment c2 WHERE c2.quoteId = cq.id AND c2.kind = 'note'), cq.updatedAt, cq.createdAt) AS activityAt
       FROM core_quote cq LEFT JOIN Enquiry en ON en.id = cq.enquiryId${baseWhere}
      ORDER BY cq.createdAt DESC, cq.id DESC`,
  ).bind(...base.binds).all().catch(() => ({ results: [] }));
  const rawMeta = ((metaRes as any)?.results ?? []) as any[];
  const segMap = await resolveQuoteSegments(rawMeta.map((r) => ({
    id: s(r.id), clientName: s(r.clientName), zohoEstimateId: s(r.zohoEstimateId),
  })));
  const meta: MetaRow[] = rawMeta.map((r) => ({
    id: s(r.id), clientName: s(r.clientName), status: s(r.status), region: s(r.region), org: s(r.org),
    total: n(r.total), createdAt: s(r.createdAt), updatedAt: s(r.updatedAt), zohoEstimateId: s(r.zohoEstimateId),
    activityAt: s(r.activityAt), segment: segMap.get(s(r.id)) ?? '',
  }));

  const segFilter = segmentFilterValues(f.segment ?? '');
  const regionVals = regionFilterValues(f.region);
  const orgVals = orgFilterValues(f.org ?? '');
  const cutoff = new Date(Date.now() - 3 * 86400000).toISOString();
  const statusOk = (r: MetaRow) => !f.status.length || f.status.includes(r.status);
  const regionOk = (r: MetaRow) => !regionVals || regionVals.includes(r.region);
  const orgOk = (r: MetaRow) => !orgVals || orgVals.includes(r.org);
  const segKey = (r: MetaRow) => r.segment || 'unclassified';
  const segOk = (r: MetaRow) => !segFilter.length || segFilter.includes(segKey(r));
  const isStale = (r: MetaRow) => OPEN_STATUSES.has(r.status) && r.activityAt <= cutoff;

  const statusCounts: Record<string, number> = {};
  const regionCounts: Record<string, number> = { '': 0 };
  const orgCounts: Record<string, number> = { '': 0 };
  const segmentCounts: Record<string, number> = { '': 0, consumer: 0, reseller: 0, unclassified: 0 };
  let openCount = 0;
  let openValue = 0;
  let stale = 0;
  for (const r of meta) {
    if (regionOk(r) && orgOk(r) && segOk(r)) {
      statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;
      if (OPEN_STATUSES.has(r.status)) { openCount += 1; openValue += r.total; }
      if (isStale(r)) stale += 1;
    }
    if (statusOk(r) && orgOk(r) && segOk(r)) {
      const k = r.region || 'unmapped';
      regionCounts[k] = (regionCounts[k] ?? 0) + 1;
      regionCounts[''] += 1;
    }
    if (statusOk(r) && regionOk(r) && segOk(r)) {
      const k = r.org || 'unmapped';
      orgCounts[k] = (orgCounts[k] ?? 0) + 1;
      orgCounts[''] += 1;
    }
    if (statusOk(r) && regionOk(r) && orgOk(r)) {
      const k = segKey(r);
      segmentCounts[k] = (segmentCounts[k] ?? 0) + 1;
      segmentCounts[''] += 1;
    }
  }

  const filtered = meta.filter((r) => statusOk(r) && regionOk(r) && orgOk(r) && segOk(r));
  const total = filtered.length;
  const pageSlice = filtered.slice(req.offset, req.offset + req.limit);
  const ids = pageSlice.map((r) => r.id);
  let fullRows: any[] = [];
  if (ids.length) {
    const fullRes = await d1.prepare(
      `SELECT cq.*, ${SO_SQL}, ${LISTED_SQL}, en.estNumber AS sourceEstimateNumber, en.enquiryNumber AS sourceEnquiryNumber
         FROM ${QUOTE_FROM} WHERE cq.id IN (${ids.map(() => '?').join(',')})`,
    ).bind(...ids).all().catch(() => ({ results: [] }));
    fullRows = ((fullRes as any)?.results ?? []) as any[];
  }
  const byId = new Map(fullRows.map((r) => [s(r.id), r]));
  const rows = pageSlice.map((metaRow) => {
    const r = byId.get(metaRow.id);
    if (!r) return null;
    return {
      ...toQuote(r),
      segment: metaRow.segment,
      lastNoteAt: s(r.lastNoteAt),
      sourceEstimateNumber: s(r.sourceEstimateNumber),
      sourceEnquiryNumber: s(r.sourceEnquiryNumber),
    };
  }).filter(Boolean) as Array<QuoteRow & { lastNoteAt: string; sourceEstimateNumber: string; sourceEnquiryNumber: string }>;
  return {
    ...pageResult(rows, total, req),
    facets: { statusCounts, regionCounts, orgCounts, segmentCounts, openCount, openValue, stale },
  };
}

export async function getQuote(d1: any, id: string): Promise<QuoteRow | null> {
  const r = await d1.prepare(
    `SELECT cq.*, ${SO_SQL}, ${LISTED_SQL}, en.estNumber AS sourceEstimateNumber, en.enquiryNumber AS sourceEnquiryNumber FROM ${QUOTE_FROM} WHERE cq.id = ?`,
  ).bind(id).first();
  if (!r) return null;
  const seg = await resolveQuoteSegments([{ id: s(r.id), clientName: s(r.clientName), zohoEstimateId: s(r.zohoEstimateId) }]).catch(() => new Map());
  return { ...toQuote(r), segment: seg.get(s(r.id)) ?? '' };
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
/** Above this many enquiries one read of the (narrow) quotation columns beats
 *  one query per 80 ids. */
const QUOTE_STATE_SCAN_FROM = 400;
export async function quoteStateByEnquiry(ids: string[], opts: { strict?: boolean } = {}): Promise<Map<string, EnquiryQuoteState>> {
  const uniq = [...new Set((ids ?? []).map((v) => s(v)).filter(Boolean))];
  const out = new Map<string, EnquiryQuoteState>();
  if (!uniq.length) return out;
  const wanted = new Set(uniq);
  const chunks: Array<string[] | null> = [];
  if (uniq.length > QUOTE_STATE_SCAN_FROM) chunks.push(null);
  else for (let i = 0; i < uniq.length; i += 80) chunks.push(uniq.slice(i, i + 80));
  // D1 binds cap at 100 params/statement: one query per 80 ids, all in
  // parallel (a 100-row enquiry page used to await its chunks one by one).
  const parts = await Promise.all(chunks.map((chunk) =>
    db().coreQuote.findMany({
      ...(chunk ? { where: { enquiryId: { in: chunk } } } : {}),
      select: { id: true, enquiryId: true, status: true, quoteNo: true, zohoEstimateId: true, updatedAt: true },
    }).catch((e: unknown) => { if (opts.strict) throw e; return []; }),
  ));
  const rows: any[] = [];
  for (const part of parts as any[]) for (const r of (part ?? [])) rows.push(r);
  const rank: Record<string, number> = { accepted: 5, declined: 4, sent: 3, issued: 2, draft: 1 };
  const byId = new Map<string, any[]>();
  for (const r of rows) {
    const id = s(r.enquiryId);
    if (!wanted.has(id)) continue;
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

export const itemRow = (quoteId: string, it: CoreQuoteItem, now: string) => ({
  id: crypto.randomUUID(), quoteId, no: it.no, itemIndex: it.itemIndex, kind: it.kind === 'section' ? 'section' : 'item',
  name: it.name, description: it.description,
  mediaJson: JSON.stringify(it.media ?? []),
  qty: it.qty, unit: it.unit, rate: it.rate, discountPct: it.discountPct, gstPct: it.gstPct,
  gstAmount: it.gstAmount, amount: it.amount,
  rateSource: it.rateSource, createdAt: now, updatedAt: now,
});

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

// ── Quotation → Sales Order link (one per quotation, PK = quoteId) ─────────
export async function getSoLink(quoteId: string): Promise<{ soId: string; soNumber: string; createdAt: string } | null> {
  const r: any = await db().coreQuoteSoLink.findUnique({ where: { quoteId } });
  return r ? { soId: s(r.soId), soNumber: s(r.soNumber), createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : s(r.createdAt) } : null;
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
