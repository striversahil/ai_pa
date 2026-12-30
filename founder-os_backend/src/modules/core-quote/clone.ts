// core-quote/clone.ts — duplicate an existing quotation as a NEW draft.
//
// Founder rule (2026-12-28): cloning an active/sent quote keeps the original
// sent quote untouched and creates a fresh draft with prefilled client details
// and product requirements (current line prices are editable defaults). It is
// not linked to the original enquiry so one-enquiry-one-live-quote stays safe.
import { allocateQuoteNo, getTemplate } from './admin';
import { buildQuoteEntry } from './audit';
import { commitQuote, insertComment, insertHeader, insertItems, noGuard } from './commit';
import { computeTotals, httpError, normalizeItems } from './pure';
import { getQuote, listItems } from './store';
import { mirrorQuoteToEstimate } from './estimate-mirror';
import type { CoreQuote, CoreQuoteItem, QuoteComment } from './types';

const s = (v: unknown, max = 300) => String(v ?? '').trim().slice(0, max);

export async function cloneQuote(d1: any, sourceId: string, actor: string): Promise<CoreQuote> {
  const src = await getQuote(d1, sourceId);
  if (!src) throw httpError('quotation not found', 404);
  const srcItems = await listItems(sourceId);
  if (!srcItems.some((it) => it.kind !== 'section')) throw httpError('A quotation needs at least one item to clone', 400);
  const tpl = await getTemplate(src.org);
  // Keep current prices/discounts/GST exactly as editable defaults.
  const items: CoreQuoteItem[] = normalizeItems(srcItems, tpl.defaultGstPct, tpl.gstMode);
  const now = new Date().toISOString();
  const charges = {
    txDiscountMode: src.txDiscountMode || 'before_tax',
    txDiscountKind: src.txDiscountKind || 'pct',
    txDiscountValue: Number(src.txDiscountValue) || 0,
    shippingCharge: Number(src.shippingCharge) || 0,
    shippingGstPct: Number(src.shippingGstPct) || 0,
    roundOff: Number(src.roundOff) || 0,
  };
  const totals = computeTotals(items, charges);
  const header = {
    id: crypto.randomUUID(), quoteNo: await allocateQuoteNo(), enquiryId: '', customerId: s(src.customerId, 120),
    customerUnitId: s(src.customerUnitId, 60), customerUnitName: s(src.customerUnitName, 120), org: s(src.org, 40),
    clientName: s(src.clientName), contactName: s(src.contactName), contactEmail: s(src.contactEmail), contactPhone: s(src.contactPhone),
    shipAddress: s(src.shipAddress, 600), billingAddress: s(src.billingAddress, 600),
    notes: s(src.notes, 3000), terms: s(src.terms, 3000),
    currency: src.currency || 'INR', status: 'draft' as const, source: 'app' as const,
    gstPctDefault: tpl.defaultGstPct, itemsJson: JSON.stringify(items),
    subTotal: totals.subTotal, gstTotal: totals.gstTotal, total: totals.total,
    ...charges,
    issuedAt: '', issuedBy: '', sentAt: '', acceptedAt: '', declinedAt: '',
    soId: '', soNumber: '', region: s(src.region, 10),
    createdBy: actor, createdAt: now, updatedAt: now, zohoEstimateId: '', zohoStatus: '',
  };
  const note: QuoteComment = {
    id: crypto.randomUUID(), quoteId: header.id, author: actor,
    text: `Draft cloned from ${src.quoteNo} — check prices and send to the client`, kind: 'status', at: now,
  };
  const entry = buildQuoteEntry({
    quoteId: header.id, quoteNo: header.quoteNo, eventType: 'quote.created', actorName: actor,
    source: 'UI', note: `Cloned from ${src.quoteNo}`, correlationId: src.id,
  });
  await commitQuote(d1, noGuard(d1), entry, [
    insertHeader(d1, header),
    ...insertItems(d1, header.id, items, now),
    insertComment(d1, note),
  ]);
  const created = (await getQuote(d1, header.id)) ?? (header as CoreQuote);
  await mirrorQuoteToEstimate(created);
  return created;
}
