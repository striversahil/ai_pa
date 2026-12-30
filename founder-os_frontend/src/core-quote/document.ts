// core-quote/document.ts — the ONE quotation document model (pure).
//
// The on-screen document (components/core-quote/QuoteDocumentView.tsx), the
// template preview and Print PDF all render `buildQuoteDocument(...)` — never their
// own math or labels — so what the agent sees is what the client downloads
// (guard core-quote-document-parity).
//
// MONEY MIRROR: founder-os_backend/src/modules/core-quote/pure.ts#computeLine /
// #computeTotals / #clampGst — same names, same rounding. The server stores the
// derived amounts; this copy prices the editor's live preview before a save.
import type { CoreQuote, CoreQuoteItem, GstMode, QuoteCharges, QuoteColumnLabels, QuoteTemplate, TemplateColumn } from "./types";
import { normalizeColumns } from "./template";
import { amountInWords } from "./words";

/** A quotation line. `discountPct` (from `CoreQuoteItem`) is the customer
 *  discount carried onto the printed document. */
export type QuoteCoreLine = CoreQuoteItem;

export const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function clampGst(v: unknown, fallback = 18): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, round2(n)));
}

/** Customer discount % clamped to 0–100. */
export function clampDiscount(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, round2(n)));
}

/** One line's money: gross = rate × qty, taxable base = gross ×
 *  (1 − discountPct/100). Existing lines carry 0, so the old math is
 *  unchanged. Mirror: backend core-quote/pure.ts#computeLine. */
export function computeLine(input: { qty: number; rate: number; gstPct: number; discountPct?: number }, mode: GstMode = "exclusive"): { gstAmount: number; amount: number } {
  const gross = num(input.rate) * num(input.qty);
  const base = gross * (1 - clampDiscount(input.discountPct) / 100);
  const pct = clampGst(input.gstPct);
  if (mode === "inclusive") {
    const amount = round2(base);
    return { gstAmount: round2(amount - amount / (1 + pct / 100)), amount };
  }
  const gstAmount = round2((base * pct) / 100);
  return { gstAmount, amount: round2(base + gstAmount) };
}

export function computeTotals(items: Array<Pick<CoreQuoteItem, "gstAmount" | "amount">>, charges: QuoteCharges = {}): {
  subTotal: number; gstTotal: number; total: number;
  txDiscount: number; txDiscountMode: string; txDiscountKind: string; txDiscountValue: number;
  afterTaxDiscount: number; shippingBase: number; shippingGst: number; shippingGstPct: number; roundOff: number;
} {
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
  const mode = charges.txDiscountMode === "after_tax" ? "after_tax" : "before_tax";
  const kind = charges.txDiscountKind === "amount" ? "amount" : "pct";
  const rawVal = Math.max(0, num(charges.txDiscountValue));
  const val = kind === "pct" ? Math.min(100, round2(rawVal)) : round2(rawVal);
  const pool = mode === "before_tax" ? base : gross;
  let txDiscount = 0;
  if (val > 0 && pool > 0) {
    txDiscount = kind === "pct" ? round2((pool * val) / 100) : Math.min(val, pool);
  }
  let baseAfter = base;
  let gstAfter = gst;
  let afterTaxDiscount = 0;
  if (txDiscount > 0) {
    if (mode === "before_tax") {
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

/** Move `from` to the drop position `before`/`after` another row (quote item
 *  drag-and-drop reorder, founder ask 2026-12-18). Pure + stable: returns a
 *  new array; out-of-range or same-row drops leave the order untouched. The
 *  caller renumbers (`priceLines`) so `no` stays 1..n. */
export function reorderItem<T>(items: readonly T[], from: number, over: number, pos: "before" | "after"): T[] {
  if (!Number.isInteger(from) || !Number.isInteger(over)) return [...items];
  if (from < 0 || from >= items.length || over < 0 || over >= items.length || from === over) return [...items];
  const next = [...items];
  const [moved] = next.splice(from, 1);
  let dest = pos === "before" ? over : over + 1;
  if (from < dest) dest -= 1;
  dest = Math.max(0, Math.min(next.length, dest));
  next.splice(dest, 0, moved);
  return next;
}

/** Grouping only — core-quote/currency.ts owns the locale and the symbol. */
export { money } from "./currency";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** ISO instant → "09 Dec 2026" in IST. */
export function istDate(iso: string, addDays = 0): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + 5.5 * 3_600_000 + addDays * 86_400_000);
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export interface QuoteDocColumn {
  /** Bound line value / computed value / neither (free text). */
  key: TemplateColumn["key"];
  compute: TemplateColumn["compute"];
  label: string;
  width: number;
  /** Horizontal alignment of the header + cells ("" = by column type). */
  align: "left" | "center" | "right" | "";
}

export interface QuoteDocRow {
  no: number;
  name: string;
  description: string;
  rate: number;
  qty: number;
  unit: string;
  gstPct: number;
  gstAmount: number;
  amount: number;
  /** Rupee discount on this line (gross − discounted base). */
  discount: number;
  /** Discount as a share of the list line value. */
  discountPct: number;
  /** qty × list rate BEFORE the discount = discounted base + discount. */
  gross: number;
  /** Optional per-line cell overrides (keyed by column id). */
  align: Record<string, "left" | "center" | "right">;
  /** Non-priced group header row (prints full-width, no numbers). */
  section?: boolean;
}

export interface QuoteDocument {
  title: string;
  subject: string;
  description: string;
  companyName: string;
  companyBlock: string;
  gstin: string;
  logoUrl: string;
  /** Currency code every amount prints in (template choice). */
  currency: string;
  quoteNo: string;
  quoteDate: string;
  validTill: string;
  meta: Array<{ label: string; value: string }>;
  billTo: string[];
  billingAddress: string;
  shipTo: string;
  salesperson: string;
  region: string;
  columns: QuoteColumnLabels;
  /** The printed table, in print order (design.table.columns). */
  tableColumns: QuoteDocColumn[];
  gstMode: GstMode;
  rows: QuoteDocRow[];
  slabs: Array<{ pct: number; taxable: number; gst: number }>;
  subTotal: number;
  /** Taxable base before a before-tax transaction discount (Sub total row). */
  preDiscountSubTotal: number;
  discount: number;
  gstTotal: number;
  total: number;
  txDiscount: number;
  txDiscountMode: string;
  txDiscountKind: string;
  txDiscountValue: number;
  afterTaxDiscount: number;
  shippingBase: number;
  shippingGst: number;
  shippingGstPct: number;
  roundOff: number;
  totalQty: number;
  amountInWords: string;
  bankDetails: string;
  notes: string[];
  notesOverride?: string;
  terms: string[];
  termsOverride?: string;
  footer: string;
  fileName: string;
}

/** The discount a line prints: `rate` is the list/gross unit rate, so the
 *  discount is a real reduction to the taxable base (never added twice). */
export function lineDiscount(pct: unknown, qty: number, rate: number): { discount: number; discountPct: number; gross: number } {
  const p = clampDiscount(pct);
  const gross = round2(num(rate) * num(qty));
  const discount = round2((gross * p) / 100);
  return { discount, discountPct: round2(p), gross };
}

/** Quotation + its lines + the sales-head template → the printable document. */
export function buildQuoteDocument(quote: CoreQuote, items: QuoteCoreLine[], template: QuoteTemplate): QuoteDocument {
  const dated = quote.issuedAt || quote.createdAt;
  let lineNo = 0;
  const rows: QuoteDocRow[] = items.map((it) => {
    if (it.kind === "section") {
      return {
        no: 0, name: it.name, description: it.description, rate: 0, qty: 0, unit: "",
        gstPct: 0, gstAmount: 0, amount: 0, discount: 0, discountPct: 0, gross: 0, align: {}, section: true,
      };
    }
    lineNo += 1;
    return {
      no: lineNo, name: it.name, description: it.description, rate: it.rate, qty: it.qty, unit: it.unit,
      gstPct: it.gstPct, gstAmount: it.gstAmount, amount: it.amount, align: {},
      ...lineDiscount(it.discountPct, it.qty, it.rate),
    };
  });
  const pricedRows = rows.filter((r) => !r.section);
  const bySlab = new Map<number, { taxable: number; gst: number }>();
  for (const r of pricedRows) {
    const s = bySlab.get(r.gstPct) ?? { taxable: 0, gst: 0 };
    s.taxable = round2(s.taxable + r.amount - r.gstAmount);
    s.gst = round2(s.gst + r.gstAmount);
    bySlab.set(r.gstPct, s);
  }
  const charges: QuoteCharges = {
    txDiscountMode: quote.txDiscountMode, txDiscountKind: quote.txDiscountKind,
    txDiscountValue: quote.txDiscountValue, shippingCharge: quote.shippingCharge,
    shippingGstPct: quote.shippingGstPct, roundOff: quote.roundOff,
  };
  const totals = computeTotals(pricedRows, charges);
  // A before-tax transaction discount scales each GST slab proportionally.
  let slabs = [...bySlab.entries()].sort((a, b) => a[0] - b[0]).map(([pct, s]) => ({ pct, ...s }));
  if (totals.txDiscount > 0 && totals.txDiscountMode === "before_tax") {
    const base = slabs.reduce((sum, s) => sum + s.taxable, 0);
    const ratio = base > 0 ? Math.max(0, (base - totals.txDiscount) / base) : 0;
    slabs = slabs.map((s) => ({ pct: s.pct, taxable: round2(s.taxable * ratio), gst: round2(s.gst * ratio) }));
    const baseDiff = round2(totals.subTotal - totals.shippingBase - slabs.reduce((sum, s) => sum + s.taxable, 0));
    const gstDiff = round2(totals.gstTotal - totals.shippingGst - slabs.reduce((sum, s) => sum + s.gst, 0));
    if (slabs.length) {
      slabs[slabs.length - 1] = {
        ...slabs[slabs.length - 1],
        taxable: round2(slabs[slabs.length - 1].taxable + baseDiff),
        gst: round2(slabs[slabs.length - 1].gst + gstDiff),
      };
    }
  }
  const design = template.design;
  const labels = design?.meta?.labels ?? {
    quoteNo: "Quotation No", date: "Date", validTill: "Valid till", reference: "Reference", salesperson: "Prepared by",
  };
  const on = design?.meta?.meta;
  const allMeta = [
    { key: "quoteNo" as const, label: labels.quoteNo, value: quote.quoteNo },
    { key: "date" as const, label: labels.date, value: istDate(dated) },
    { key: "validTill" as const, label: labels.validTill, value: istDate(dated, template.validityDays) },
    { key: "reference" as const, label: labels.reference, value: quote.enquiryId },
    { key: "salesperson" as const, label: labels.salesperson, value: quote.createdBy },
  ];
  const totalQty = pricedRows.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
  const tableColumns: QuoteDocColumn[] = normalizeColumns(design?.table?.columns)
    .filter((c) => c.visible)
    .map((c) => ({ key: c.key, compute: c.compute, label: c.label, width: c.width, align: c.align || "" }));
  const discount = round2(pricedRows.reduce((s, r) => s + r.discount, 0));
  const qNotes = String(quote.notes ?? "").trim();
  const qTerms = String(quote.terms ?? "").trim();
  // The template's currency wins; a quotation saved with its own code still
  // prints in that code when the template was never touched.
  const currency = String(design?.totals?.currency || quote.currency || "INR").toUpperCase();
  return {
    currency,
    title: design?.meta?.title || template.title,
    subject: design?.meta?.subject || "",
    description: design?.meta?.description || "",
    companyName: template.companyName,
    companyBlock: template.companyBlock,
    gstin: template.gstin,
    logoUrl: template.logoUrl,
    quoteNo: quote.quoteNo,
    quoteDate: istDate(dated),
    validTill: istDate(dated, template.validityDays),
    meta: design?.meta?.showMeta === false ? [] : allMeta
      .filter((m) => on?.[m.key] !== false && String(m.value || "").trim())
      .map(({ label, value }) => ({ label, value: String(value) })),
    billTo: [quote.clientName, quote.customerUnitName, quote.contactName, quote.contactPhone, quote.contactEmail]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0),
    billingAddress: String(quote.billingAddress ?? ""),
    shipTo: quote.shipAddress,
    salesperson: quote.createdBy,
    region: quote.region,
    columns: template.columnLabels,
    tableColumns,
    gstMode: template.gstMode,
    rows,
    slabs,
    ...totals,
    // Goods subtotal only — Packaging & Forwarding prints as its own row.
    preDiscountSubTotal: round2(totals.subTotal - totals.shippingBase + (totals.txDiscountMode === "before_tax" ? totals.txDiscount : 0)),
    discount,
    totalQty,
    amountInWords: amountInWords(totals.total, String(design?.totals?.currency || quote.currency || "INR")),
    bankDetails: template.bankDetails,
    notes: qNotes ? qNotes.split("\n").map((t) => t.trim()).filter(Boolean) : [],
    notesOverride: qNotes,
    terms: (qTerms || template.terms).split("\n").map((t) => t.trim()).filter(Boolean),
    termsOverride: qTerms,
    footer: template.footer,
    fileName: `${quote.quoteNo || "Quotation"} - ${quote.clientName || "client"}.pdf`.replace(/[\\/:*?"<>|]+/g, "-"),
  };
}
