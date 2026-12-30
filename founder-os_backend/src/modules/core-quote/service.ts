// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/service.ts — Sales → Quotation orchestration
// (Quick Capture enquiry → quotation → PDF → notes → Accept/Decline).
// Routes stay thin: parse → scope → one call here → broadcast.
// ─────────────────────────────────────────────────────────────────────────────
import { logStatement } from '../../shared/core-log';
import { acceptQuote, type AcceptResult } from './accept';
import { allocateQuoteNo, getTemplate } from './admin';
import { defaultOrgCode } from '../sales-organizations/admin';
import { canEditQuote, canTransition, changedHeaderLabels, cleanNote, computeTotals, describeItemChanges, httpError, normalizeItems, normalizeQuoteCharges, quoteChangeSummary, type QuoteAction } from './pure';
import { isQuotableItem, isReadyToQuote, prefillItems } from './queues';
import { buildQuoteEntry } from './audit';
import { commitQuote, insertComment, insertHeader, insertItems, replaceItems, stillCurrent, stillUnquoted, updateHeader } from './commit';
import { nextStamp, rateStatusStatement } from '../enquiries/fresh-write';
import { mirrorQuoteToEstimate } from './estimate-mirror';
import { closeQuoteDelegation, getQuoteDelegationView } from './delegation';
import { quoteAnalysisViewForDetail } from './analysis-store';
import { cleanNextFollowUpAt } from './followup-pure';
import {
  getQuote, listAttachments, listComments, listItems, liveQuoteForEnquiry, quotedEnquiryIds,
} from './store';
import { customerRegionInfo, resolveRegionForEnquiry } from '../sales-regions/region-sync';
import { quoteClientDefaults, resolveQuoteUnitChoice } from './client-defaults';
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

export async function prefillFor(e: any, db?: any) {
  const template = await getTemplate(s(e?.organizationId, 40));
  const [live, region] = await Promise.all([
    liveQuoteForEnquiry(s(e?.id)),
    resolveRegionForEnquiry(db, s(e?.id)).catch(() => ({ customerId: '', region: '', unitId: '', unitName: '' })),
  ]);
  const defaults = region.customerId ? await quoteClientDefaults(db, region.customerId, region.unitId) : null;
  const unitChosen = !!defaults?.customerUnitId;
  const draft = {
    customerId: region.customerId,
    customerUnitId: defaults?.customerUnitId ?? '',
    customerUnitName: defaults?.customerUnitName ?? '',
    region: region.region || defaults?.region || '',
    clientName: defaults?.clientName || s(e?.clientCompany) || s(e?.contactName) || '',
    contactName: unitChosen
      ? (defaults?.contactName || s(e?.contactName) || '')
      : (s(e?.contactName) || defaults?.contactName || ''),
    contactEmail: unitChosen
      ? (defaults?.contactEmail || s(e?.contactEmail) || '')
      : (s(e?.contactEmail) || defaults?.contactEmail || ''),
    contactPhone: unitChosen
      ? (defaults?.contactPhone || s(e?.contactPhone) || '')
      : (s(e?.contactPhone) || defaults?.contactPhone || ''),
    billingAddress: defaults?.billingAddress || '',
    shipAddress: unitChosen
      ? (defaults?.shippingAddress || s(e?.location, 600) || '')
      : (s(e?.location, 600) || defaults?.shippingAddress || ''),
    notes: '', terms: '',
  };
  return {
    enquiry: enquirySummary(e), ready: isReadyToQuote(e),
    live: live ? { id: live.id, quoteNo: live.quoteNo, status: live.status } : null,
    client: defaults?.client ?? null, draft,
    items: await prefillLines(e, template), template,
  };
}

/** Quick Capture → "Ready to quote": priced enquiries with no live quotation. */
export async function readyEnquiries(list: any[]) {
  const quoted = await quotedEnquiryIds();
  return list.filter((e) => isReadyToQuote(e) && !quoted.has(s(e?.id))).map(enquirySummary);
}

const statusNote = (quoteId: string, author: string, text: string, at: string): QuoteComment => ({ id: crypto.randomUUID(), quoteId, author, text, kind: 'status', at, nextFollowUpAt: '' });

export async function createFromEnquiry(d1: any, e: any, body: any, actor: string, mark?: { rateStatus: string }): Promise<CoreQuote> {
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
  // A quote may override the linked client; region always follows that
  // Customer Master row's saved geography (never the agent).
  const pickedCustomerId = s(body?.customerId, 120);
  const linked = await resolveRegionForEnquiry(d1, s(e.id));
  const customerId = pickedCustomerId || linked.customerId;
  let customerUnitId = '';
  let customerUnitName = '';
  if (customerId) {
    const requestedUnit = pickedCustomerId
      ? s(body?.customerUnitId, 60)
      : (s(body?.customerUnitId, 60) || linked.unitId || '');
    const choice = await resolveQuoteUnitChoice(d1, customerId, requestedUnit);
    if (choice.hasUnits && !choice.unitId) {
      throw httpError('Choose which unit / location this quotation is for', 400);
    }
    customerUnitId = choice.unitId;
    customerUnitName = choice.unitName || (pickedCustomerId ? '' : linked.unitName || '');
  }
  const info = customerId
    ? await customerRegionInfo(d1, customerId, customerUnitId).catch(() => null)
    : null;
  const region = info?.region ?? '';
  const defaults = customerId
    ? await quoteClientDefaults(d1, customerId, customerUnitId).catch(() => null)
    : null;
  const now = new Date().toISOString();
  const charges = normalizeQuoteCharges(body, {
    txDiscountMode: 'before_tax', txDiscountKind: 'pct', txDiscountValue: 0,
    shippingCharge: 0, shippingGstPct: tpl.defaultGstPct, roundOff: 0,
  });
  const totals = computeTotals(items, charges);
  const header = {
    id: crypto.randomUUID(), quoteNo: await allocateQuoteNo(), enquiryId: s(e.id), customerId,
    customerUnitId, customerUnitName, org,
    clientName: s(body?.clientName) || defaults?.clientName || s(e.clientCompany) || s(e.contactName),
    contactName: s(body?.contactName) || defaults?.contactName || s(e.contactName),
    contactEmail: s(body?.contactEmail) || defaults?.contactEmail || s(e.contactEmail),
    contactPhone: s(body?.contactPhone) || defaults?.contactPhone || s(e.contactPhone),
    shipAddress: s(body?.shipAddress, 600) || defaults?.shippingAddress || s(e.location, 600),
    billingAddress: s(body?.billingAddress, 600) || defaults?.billingAddress || '',
    notes: s(body?.notes, 3000), terms: s(body?.terms, 3000),
    currency: 'INR', status: 'sent' as const, source: 'app' as const,
    itemsJson: JSON.stringify(items), gstPctDefault: tpl.defaultGstPct,
    subTotal: totals.subTotal, gstTotal: totals.gstTotal, total: totals.total,
    ...charges,
    issuedAt: now, issuedBy: actor, sentAt: now,
    acceptedAt: '', declinedAt: '', soId: '', soNumber: '', region,
    createdBy: actor, createdAt: now, updatedAt: now, zohoEstimateId: '', zohoStatus: '',
  };
  const entry = buildQuoteEntry({ quoteId: header.id, quoteNo: header.quoteNo, eventType: 'quote.created', actorName: actor, source: 'UI', correlationId: s(e.id) });
  await commitQuote(d1, stillUnquoted(d1, header.enquiryId), entry, [
    insertHeader(d1, header),
    ...insertItems(d1, header.id, items, now),
    insertComment(d1, statusNote(header.id, actor, `Quote ${header.quoteNo} created and sent to the client`, now)),
    // Same transaction: a quoted enquiry never stays behind in the Lead stage.
    ...(mark ? [rateStatusStatement(d1, header.enquiryId, mark.rateStatus, nextStamp(e.updatedAt))] : []),
  ]);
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
  const [items, comments, template, attachments, delegation] = await Promise.all([
    listItems(id), listComments(id), getTemplate(quote.org), listAttachments(id),
    getQuoteDelegationView(d1, id),
  ]);
  const analysis = await quoteAnalysisViewForDetail(d1, quote, comments);
  return {
    quote, items, comments, template, attachments, analysis,
    delegation: delegation.current, delegationHistory: delegation.history,
  };
}

const HEADER_KEYS = [
  'clientName', 'contactName', 'contactEmail', 'contactPhone', 'shipAddress', 'billingAddress',
  'customerId', 'notes', 'terms',
] as const;
const LONG_HEADER_KEYS = new Set(['shipAddress', 'billingAddress', 'notes', 'terms']);

/** Header + individual item edits — only while draft/issued (plan §5). */
export async function patchQuote(d1: any, id: string, body: any, actor: string) {
  const q = await mustQuote(d1, id);
  if (!canEditQuote(q.status)) throw httpError(`A ${q.status} quotation can no longer be edited`, 409);
  const now = nextStamp(q.updatedAt);
  const data: Record<string, unknown> = { updatedAt: now };
  const lineWrites: any[] = [];
  const changedHeader = changedHeaderLabels(q as any, body ?? {});
  for (const k of HEADER_KEYS) {
    if (body?.[k] === undefined) continue;
    data[k] = s(body[k], LONG_HEADER_KEYS.has(k) ? 3000 : 300);
  }
  if (data.billingAddress !== undefined) data.billingAddress = s(data.billingAddress, 600);
  if (data.shipAddress !== undefined) data.shipAddress = s(data.shipAddress, 600);
  if (body?.customerId !== undefined || body?.customerUnitId !== undefined) {
    const cid = body?.customerId !== undefined ? s(body.customerId, 120) : s(q.customerId, 120);
    data.customerId = cid;
    if (cid) {
      const requestedUnit = body?.customerUnitId !== undefined
        ? s(body.customerUnitId, 60)
        : (body?.customerId !== undefined ? '' : s(q.customerUnitId, 60));
      const choice = await resolveQuoteUnitChoice(d1, cid, requestedUnit);
      if (choice.hasUnits && !choice.unitId) {
        throw httpError('Choose which unit / location this quotation is for', 400);
      }
      data.customerUnitId = choice.unitId;
      data.customerUnitName = choice.unitName;
      const info = await customerRegionInfo(d1, cid, choice.unitId).catch(() => null);
      if (info) data.region = info.region || '';
      const defaults = await quoteClientDefaults(d1, cid, choice.unitId).catch(() => null);
      if (defaults) {
        if (body?.clientName === undefined && defaults.clientName) data.clientName = s(defaults.clientName, 300);
        if (body?.contactName === undefined && defaults.contactName) data.contactName = s(defaults.contactName, 300);
        if (body?.contactPhone === undefined && defaults.contactPhone) data.contactPhone = s(defaults.contactPhone, 300);
        if (body?.contactEmail === undefined && defaults.contactEmail) data.contactEmail = s(defaults.contactEmail, 300);
        if (body?.billingAddress === undefined && defaults.billingAddress) data.billingAddress = s(defaults.billingAddress, 600);
        if (body?.shipAddress === undefined && defaults.shippingAddress) data.shipAddress = s(defaults.shippingAddress, 600);
      }
    } else {
      data.customerUnitId = '';
      data.customerUnitName = '';
    }
  }
  Object.assign(data, normalizeQuoteCharges(body ?? {}, {
    txDiscountMode: q.txDiscountMode, txDiscountKind: q.txDiscountKind,
    txDiscountValue: q.txDiscountValue, shippingCharge: q.shippingCharge,
    shippingGstPct: q.shippingGstPct, roundOff: q.roundOff,
  }));
  const beforeItems = await listItems(id);
  let items = beforeItems;
  let itemNote = '';
  if (Array.isArray(body?.items)) {
    const tpl = await getTemplate(q.org);
    items = normalizeItems(body.items, tpl.defaultGstPct, tpl.gstMode);
    if (!items.some((it) => it.kind !== 'section')) throw httpError('A quotation needs at least one item', 400);
    itemNote = describeItemChanges(beforeItems, items);
    lineWrites.push(...replaceItems(d1, id, items, now));
    data.itemsJson = JSON.stringify(items);
  }
  const charges = {
    txDiscountMode: String(data.txDiscountMode ?? q.txDiscountMode ?? 'before_tax'),
    txDiscountKind: String(data.txDiscountKind ?? q.txDiscountKind ?? 'pct'),
    txDiscountValue: Number(data.txDiscountValue ?? q.txDiscountValue ?? 0),
    shippingCharge: Number(data.shippingCharge ?? q.shippingCharge ?? 0),
    shippingGstPct: Number(data.shippingGstPct ?? q.shippingGstPct ?? 0),
    roundOff: Number(data.roundOff ?? q.roundOff ?? 0),
  };
  const totals = computeTotals(items, charges);
  Object.assign(data, { subTotal: totals.subTotal, gstTotal: totals.gstTotal, total: totals.total });
  const { note, changes } = quoteChangeSummary(changedHeader, itemNote);
  await commitQuote(d1, stillCurrent(d1, q), buildQuoteEntry({
    quoteId: id, quoteNo: q.quoteNo, eventType: 'quote.updated', actorName: actor, source: 'UI',
    note: note || undefined, changes,
  }), [...lineWrites, updateHeader(d1, id, data)]);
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
  dispatch?: { note?: unknown; refNo?: unknown; category?: unknown; method?: unknown; remarks?: unknown },
): Promise<{ quote: CoreQuote; so?: AcceptResult }> {
  const q = await mustQuote(d1, id);
  if (action === 'accept') {
    const so = await acceptQuote(d1, q, actor, dispatch);
    const accepted = (await getQuote(d1, id))!;
    await closeQuoteDelegation(d1, id, actor, 'Quotation accepted').catch(() => false);
    await mirrorQuoteToEstimate(accepted); // the win lands on the leaderboard
    return { quote: accepted, so };
  }
  if (!canTransition(q.status, action)) throw httpError(`A ${q.status} quotation cannot be ${STAMP[action].label.toLowerCase()}`, 409);
  const now = nextStamp(q.updatedAt);
  const data: Record<string, unknown> = { status: STAMP[action].status, [STAMP[action].at]: now, updatedAt: now };
  if (action === 'send' && q.status === 'draft') {
    // Draft clone → sent in ONE clear step: every non-section line must carry
    // a positive rate first (the full-price gate the agent saw in Edit Details).
    const items = await listItems(id);
    const unpriced = items.filter((it) => it.kind !== 'section' && !(Number(it.rate) > 0));
    if (unpriced.length > 0) {
      throw httpError(`${unpriced.length} item${unpriced.length === 1 ? '' : 's'} still need a price before sending`, 400);
    }
    if (!q.issuedAt) data.issuedAt = now;
    if (!q.issuedBy) data.issuedBy = actor;
  }
  if (action === 'issue') {
    const items = await listItems(id);
    if (!items.length) throw httpError('Add at least one item before issuing', 400);
    Object.assign(data, { issuedBy: actor, itemsJson: JSON.stringify(items) });
  }
  const why = s(reason, 500);
  const said = statusNote(id, actor, why ? `${STAMP[action].label} — ${why}` : STAMP[action].label, now);
  await commitQuote(d1, stillCurrent(d1, q), buildQuoteEntry({
    quoteId: id, quoteNo: q.quoteNo,
    eventType: action === 'issue' ? 'quote.issued' : action === 'send' ? 'quote.sent' : 'quote.declined',
    actorName: actor, source: 'UI', from: q.status, to: STAMP[action].status, note: why || undefined,
  }), [updateHeader(d1, id, data), insertComment(d1, said)]);
  const moved = (await getQuote(d1, id))!;
  if (action === 'decline') {
    await closeQuoteDelegation(d1, id, actor, 'Quotation declined').catch(() => false);
  }
  await mirrorQuoteToEstimate(moved);
  return { quote: moved };
}

/** Daily follow-up note (local only — the board reads the newest one). A sent
 *  quotation must carry the next follow-up date/time so the row always has a
 *  scheduled callback; other statuses may omit it. */
export async function addNote(
  d1: any, id: string, text: unknown, actor: string, nextFollowUpAt?: unknown,
): Promise<{ comment: QuoteComment }> {
  const q = await getQuote(d1, id);
  if (!q) throw httpError('quotation not found', 404);
  const next = cleanNextFollowUpAt(nextFollowUpAt);
  if (q.status === 'sent') {
    if (!next) throw httpError('Next follow-up date and time is required', 400);
    if (Date.parse(next) <= Date.now()) throw httpError('Next follow-up must be in the future', 400);
  }
  const comment: QuoteComment = {
    id: crypto.randomUUID(), quoteId: id, author: actor, text: cleanNote(text),
    kind: 'note', at: new Date().toISOString(), nextFollowUpAt: next,
  };
  await d1.batch([
    logStatement(d1, buildQuoteEntry({ quoteId: id, quoteNo: q.quoteNo, eventType: 'quote.comment_added', actorName: actor, source: 'UI', note: comment.text })),
    insertComment(d1, comment),
  ]);
  return { comment };
}
