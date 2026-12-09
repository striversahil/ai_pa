// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/store.ts — persistence only for Sales → Quotation.
//
// Writes go through the d1-prisma models (prisma.coreQuote*), never raw SQL
// (core-guard: no `core_*` writes outside modules/core). Reads that need a
// join/page use raw SELECTs through shared/paging.
// ─────────────────────────────────────────────────────────────────────────────
import { prisma } from '../../shared/prisma';
import { pagedQuery, searchClause, type PageRequest, type Paged } from '../../shared/paging';
import type { CoreQuote, CoreQuoteItem, QuoteComment, QuoteStatus } from './types';

const db = () => prisma as any;
const s = (v: unknown) => String(v ?? '');
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export function toQuote(r: any): CoreQuote {
  return {
    id: s(r.id), quoteNo: s(r.quoteNo), enquiryId: s(r.enquiryId), org: s(r.org),
    clientName: s(r.clientName), contactName: s(r.contactName), contactEmail: s(r.contactEmail),
    contactPhone: s(r.contactPhone), shipAddress: s(r.shipAddress), currency: s(r.currency) || 'INR',
    status: (s(r.status) || 'draft') as QuoteStatus, source: s(r.source) === 'zoho' ? 'zoho' : 'app',
    gstPctDefault: n(r.gstPctDefault), subTotal: n(r.subTotal), gstTotal: n(r.gstTotal), total: n(r.total),
    issuedAt: s(r.issuedAt), issuedBy: s(r.issuedBy), sentAt: s(r.sentAt), acceptedAt: s(r.acceptedAt),
    declinedAt: s(r.declinedAt), soId: s(r.soId), soNumber: s(r.soNumber),
    zohoEstimateId: s(r.zohoEstimateId || r.linkedEstimateId), zohoStatus: s(r.zohoStatus || r.linkedZohoStatus),
    region: s(r.region), createdBy: s(r.createdBy), createdAt: s(r.createdAt), updatedAt: s(r.updatedAt),
  };
}

const toItem = (r: any): CoreQuoteItem => ({
  no: n(r.no), itemIndex: n(r.itemIndex), name: s(r.name), description: s(r.description), qty: n(r.qty),
  unit: s(r.unit), rate: n(r.rate), gstPct: n(r.gstPct), gstAmount: n(r.gstAmount), amount: n(r.amount),
  rateSource: (s(r.rateSource) || 'manual') as CoreQuoteItem['rateSource'],
});

const toComment = (r: any): QuoteComment => ({
  id: s(r.id), quoteId: s(r.quoteId), author: s(r.author), text: s(r.text),
  kind: s(r.kind) === 'status' ? 'status' : 'note', at: s(r.at),
});

/** The Zoho estimate a quotation is linked to: its own column, else the
 *  source enquiry's estNumber (ops sending the same quotation from Zoho). */
const LINKED_SQL = `
  (SELECT e.estimateId FROM Estimate e JOIN Enquiry q ON q.estNumber = e.estimateNumber
    WHERE q.id = cq.enquiryId AND q.estNumber <> '' ORDER BY e.date DESC LIMIT 1) AS linkedEstimateId,
  (SELECT e.status FROM Estimate e JOIN Enquiry q ON q.estNumber = e.estimateNumber
    WHERE q.id = cq.enquiryId AND q.estNumber <> '' ORDER BY e.date DESC LIMIT 1) AS linkedZohoStatus,
  (SELECT MAX(c.at) FROM core_quote_comment c WHERE c.quoteId = cq.id AND c.kind = 'note') AS lastNoteAt`;

export interface ListFilters { status: string[]; region: string }

export async function listQuotes(d1: any, req: PageRequest, f: ListFilters): Promise<Paged<CoreQuote & { lastNoteAt: string }>> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (f.status.length) { where.push(`cq.status IN (${f.status.map(() => '?').join(',')})`); binds.push(...f.status); }
  if (f.region) { where.push(`cq.region = ?`); binds.push(f.region === 'unmapped' ? '' : f.region); }
  const search = searchClause(['cq.quoteNo', 'cq.clientName', 'cq.contactName', 'cq.contactPhone', 'cq.createdBy', 'cq.soNumber'], req.q);
  if (search.sql) { where.push(search.sql); binds.push(...search.binds); }
  const page = await pagedQuery<any>(d1, {
    select: `cq.*, ${LINKED_SQL}`, from: 'core_quote cq', where, binds, orderBy: 'cq.createdAt DESC, cq.id DESC',
  }, req);
  return { ...page, rows: page.rows.map((r) => ({ ...toQuote(r), lastNoteAt: s(r.lastNoteAt) })) };
}

export async function getQuote(d1: any, id: string): Promise<CoreQuote | null> {
  const r = await d1.prepare(`SELECT cq.*, ${LINKED_SQL} FROM core_quote cq WHERE cq.id = ?`).bind(id).first();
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
  const rows = await db().coreQuote.findMany({ where: { enquiryId, status: { not: 'declined' } }, take: 1 });
  return rows?.[0] ? toQuote(rows[0]) : null;
}

/** Enquiry ids that already have a live quotation (Ready-to-quote exclusion). */
export async function quotedEnquiryIds(): Promise<Set<string>> {
  const rows = await db().coreQuote.findMany({ where: { status: { not: 'declined' } }, select: { enquiryId: true } });
  return new Set((rows as any[]).map((r) => s(r.enquiryId)).filter(Boolean));
}

const itemRow = (quoteId: string, it: CoreQuoteItem, now: string) => ({
  id: crypto.randomUUID(), quoteId, no: it.no, itemIndex: it.itemIndex, name: it.name, description: it.description,
  qty: it.qty, unit: it.unit, rate: it.rate, gstPct: it.gstPct, gstAmount: it.gstAmount, amount: it.amount,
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

export async function insertQuote(header: Omit<CoreQuote, 'zohoStatus'> & { itemsJson: string; zohoStatus?: string }, items: CoreQuoteItem[]): Promise<void> {
  await db().coreQuote.create({ data: { ...header, zohoStatus: header.zohoStatus ?? '' } });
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

export async function insertComment(c: QuoteComment): Promise<void> {
  await db().coreQuoteComment.create({ data: c });
}

/** Today's quotations (numbering control), oldest first. */
export async function dayQuotes(prefix: string): Promise<Array<{ id: string; quoteNo: string }>> {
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
