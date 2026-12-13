// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/service.ts — Sales → Quotation orchestration
// (Quick Capture enquiry → quotation → PDF → notes → Accept/Decline).
// Routes stay thin: parse → scope → one call here → broadcast.
// ─────────────────────────────────────────────────────────────────────────────
import { prisma } from '../../shared/prisma';
import { addFollowUpComment } from '../estimates/follow-up';
import { acceptQuote, type AcceptResult } from './accept';
import { allocateQuoteNo, getTemplate } from './admin';
import { canEditQuote, canTransition, cleanNote, computeTotals, httpError, normalizeItems, type QuoteAction } from './pure';
import { isQuotableItem, isReadyToQuote, prefillItems } from './queues';
import { logQuote } from './audit';
import {
  getQuote, insertComment, insertQuote, listComments, listItems, liveQuoteForEnquiry, quotedEnquiryIds, replaceItems, updateQuote,
} from './store';
import type { CoreQuote, CoreQuoteItem, QuoteComment, QuoteTemplate } from './types';

const s = (v: unknown, max = 300) => String(v ?? '').trim().slice(0, max);

/** Enquiry header + the decided prices, never a vendor/markup (plan §5). */
export function enquirySummary(e: any) {
  const items = Array.isArray(e?.items) ? e.items : [];
  return {
    id: s(e?.id), enquiryNumber: s(e?.enquiryNumber), dailyNo: e?.dailyNo ?? null, clientCompany: s(e?.clientCompany),
    contactName: s(e?.contactName), contactPhone: s(e?.contactPhone), location: s(e?.location), createdAt: s(e?.createdAt),
    items: items.length, quotable: items.filter(isQuotableItem).length,
    priced: items.filter((it: any) => Number(it?.finalRate) > 0 && !it?.notAvailable).length,
  };
}

/** Per-item prefill lines, money derived with the template's GST rule. */
export function prefillLines(e: any, tpl: QuoteTemplate): CoreQuoteItem[] {
  return normalizeItems(prefillItems(e?.items, tpl.defaultGstPct), tpl.defaultGstPct, tpl.gstMode);
}

export async function prefillFor(e: any) {
  const template = await getTemplate();
  const live = await liveQuoteForEnquiry(s(e?.id));
  return { enquiry: enquirySummary(e), ready: isReadyToQuote(e), live: live ? { id: live.id, quoteNo: live.quoteNo, status: live.status } : null, items: prefillLines(e, template), template };
}

/** Quick Capture → "Ready to quote": priced enquiries with no live quotation. */
export async function readyEnquiries(list: any[]) {
  const quoted = await quotedEnquiryIds();
  return list.filter((e) => isReadyToQuote(e) && !quoted.has(s(e?.id))).map(enquirySummary);
}

async function regionOf(agentId: string): Promise<string> {
  if (!agentId) return '';
  const row: any = await (prisma as any).telecaller.findUnique({ where: { id: agentId }, select: { region: true } }).catch(() => null);
  return s(row?.region, 8);
}

const statusNote = (quoteId: string, author: string, text: string, at: string): QuoteComment => ({ id: crypto.randomUUID(), quoteId, author, text, kind: 'status', at });

export async function createFromEnquiry(d1: any, e: any, body: any, actor: string): Promise<CoreQuote> {
  if (!e) throw httpError('enquiry not found', 404);
  const live = await liveQuoteForEnquiry(s(e.id));
  if (live) throw Object.assign(httpError(`Quotation ${live.quoteNo} already exists for this enquiry`, 409), { quoteId: live.id });
  if (!isReadyToQuote(e)) throw httpError('Every item needs a management price (or rate available / not available) before quoting', 409);
  const tpl = await getTemplate();
  const items = Array.isArray(body?.items) ? normalizeItems(body.items, tpl.defaultGstPct, tpl.gstMode) : prefillLines(e, tpl);
  if (!items.length) throw httpError('No quotable item on this enquiry', 400);
  const now = new Date().toISOString();
  const header = {
    id: crypto.randomUUID(), quoteNo: await allocateQuoteNo(), enquiryId: s(e.id), org: s(e.organizationId, 40),
    clientName: s(body?.clientName) || s(e.clientCompany) || s(e.contactName), contactName: s(body?.contactName) || s(e.contactName),
    contactEmail: s(body?.contactEmail) || s(e.contactEmail), contactPhone: s(body?.contactPhone) || s(e.contactPhone),
    shipAddress: s(body?.shipAddress, 600) || s(e.location, 600), currency: 'INR', status: 'draft' as const, source: 'app' as const,
    itemsJson: '[]', gstPctDefault: tpl.defaultGstPct, ...computeTotals(items), issuedAt: '', issuedBy: '', sentAt: '',
    acceptedAt: '', declinedAt: '', soId: '', soNumber: '', zohoEstimateId: '', region: await regionOf(s(e.assignedAgentId)),
    createdBy: actor, createdAt: now, updatedAt: now,
  };
  await insertQuote(header, items);
  await insertComment(statusNote(header.id, actor, `Quotation ${header.quoteNo} created from enquiry ${s(e.enquiryNumber) || s(e.id)}`, now));
  await logQuote({ quoteId: header.id, quoteNo: header.quoteNo, eventType: 'quote.created', actorName: actor, source: 'UI', correlationId: s(e.id) }).catch(() => {});
  return (await getQuote(d1, header.id)) ?? ({ ...header, zohoStatus: '' } as CoreQuote);
}

async function mustQuote(d1: any, id: string): Promise<CoreQuote> {
  const q = await getQuote(d1, id);
  if (!q) throw httpError('quotation not found', 404);
  if (q.source === 'zoho') throw httpError('Zoho quotations are read-only here', 409);
  return q;
}

export async function quoteDetail(d1: any, id: string) {
  const quote = await getQuote(d1, id);
  if (!quote) throw httpError('quotation not found', 404);
  const [items, comments, template] = await Promise.all([listItems(id), listComments(id), getTemplate()]);
  return { quote, items, comments, template };
}

const HEADER_KEYS = ['clientName', 'contactName', 'contactEmail', 'contactPhone', 'shipAddress'] as const;

/** Header + individual item edits — only while draft/issued (plan §5). */
export async function patchQuote(d1: any, id: string, body: any, actor: string) {
  const q = await mustQuote(d1, id);
  if (!canEditQuote(q.status)) throw httpError(`A ${q.status} quotation can no longer be edited`, 409);
  const now = new Date().toISOString();
  const data: Record<string, unknown> = { updatedAt: now };
  for (const k of HEADER_KEYS) if (body?.[k] !== undefined) data[k] = s(body[k], k === 'shipAddress' ? 600 : 300);
  if (Array.isArray(body?.items)) {
    const tpl = await getTemplate();
    const items = normalizeItems(body.items, tpl.defaultGstPct, tpl.gstMode);
    if (!items.length) throw httpError('A quotation needs at least one item', 400);
    await replaceItems(id, items, now);
    Object.assign(data, computeTotals(items));
    if (q.status === 'issued') data.itemsJson = JSON.stringify(items);
  }
  await updateQuote(id, data);
  await logQuote({ quoteId: id, quoteNo: q.quoteNo, eventType: 'quote.updated', actorName: actor, source: 'UI' }).catch(() => {});
  return quoteDetail(d1, id);
}

const STAMP: Record<Exclude<QuoteAction, 'accept'>, { status: string; at: string; label: string }> = {
  issue: { status: 'issued', at: 'issuedAt', label: 'Issued' },
  send: { status: 'sent', at: 'sentAt', label: 'Marked sent to the client' },
  decline: { status: 'declined', at: 'declinedAt', label: 'Declined' },
};

export async function transitionQuote(d1: any, id: string, action: QuoteAction, actor: string, reason = ''): Promise<{ quote: CoreQuote; so?: AcceptResult }> {
  const q = await mustQuote(d1, id);
  if (action === 'accept') {
    const so = await acceptQuote(d1, q, actor);
    return { quote: (await getQuote(d1, id))!, so };
  }
  if (!canTransition(q.status, action)) throw httpError(`A ${q.status} quotation cannot be ${STAMP[action].label.toLowerCase()}`, 409);
  const now = new Date().toISOString();
  const data: Record<string, unknown> = { status: STAMP[action].status, [STAMP[action].at]: now, updatedAt: now };
  if (action === 'issue') {
    const items = await listItems(id);
    if (!items.length) throw httpError('Add at least one item before issuing', 400);
    Object.assign(data, { issuedBy: actor, itemsJson: JSON.stringify(items) });
  }
  await updateQuote(id, data);
  const why = s(reason, 500);
  await insertComment(statusNote(id, actor, why ? `${STAMP[action].label} — ${why}` : STAMP[action].label, now));
  await logQuote({
    quoteId: id, quoteNo: q.quoteNo,
    eventType: action === 'issue' ? 'quote.issued' : action === 'send' ? 'quote.sent' : 'quote.declined',
    actorName: actor, source: 'UI', from: q.status, to: STAMP[action].status, note: why || undefined,
  }).catch(() => {});
  return { quote: (await getQuote(d1, id))! };
}

/** Daily follow-up note. A Zoho-linked quotation also writes the note into
 *  the estimate's `Comment` thread, so the sent-estimate Analyzer reads it. */
export async function addNote(d1: any, id: string, text: unknown, actor: string): Promise<{ comment: QuoteComment; mirrored: boolean }> {
  const q = await getQuote(d1, id);
  if (!q) throw httpError('quotation not found', 404);
  const comment: QuoteComment = { id: crypto.randomUUID(), quoteId: id, author: actor, text: cleanNote(text), kind: 'note', at: new Date().toISOString() };
  await insertComment(comment);
  await logQuote({ quoteId: id, quoteNo: q.quoteNo, eventType: 'quote.comment_added', actorName: actor, source: 'UI', note: comment.text }).catch(() => {});
  let mirrored = false;
  if (q.zohoEstimateId) {
    try { await addFollowUpComment({ estimateId: q.zohoEstimateId, text: comment.text, author: actor }); mirrored = true; } catch { /* note kept locally */ }
  }
  return { comment, mirrored };
}
