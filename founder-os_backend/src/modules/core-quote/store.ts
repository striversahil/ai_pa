// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/store.ts — persistence only for Sales → Quotation.
//
// Writes go through the d1-prisma models (prisma.coreQuote*), never raw SQL
// (core-guard: no `core_*` writes outside modules/core). Reads that need a
// join/page use raw SELECTs through shared/paging.
// ─────────────────────────────────────────────────────────────────────────────
import { prisma } from '../../shared/prisma';
import { pagedQuery, searchClause, type PageRequest, type Paged } from '../../shared/paging';
import type { CoreQuote, CoreQuoteItem, QuoteComment, QuoteRow, QuoteStatus } from './types';

const db = () => prisma as any;
const s = (v: unknown) => String(v ?? '');
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export function toQuote(r: any): QuoteRow {
  return {
    id: s(r.id), quoteNo: s(r.quoteNo), enquiryId: s(r.enquiryId), customerId: s(r.customerId), org: s(r.org),
    clientName: s(r.clientName), contactName: s(r.contactName), contactEmail: s(r.contactEmail),
    contactPhone: s(r.contactPhone), shipAddress: s(r.shipAddress), currency: s(r.currency) || 'INR',
    status: (s(r.status) || 'draft') as QuoteStatus, source: 'app',
    gstPctDefault: n(r.gstPctDefault), subTotal: n(r.subTotal), gstTotal: n(r.gstTotal), total: n(r.total),
    issuedAt: s(r.issuedAt), issuedBy: s(r.issuedBy), sentAt: s(r.sentAt), acceptedAt: s(r.acceptedAt),
    declinedAt: s(r.declinedAt), soId: s(r.soId), soNumber: s(r.soNumber),
    region: s(r.region), createdBy: s(r.createdBy), createdAt: s(r.createdAt), updatedAt: s(r.updatedAt),
    zohoEstimateId: s(r.zohoEstimateId), zohoStatus: s(r.zohoStatus),
    soLifecycle: s(r.soLifecycle), soValue: n(r.soValue),
  };
}

const toItem = (r: any): CoreQuoteItem => ({
  no: n(r.no), itemIndex: n(r.itemIndex), name: s(r.name), description: s(r.description), qty: n(r.qty),
  unit: s(r.unit), rate: n(r.rate), discountPct: n(r.discountPct), gstPct: n(r.gstPct),
  gstAmount: n(r.gstAmount), amount: n(r.amount),
  rateSource: (s(r.rateSource) || 'manual') as CoreQuoteItem['rateSource'],
});

const toComment = (r: any): QuoteComment => ({
  id: s(r.id), quoteId: s(r.quoteId), author: s(r.author), text: s(r.text),
  kind: s(r.kind) === 'status' ? 'status' : 'note', at: s(r.at),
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
  /** Inclusive IST day window on the quote's created day ('' = open ended). */
  from?: string;
  to?: string;
}

export async function listQuotes(d1: any, req: PageRequest, f: ListFilters): Promise<Paged<QuoteRow & { lastNoteAt: string }>> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (f.status.length) { where.push(`cq.status IN (${f.status.map(() => '?').join(',')})`); binds.push(...f.status); }
  if (f.region) { where.push(`cq.region = ?`); binds.push(f.region === 'unmapped' ? '' : f.region); }
  // Mirror of the FE's istDayOf: the stored instant's IST calendar day.
  if (f.from) { where.push(`date(cq.createdAt, '+330 minutes') >= ?`); binds.push(f.from); }
  if (f.to) { where.push(`date(cq.createdAt, '+330 minutes') <= ?`); binds.push(f.to); }
  const search = searchClause(['cq.quoteNo', 'cq.clientName', 'cq.contactName', 'cq.contactPhone', 'cq.createdBy', 'cq.soNumber'], req.q);
  if (search.sql) { where.push(search.sql); binds.push(...search.binds); }
  const page = await pagedQuery<any>(d1, {
    select: `cq.*, ${SO_SQL}, ${LISTED_SQL}`, from: SO_FROM, where, binds, orderBy: 'cq.createdAt DESC, cq.id DESC',
  }, req);
  return { ...page, rows: page.rows.map((r) => ({ ...toQuote(r), lastNoteAt: s(r.lastNoteAt) })) };
}

export async function getQuote(d1: any, id: string): Promise<QuoteRow | null> {
  const r = await d1.prepare(`SELECT cq.*, ${SO_SQL}, ${LISTED_SQL} FROM ${SO_FROM} WHERE cq.id = ?`).bind(id).first();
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

export interface EnquiryQuoteState { status: QuoteStatus; quoteNo: string }

/** Local quotation state per enquiry, for the enquiry STATUS chip (2026-12-16).
 *  Unlike `liveQuoteForEnquiry`, this INCLUDES backfilled history — the whole
 *  point is to read the platform's own quote, not the retired Zoho status.
 *  Prefers a live (app-created) quote, then the furthest-along status; ties go
 *  to the most recently touched row. Batched (D1 binds ≤100 vars → 80 ids/query). */
export async function quoteStateByEnquiry(ids: string[]): Promise<Map<string, EnquiryQuoteState>> {
  const uniq = [...new Set((ids ?? []).map((v) => s(v)).filter(Boolean))];
  const out = new Map<string, EnquiryQuoteState>();
  if (!uniq.length) return out;
  const rows: any[] = [];
  for (let i = 0; i < uniq.length; i += 80) {
    const part = await db().coreQuote.findMany({ where: { enquiryId: { in: uniq.slice(i, i + 80) } } }).catch(() => []);
    for (const r of ((part as any[]) ?? [])) rows.push(r);
  }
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
    out.set(id, { status: (s(best.status) || 'draft') as QuoteStatus, quoteNo: s(best.quoteNo) });
  }
  return out;
}

const itemRow = (quoteId: string, it: CoreQuoteItem, now: string) => ({
  id: crypto.randomUUID(), quoteId, no: it.no, itemIndex: it.itemIndex, name: it.name, description: it.description,
  qty: it.qty, unit: it.unit, rate: it.rate, discountPct: it.discountPct, gstPct: it.gstPct,
  gstAmount: it.gstAmount, amount: it.amount,
  rateSource: it.rateSource, createdAt: now, updatedAt: now,
});

/** D1 binds ≤100 params per statement: 15 columns → 6 rows per INSERT. */
const ITEM_ROWS_PER_INSERT = 6;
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

/** This month's quotations (numbering control), oldest first. */
export async function seriesQuotes(prefix: string): Promise<Array<{ id: string; quoteNo: string }>> {
  const rows = await db().coreQuote.findMany({ where: { quoteNo: { startsWith: prefix } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, quoteNo: true } });
  return (rows as any[]).map((r) => ({ id: s(r.id), quoteNo: s(r.quoteNo) }));
}

export async function setQuoteNo(id: string, quoteNo: string): Promise<void> {
  await db().coreQuote.update({ where: { id }, data: { quoteNo } });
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
