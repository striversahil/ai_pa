// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/pure.ts — sync-only rules for Sales → Quotation.
// Never imports I/O. Guards bundle this file directly.
//
// MONEY MIRROR: founder-os_frontend/src/core-quote/document.ts#computeLine /
// computeTotals — same names, same rounding (guard core-quote-document-parity).
// ─────────────────────────────────────────────────────────────────────────────
import { parseItemMedia } from '../../shared/item-media';
import type { CoreQuoteItem, GstMode, QuoteCharges, QuoteStatus, QuoteTotals, RateSource } from './types';

export const MAX_ITEMS = 200;
export const MAX_NOTE_CHARS = 2000;

export function httpError(message: string, status: number): Error {
  return Object.assign(new Error(message), { status });
}

export const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
/** 4-decimal rounding — a pre-discount list rate derived from a net final can
 *  land on repeating decimals (₹950 net at 28% off → ₹1319.4444). */
export const round4 = (n: number): number => Math.round((Number(n) || 0) * 10000) / 10000;
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const txt = (v: unknown, max: number): string => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

/** Header-level money inputs shared by Create and Edit Details. Present keys
 *  are validated; absent keys keep the caller's fallback (template defaults on
 *  create, stored values on edit). */
export function normalizeQuoteCharges(input: any, fallback: QuoteCharges = {}): Required<QuoteCharges> {
  const pickNumeric = (key: 'txDiscountValue' | 'shippingCharge' | 'shippingGstPct' | 'roundOff'): number => {
    const raw = input?.[key];
    if (raw === undefined) return round2(num(fallback[key]));
    const value = Number(raw);
    if (!Number.isFinite(value)) throw httpError(`${key} must be a number`, 400);
    if (key === 'shippingGstPct') return clampGst(value, 0);
    if (key === 'roundOff') return round2(value);
    return Math.max(0, round2(value));
  };
  const mode = input?.txDiscountMode !== undefined
    ? (String(input.txDiscountMode) === 'after_tax' ? 'after_tax' : 'before_tax')
    : (String(fallback.txDiscountMode) === 'after_tax' ? 'after_tax' : 'before_tax');
  const kind = input?.txDiscountKind !== undefined
    ? (String(input.txDiscountKind) === 'amount' ? 'amount' : 'pct')
    : (String(fallback.txDiscountKind) === 'amount' ? 'amount' : 'pct');
  return {
    txDiscountMode: mode,
    txDiscountKind: kind,
    txDiscountValue: pickNumeric('txDiscountValue'),
    shippingCharge: pickNumeric('shippingCharge'),
    shippingGstPct: pickNumeric('shippingGstPct'),
    roundOff: pickNumeric('roundOff'),
  };
}

/** GST % is clamped to 0–100 (a typo can never print a negative tax). */
export function clampGst(v: unknown, fallback = 18): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, round2(n)));
}

/** Customer discount % clamped to 0–100 (a typo can never give away more than
 *  the whole line). */
export function clampDiscount(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, round2(n)));
}

/** The list/gross unit rate that prints BEFORE a customer discount, from the
 *  net rate Management committed. Mirrors the enquiry-side discount semantics
 *  (discount-first-then-margin = margin-first-then-discount): a line
 *  rate 2100 · 20% off and a net 1680 describe the same money. A fully
 *  discounted (100%) or free line has no recoverable list rate — the caller
 *  keeps it net with no discount instead. */
export function listRateFromNet(net: number, discountPct: unknown): number {
  const d = clampDiscount(discountPct);
  const n = num(net);
  if (d <= 0 || d >= 100) return round4(n);
  return round4(n / (1 - d / 100));
}

/** One line's stored money: gross = rate × qty, taxable base = gross ×
 *  (1 − discountPct/100). exclusive: gst = base×pct/100, amount = base + gst.
 *  inclusive: amount = base, gst = amount − amount/(1+pct/100). */
export function computeLine(input: { qty: number; rate: number; gstPct: number; discountPct?: number }, mode: GstMode = 'exclusive'): { gstAmount: number; amount: number } {
  const gross = num(input.rate) * num(input.qty);
  const base = gross * (1 - clampDiscount(input.discountPct) / 100);
  const pct = clampGst(input.gstPct);
  if (mode === 'inclusive') {
    const amount = round2(base);
    return { gstAmount: round2(amount - amount / (1 + pct / 100)), amount };
  }
  const gstAmount = round2((base * pct) / 100);
  return { gstAmount, amount: round2(base + gstAmount) };
}

/** Header totals from the stored lines plus header-level charges (mig 0269).
 *  MIRROR: founder-os_frontend/src/core-quote/document.ts#computeTotals.
 *  - before_tax discount reduces the taxable base and GST proportionally;
 *  - after_tax discount reduces the payable total only;
 *  - shipping charge is a base amount taxed at shippingGstPct;
 *  - roundOff is a signed adjustment added to the total. */
export function computeTotals(items: Array<Pick<CoreQuoteItem, 'gstAmount' | 'amount'>>, charges: QuoteCharges = {}): QuoteTotals {
  let base = 0;
  let gst = 0;
  for (const it of items) {
    const g = num(it.gstAmount);
    gst += g;
    base += num(it.amount) - g;
  }
  base = round2(base);
  gst = round2(gst);
  const gross = round2(base + gst);
  const mode = charges.txDiscountMode === 'after_tax' ? 'after_tax' : 'before_tax';
  const kind = charges.txDiscountKind === 'amount' ? 'amount' : 'pct';
  const rawVal = Math.max(0, num(charges.txDiscountValue));
  const val = kind === 'pct' ? Math.min(100, round2(rawVal)) : round2(rawVal);
  const pool = mode === 'before_tax' ? base : gross;
  let txDiscount = 0;
  if (val > 0 && pool > 0) {
    txDiscount = kind === 'pct' ? round2((pool * val) / 100) : Math.min(val, pool);
  }
  let baseAfter = base;
  let gstAfter = gst;
  let afterTaxDiscount = 0;
  if (txDiscount > 0) {
    if (mode === 'before_tax') {
      const ratio = base > 0 ? Math.max(0, (base - txDiscount) / base) : 0;
      baseAfter = round2(base - txDiscount);
      gstAfter = round2(gst * ratio);
    } else {
      afterTaxDiscount = txDiscount;
    }
  }
  const shipBase = round2(Math.max(0, num(charges.shippingCharge)));
  const shipPct = clampGst(charges.shippingGstPct ?? 0, 0);
  const shipGst = round2((shipBase * shipPct) / 100);
  const roundOff = round2(num(charges.roundOff));
  const subTotal = round2(baseAfter + shipBase);
  const gstTotal = round2(gstAfter + shipGst);
  const total = round2(subTotal + gstTotal - afterTaxDiscount + roundOff);
  return {
    subTotal, gstTotal, total,
    txDiscount: round2(txDiscount), txDiscountMode: mode, txDiscountKind: kind, txDiscountValue: val,
    afterTaxDiscount: round2(afterTaxDiscount),
    shippingBase: shipBase, shippingGst: shipGst, shippingGstPct: shipPct,
    roundOff,
  };
}

/** "10 pcs" → {qty:10, unit:'pcs'}; "2.5" → {qty:2.5, unit:''}. */
export function parseQty(raw: unknown): { qty: number; unit: string } {
  const s = String(raw ?? '').trim();
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!m) return { qty: 0, unit: s.slice(0, 24) };
  return { qty: num(m[1].replace(',', '.')), unit: m[2].trim().slice(0, 24) };
}

const SOURCES: RateSource[] = ['management', 'rate-available', 'manual'];

/** Validate + derive one editable line. Throws 400 naming the line. */
export function normalizeItem(raw: any, index: number, defaultGst: number, mode: GstMode): CoreQuoteItem {
  const name = txt(raw?.name, 300);
  if (!name) throw httpError(`Item ${index + 1}: name required`, 400);
  if (raw?.kind === 'section') {
    return {
      no: index + 1, itemIndex: -1, kind: 'section', name,
      description: txt(raw?.description, 1000), media: [],
      qty: 0, unit: '', rate: 0, discountPct: 0, gstPct: 0, gstAmount: 0, amount: 0,
      rateSource: 'manual',
    };
  }
  const qty = num(raw?.qty);
  const rate = num(raw?.rate);
  if (qty <= 0) throw httpError(`Item ${index + 1} (${name}): qty must be above 0`, 400);
  if (rate < 0) throw httpError(`Item ${index + 1} (${name}): rate cannot be negative`, 400);
  const gstPct = clampGst(raw?.gstPct ?? defaultGst, defaultGst);
  const discountPct = clampDiscount(raw?.discountPct);
  // A discounted line's list rate comes from net ÷ (1 − d) and can repeat
  // (₹950 net at 28% off → ₹1319.4444); keep 4 decimals so the discounted base
  // still lands on Management's committed net. Undiscounted money stays
  // 2-decimal as before.
  const listRate = discountPct > 0 ? round4(rate) : round2(rate);
  const line = computeLine({ qty, rate: listRate, gstPct, discountPct }, mode);
  return {
    no: index + 1,
    itemIndex: Number.isInteger(raw?.itemIndex) ? Number(raw.itemIndex) : -1,
    kind: 'item',
    name,
    description: txt(raw?.description, 1000),
    media: parseItemMedia(raw?.media),
    qty,
    unit: txt(raw?.unit, 24),
    rate: listRate,
    discountPct,
    gstPct,
    ...line,
    rateSource: SOURCES.includes(raw?.rateSource) ? raw.rateSource : 'manual',
  };
}

export function normalizeItems(raw: unknown, defaultGst: number, mode: GstMode): CoreQuoteItem[] {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > MAX_ITEMS) throw httpError(`At most ${MAX_ITEMS} items`, 400);
  return list.map((r, i) => normalizeItem(r, i, defaultGst, mode));
}

// ── Change summaries (quote.updated audit note) ─────────────────────────────
const QUOTE_HEADER_LABELS: Record<string, string> = {
  clientName: 'client name', contactName: 'contact name', contactEmail: 'contact email',
  contactPhone: 'contact phone', shipAddress: 'ship address', billingAddress: 'billing address',
  customerId: 'customer link', notes: 'notes', terms: 'terms',
  txDiscountMode: 'transaction discount mode', txDiscountKind: 'transaction discount kind',
  txDiscountValue: 'transaction discount', shippingCharge: 'shipping charge',
  shippingGstPct: 'shipping GST', roundOff: 'round-off',
};

/** Human-readable header fields that differ between the stored quote and the
 *  PATCH body (same trim bounds the service writes with). */
export function changedHeaderLabels(before: Record<string, any>, patch: Record<string, any>): string[] {
  const out: string[] = [];
  const NUMERIC = new Set(['txDiscountValue', 'shippingCharge', 'shippingGstPct', 'roundOff']);
  for (const [k, label] of Object.entries(QUOTE_HEADER_LABELS)) {
    if (patch?.[k] === undefined) continue;
    if (NUMERIC.has(k)) {
      const next = round2(num(patch[k]));
      if (next !== round2(num(before?.[k]))) out.push(label);
      continue;
    }
    const max = k === 'shipAddress' || k === 'billingAddress' ? 600 : k === 'notes' || k === 'terms' ? 3000 : 300;
    const next = String(patch[k] ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
    if (next !== String(before?.[k] ?? '')) out.push(label);
  }
  return out;
}

/** Signature of a line's attachments (order-insensitive URLs) for change notes. */
const mediaSig = (media: CoreQuoteItem['media'] | undefined) => (media ?? []).map((m) => `${m.type}:${m.url}`).sort().join('|');

/** Which lines moved (name / qty / rate / discount / GST / attachments), in plain words. */
export function describeItemChanges(prev: CoreQuoteItem[], next: CoreQuoteItem[]): string {
  if (!prev.length) return `items added (${next.length} line${next.length === 1 ? '' : 's'})`;
  if (!next.length) return 'items removed';
  const changed: string[] = [];
  const max = Math.max(prev.length, next.length);
  for (let i = 0; i < max; i++) {
    const a = prev[i];
    const b = next[i];
    if (!a && b) changed.push(`${b.name} added`);
    else if (a && !b) changed.push(`${a.name} removed`);
    else if (a && b) {
      const fieldsChanged = a.name !== b.name || a.qty !== b.qty || a.rate !== b.rate
        || a.discountPct !== b.discountPct || a.gstPct !== b.gstPct;
      const attachmentsChanged = mediaSig(a.media) !== mediaSig(b.media);
      if (fieldsChanged || attachmentsChanged) {
        changed.push(`${b.name || a.name} ${attachmentsChanged && !fieldsChanged ? 'attachments changed' : 'changed'}`);
      }
    }
  }
  if (!changed.length) return 'items saved';
  const head = changed.slice(0, 3).join(', ');
  return `items: ${head}${changed.length > 3 ? ` +${changed.length - 3} more` : ''}`;
}

/** One audit note + structured change payload for quote.updated. */
export function quoteChangeSummary(headerLabels: string[], itemNote = ''): { note: string; changes: Record<string, unknown> } {
  const parts: string[] = [];
  const changes: Record<string, unknown> = {};
  if (itemNote) { parts.push(itemNote); changes.items = itemNote; }
  if (headerLabels.length) { parts.push(headerLabels.join(', ')); changes.header = headerLabels; }
  return { note: parts.length ? `Updated: ${parts.join(' · ')}` : '', changes };
}

// ── Status rules ───────────────────────────────────────────────────────────
/** Items and header stay editable until the client answers. A quote is created
 *  `sent` (it is the agent's working copy) and Accept/Decline closes it. */
export const canEditQuote = (s: QuoteStatus): boolean => s === 'draft' || s === 'issued' || s === 'sent';
export const isClosedQuote = (s: QuoteStatus): boolean => s === 'accepted' || s === 'declined';

export type QuoteAction = 'issue' | 'send' | 'accept' | 'decline';
const FROM: Record<QuoteAction, QuoteStatus[]> = {
  issue: ['draft'],
  // A cloned draft can be sent in one clear action once every line is priced.
  send: ['issued', 'draft'],
  accept: ['draft', 'issued', 'sent'],
  decline: ['draft', 'issued', 'sent'],
};
export function canTransition(from: QuoteStatus, action: QuoteAction): boolean {
  return FROM[action].includes(from);
}

// ── Numbering ──────────────────────────────────────────────────────────────
/** YYMM of an IST day key (YYYY-MM-DD) — both local series reset each month. */
export const monthKey = (dayKey: string): string => `${dayKey.slice(2, 4)}${dayKey.slice(5, 7)}`;

/** EST-YYMMNNNN (4-digit serial, restarts each month). */
export function formatQuoteNo(dayKey: string, n: number): string {
  return `EST-${monthKey(dayKey)}${String(n).padStart(4, '0')}`;
}
/** Trailing serial of a quote number: EST-YYMMNNNN → NNNN, and a legacy
 *  QTN-YYYYMMDD-NN row still reads its own last segment (those rows are never
 *  renumbered — the monthly series only ever holds EST- numbers). */
export function parseQuoteSerial(quoteNo: string): number {
  const m = String(quoteNo ?? '').match(/(\d{1,4})$/);
  return m ? Number(m[1]) : 0;
}
/** SO-YYMMNNNN from the global local-SO counter (accepted quotes). */
export function formatSoNumber(dayKey: string, n: number): string {
  return `SO-${monthKey(dayKey)}${String(n).padStart(4, '0')}`;
}

// ── Template ───────────────────────────────────────────────────────────────
// The v2 document-design normalizer lives in ./template.ts (one home for every
// limit). Re-exported here so existing imports/guards keep the same entry.
export { DEFAULT_LABELS, DEFAULT_TEMPLATE, normalizeTemplate } from './template';

export function cleanNote(raw: unknown): string {
  const text = txt(raw, MAX_NOTE_CHARS + 1);
  if (!text) throw httpError('comment text required', 400);
  if (text.length > MAX_NOTE_CHARS) throw httpError(`comment is longer than ${MAX_NOTE_CHARS} characters`, 400);
  return text;
}
