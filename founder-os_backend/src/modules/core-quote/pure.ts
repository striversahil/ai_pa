// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/pure.ts — sync-only rules for Sales → Quotation.
// Never imports I/O. Guards bundle this file directly.
//
// MONEY MIRROR: founder-os_frontend/src/core-quote/document.ts#computeLine /
// computeTotals — same names, same rounding (guard core-quote-document-parity).
// ─────────────────────────────────────────────────────────────────────────────
import type {
  CoreQuoteItem, GstMode, QuoteColumnLabels, QuoteStatus, QuoteTemplate, QuoteTotals, RateSource,
} from './types';

export const MAX_ITEMS = 200;
export const MAX_NOTE_CHARS = 2000;

export function httpError(message: string, status: number): Error {
  return Object.assign(new Error(message), { status });
}

export const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const txt = (v: unknown, max: number): string => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

/** GST % is clamped to 0–100 (a typo can never print a negative tax). */
export function clampGst(v: unknown, fallback = 18): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, round2(n)));
}

/** One line's stored money. exclusive: gst = rate×qty×pct/100, amount = base + gst.
 *  inclusive: amount = rate×qty, gst = amount − amount/(1+pct/100). */
export function computeLine(input: { qty: number; rate: number; gstPct: number }, mode: GstMode = 'exclusive'): { gstAmount: number; amount: number } {
  const base = num(input.rate) * num(input.qty);
  const pct = clampGst(input.gstPct);
  if (mode === 'inclusive') {
    const amount = round2(base);
    return { gstAmount: round2(amount - amount / (1 + pct / 100)), amount };
  }
  const gstAmount = round2((base * pct) / 100);
  return { gstAmount, amount: round2(base + gstAmount) };
}

/** Header totals from the stored lines (never recomputed from rates again). */
export function computeTotals(items: Array<Pick<CoreQuoteItem, 'gstAmount' | 'amount'>>): QuoteTotals {
  let gstTotal = 0;
  let total = 0;
  for (const it of items) { gstTotal += num(it.gstAmount); total += num(it.amount); }
  return { subTotal: round2(total - gstTotal), gstTotal: round2(gstTotal), total: round2(total) };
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
  const qty = num(raw?.qty);
  const rate = num(raw?.rate);
  if (qty <= 0) throw httpError(`Item ${index + 1} (${name}): qty must be above 0`, 400);
  if (rate < 0) throw httpError(`Item ${index + 1} (${name}): rate cannot be negative`, 400);
  const gstPct = clampGst(raw?.gstPct ?? defaultGst, defaultGst);
  const line = computeLine({ qty, rate, gstPct }, mode);
  return {
    no: index + 1,
    itemIndex: Number.isInteger(raw?.itemIndex) ? Number(raw.itemIndex) : -1,
    name,
    description: txt(raw?.description, 1000),
    qty,
    unit: txt(raw?.unit, 24),
    rate: round2(rate),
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

// ── Status rules ───────────────────────────────────────────────────────────
/** Items and header are editable only before the client's answer. */
export const canEditQuote = (s: QuoteStatus): boolean => s === 'draft' || s === 'issued';
export const isClosedQuote = (s: QuoteStatus): boolean => s === 'accepted' || s === 'declined';

export type QuoteAction = 'issue' | 'send' | 'accept' | 'decline';
const FROM: Record<QuoteAction, QuoteStatus[]> = {
  issue: ['draft'],
  send: ['issued'],
  accept: ['draft', 'issued', 'sent'],
  decline: ['draft', 'issued', 'sent'],
};
export function canTransition(from: QuoteStatus, action: QuoteAction): boolean {
  return FROM[action].includes(from);
}

// ── Numbering ──────────────────────────────────────────────────────────────
/** QTN-YYYYMMDD-NN (two digits minimum, grows past 99). */
export function formatQuoteNo(dayKey: string, n: number): string {
  return `QTN-${dayKey.replace(/-/g, '')}-${String(n).padStart(2, '0')}`;
}
export function parseQuoteSerial(quoteNo: string): number {
  const m = String(quoteNo ?? '').match(/-(\d+)$/);
  return m ? Number(m[1]) : 0;
}
/** SAL-YYMM-NNNN from the global local-SO counter. */
export function formatSoNumber(dayKey: string, n: number): string {
  return `SAL-${dayKey.slice(2, 4)}${dayKey.slice(5, 7)}-${String(n).padStart(4, '0')}`;
}

// ── Template ───────────────────────────────────────────────────────────────
export const DEFAULT_LABELS: QuoteColumnLabels = { no: 'Items No.', name: 'Item Name', rate: 'Rate', qty: 'Qty', gst: 'GST', amount: 'Amount' };
export const DEFAULT_TEMPLATE: QuoteTemplate = {
  companyName: 'Brindavan Udyog India',
  companyBlock: '',
  gstin: '',
  logoUrl: '/bui_logo.png',
  title: 'QUOTATION',
  columnLabels: DEFAULT_LABELS,
  defaultGstPct: 18,
  gstMode: 'exclusive',
  validityDays: 15,
  bankDetails: '',
  terms: 'Prices are ex-works. Freight and insurance extra unless stated.\nPayment: as agreed.',
  footer: 'Thank you for your enquiry.',
  updatedAt: '',
  updatedBy: '',
};

export function normalizeTemplate(raw: any): QuoteTemplate {
  const r = raw && typeof raw === 'object' ? raw : {};
  const labels: any = r.columnLabels && typeof r.columnLabels === 'object' ? r.columnLabels : {};
  const columnLabels = Object.fromEntries(
    (Object.keys(DEFAULT_LABELS) as Array<keyof QuoteColumnLabels>).map((k) => [k, txt(labels[k], 30) || DEFAULT_LABELS[k]]),
  ) as unknown as QuoteColumnLabels;
  const validity = Math.floor(num(r.validityDays));
  return {
    companyName: txt(r.companyName, 120) || DEFAULT_TEMPLATE.companyName,
    companyBlock: txt(r.companyBlock, 600),
    gstin: txt(r.gstin, 20),
    logoUrl: /^(\/|https:\/\/)/.test(String(r.logoUrl ?? '')) ? txt(r.logoUrl, 400) : DEFAULT_TEMPLATE.logoUrl,
    title: txt(r.title, 40) || DEFAULT_TEMPLATE.title,
    columnLabels,
    defaultGstPct: clampGst(r.defaultGstPct, DEFAULT_TEMPLATE.defaultGstPct),
    gstMode: r.gstMode === 'inclusive' ? 'inclusive' : 'exclusive',
    validityDays: validity >= 1 && validity <= 365 ? validity : DEFAULT_TEMPLATE.validityDays,
    bankDetails: txt(r.bankDetails, 600),
    terms: r.terms === undefined ? DEFAULT_TEMPLATE.terms : txt(r.terms, 3000),
    footer: r.footer === undefined ? DEFAULT_TEMPLATE.footer : txt(r.footer, 300),
    updatedAt: txt(r.updatedAt, 40),
    updatedBy: txt(r.updatedBy, 120),
  };
}

export function cleanNote(raw: unknown): string {
  const text = txt(raw, MAX_NOTE_CHARS + 1);
  if (!text) throw httpError('comment text required', 400);
  if (text.length > MAX_NOTE_CHARS) throw httpError(`comment is longer than ${MAX_NOTE_CHARS} characters`, 400);
  return text;
}
