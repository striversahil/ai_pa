// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/service.ts — Sales → Quotation orchestration
// (Quick Capture enquiry → quotation → PDF → notes → Accept/Decline).
// Routes stay thin: parse → scope → one call here → broadcast.
// ─────────────────────────────────────────────────────────────────────────────
import { acceptQuote, type AcceptResult } from './accept';
import { allocateQuoteNo, getTemplate } from './admin';
import { defaultOrgCode } from '../sales-organizations/admin';
import { canEditQuote, canTransition, changedHeaderLabels, cleanNote, computeTotals, describeItemChanges, httpError, normalizeItems, quoteChangeSummary, type QuoteAction } from './pure';
import { isQuotableItem, isReadyToQuote, prefillItems } from './queues';
import { logQuote } from './audit';
import { mirrorQuoteToEstimate } from './estimate-mirror';
import {
  getQuote, insertComment, insertQuote, listComments, listItems, liveQuoteForEnquiry, quotedEnquiryIds, replaceItems, updateQuote,
} from './store';
import { resolveRegionForEnquiry } from '../sales-regions/region-sync';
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

/** Per-item prefill lines, money derived with the template's GST rule.
 *  A blank rate-available line is seeded from the management Sales Rate when
 *  the item carries a stored Product Line `productId` or its exact canonical
 *  product name (mig 0245) — never overrides a decided per-enquiry price, no
 *  AI call during prefill, and a no-match leaves it at 0 for the agent. */
export async function prefillLines(e: any, tpl: QuoteTemplate): Promise<CoreQuoteItem[]> {
  const base = await applySellingDefaults(
    prefillItems(e?.items, tpl.defaultGstPct),
    Array.isArray(e?.items) ? e.items : [],
  );
  return normalizeItems(base as any, tpl.defaultGstPct, tpl.gstMode);
}

/** Fill a rate-available line from the catalogue's product-level Sales Rate. */
async function applySellingDefaults(
  items: Array<Omit<CoreQuoteItem, 'gstAmount' | 'amount'>>,
  sourceItems: any[],
): Promise<Array<Omit<CoreQuoteItem, 'gstAmount' | 'amount'>>> {
  if (!items.length) return items;
  let catalog: any = null;
  let priceFor: any = null;
  try {
    ({ getLiveCatalog: catalog } = await import('../../automations/product-line/catalog-live'));
    ({ resolveSellingPrice: priceFor } = await import('../../automations/product-line/selling-rates'));
  } catch {
    return items;
  }
  const live = await catalog().catch(() => null);
  if (!live?.products?.length) return items;
  const findExact = (it: any, source: any) => {
    const pid = String(source?.productId ?? '').trim();
    if (pid) {
      const byId = live.products.find((p: any) => String(p.id) === pid && p.active !== false);
      if (byId) return byId;
    }
    const name = String(source?.kypItem ?? it.name ?? '').trim().toLowerCase();
    if (!name) return null;
    return live.products.find((p: any) => p.active !== false && (
      String(p.label ?? '').trim().toLowerCase() === name
      || String(p.key ?? '').trim().toLowerCase() === name
    )) ?? null;
  };
  const out: typeof items = [];
  for (const it of items) {
    if (it.rateSource === 'rate-available' && !(Number(it.rate) > 0)) {
      const source = sourceItems[Number(it.itemIndex)];
      const hit = findExact(it, source);
      if (hit) {
        const price = await priceFor(hit.id, {}).catch(() => null);
        if (price && price > 0) { out.push({ ...it, rate: price, rateSource: 'management' }); continue; }
      }
    }
    out.push(it);
  }
  return out;
}

export async function prefillFor(e: any) {
  const template = await getTemplate(s(e?.organizationId, 40));
  const live = await liveQuoteForEnquiry(s(e?.id));
  return { enquiry: enquirySummary(e), ready: isReadyToQuote(e), live: live ? { id: live.id, quoteNo: live.quoteNo, status: live.status } : null, items: await prefillLines(e, template), template };
}

/** Quick Capture → "Ready to quote": priced enquiries with no live quotation. */
export async function readyEnquiries(list: any[]) {
  const quoted = await quotedEnquiryIds();
  return list.filter((e) => isReadyToQuote(e) && !quoted.has(s(e?.id))).map(enquirySummary);
}

const statusNote = (quoteId: string, author: string, text: string, at: string): QuoteComment => ({ id: crypto.randomUUID(), quoteId, author, text, kind: 'status', at });

export async function createFromEnquiry(d1: any, e: any, body: any, actor: string): Promise<CoreQuote> {
  if (!e) throw httpError('enquiry not found', 404);
  const live = await liveQuoteForEnquiry(s(e.id));
  if (live) throw Object.assign(httpError(`Quotation ${live.quoteNo} already exists for this enquiry`, 409), { quoteId: live.id });
  if (!isReadyToQuote(e)) throw httpError('Every item needs a management price (or rate available / not available) before quoting', 409);
  // The business unit the quote is filed under: the enquiry's own, else the
  // sales head's default. Its template supplies the letterhead + GST defaults.
  const org = s(e.organizationId, 40) || (await defaultOrgCode());
  const tpl = await getTemplate(org);
  const items = Array.isArray(body?.items) ? normalizeItems(body.items, tpl.defaultGstPct, tpl.gstMode) : await prefillLines(e, tpl);
  if (!items.length) throw httpError('No quotable item on this enquiry', 400);
  // Region comes from the linked Customer Master row's state (never the agent).
  const { customerId, region } = await resolveRegionForEnquiry(d1, s(e.id));
  const now = new Date().toISOString();
  const header = {
    id: crypto.randomUUID(), quoteNo: await allocateQuoteNo(), enquiryId: s(e.id), customerId, org,
    clientName: s(body?.clientName) || s(e.clientCompany) || s(e.contactName), contactName: s(body?.contactName) || s(e.contactName),
    contactEmail: s(body?.contactEmail) || s(e.contactEmail), contactPhone: s(body?.contactPhone) || s(e.contactPhone),
    shipAddress: s(body?.shipAddress, 600) || s(e.location, 600), currency: 'INR', status: 'sent' as const, source: 'app' as const,
    itemsJson: JSON.stringify(items), gstPctDefault: tpl.defaultGstPct, ...computeTotals(items),
    issuedAt: now, issuedBy: actor, sentAt: now,
    acceptedAt: '', declinedAt: '', soId: '', soNumber: '', region,
    createdBy: actor, createdAt: now, updatedAt: now, zohoEstimateId: '', zohoStatus: '',
  };
  await insertQuote(header, items);
  await insertComment(statusNote(header.id, actor, `Quote ${header.quoteNo} created and sent to the client`, now));
  await logQuote({ quoteId: header.id, quoteNo: header.quoteNo, eventType: 'quote.created', actorName: actor, source: 'UI', correlationId: s(e.id) }).catch(() => {});
  const created = (await getQuote(d1, header.id)) ?? (header as CoreQuote);
  await mirrorQuoteToEstimate(created); // leaderboard still reads Estimate (never throws)
  return created;
}

async function mustQuote(d1: any, id: string): Promise<CoreQuote> {
  const q = await getQuote(d1, id);
  if (!q) throw httpError('quote not found', 404);
  return q;
}

export async function quoteDetail(d1: any, id: string) {
  const quote = await getQuote(d1, id);
  if (!quote) throw httpError('quotation not found', 404);
  const [items, comments, template] = await Promise.all([listItems(id), listComments(id), getTemplate(quote.org)]);
  return { quote, items, comments, template };
}

const HEADER_KEYS = ['clientName', 'contactName', 'contactEmail', 'contactPhone', 'shipAddress'] as const;

/** Header + individual item edits — only while draft/issued (plan §5). */
export async function patchQuote(d1: any, id: string, body: any, actor: string) {
  const q = await mustQuote(d1, id);
  if (!canEditQuote(q.status)) throw httpError(`A ${q.status} quotation can no longer be edited`, 409);
  const now = new Date().toISOString();
  const data: Record<string, unknown> = { updatedAt: now };
  const changedHeader = changedHeaderLabels(q as any, body ?? {});
  for (const k of HEADER_KEYS) if (body?.[k] !== undefined) data[k] = s(body[k], k === 'shipAddress' ? 600 : 300);
  let itemNote = '';
  if (Array.isArray(body?.items)) {
    const beforeItems = await listItems(id);
    const tpl = await getTemplate(q.org);
    const items = normalizeItems(body.items, tpl.defaultGstPct, tpl.gstMode);
    if (!items.length) throw httpError('A quotation needs at least one item', 400);
    itemNote = describeItemChanges(beforeItems, items);
    await replaceItems(id, items, now);
    Object.assign(data, computeTotals(items));
    data.itemsJson = JSON.stringify(items);
  }
  await updateQuote(id, data);
  const { note, changes } = quoteChangeSummary(changedHeader, itemNote);
  await logQuote({
    quoteId: id, quoteNo: q.quoteNo, eventType: 'quote.updated', actorName: actor, source: 'UI',
    note: note || undefined, changes,
  }).catch(() => {});
  const detail = await quoteDetail(d1, id);
  await mirrorQuoteToEstimate(detail.quote);
  return detail;
}

const STAMP: Record<Exclude<QuoteAction, 'accept'>, { status: string; at: string; label: string }> = {
  issue: { status: 'issued', at: 'issuedAt', label: 'Issued' },
  send: { status: 'sent', at: 'sentAt', label: 'Marked sent to the client' },
  decline: { status: 'declined', at: 'declinedAt', label: 'Declined' },
};

export async function transitionQuote(
  d1: any, id: string, action: QuoteAction, actor: string, reason = '',
  dispatch?: { note?: unknown; refNo?: unknown },
): Promise<{ quote: CoreQuote; so?: AcceptResult }> {
  const q = await mustQuote(d1, id);
  if (action === 'accept') {
    const so = await acceptQuote(d1, q, actor, dispatch);
    const accepted = (await getQuote(d1, id))!;
    await mirrorQuoteToEstimate(accepted); // the win lands on the leaderboard
    return { quote: accepted, so };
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
  const moved = (await getQuote(d1, id))!;
  await mirrorQuoteToEstimate(moved);
  return { quote: moved };
}

/** Daily follow-up note (local only — the board reads the newest one). */
export async function addNote(d1: any, id: string, text: unknown, actor: string): Promise<{ comment: QuoteComment }> {
  const q = await getQuote(d1, id);
  if (!q) throw httpError('quotation not found', 404);
  const comment: QuoteComment = { id: crypto.randomUUID(), quoteId: id, author: actor, text: cleanNote(text), kind: 'note', at: new Date().toISOString() };
  await insertComment(comment);
  await logQuote({ quoteId: id, quoteNo: q.quoteNo, eventType: 'quote.comment_added', actorName: actor, source: 'UI', note: comment.text }).catch(() => {});
  return { comment };
}
