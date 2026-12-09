// core-quote/document.ts — the ONE quotation document model (pure).
//
// The on-screen document (components/core-quote/QuotationDocument.tsx) and the
// PDF (core-quote/pdf.ts) both render `buildQuoteDocument(...)` — never their
// own math or labels — so what the agent sees is what the client downloads
// (guard core-quote-document-parity).
//
// MONEY MIRROR: founder-os_backend/src/modules/core-quote/pure.ts#computeLine /
// #computeTotals / #clampGst — same names, same rounding. The server stores the
// derived amounts; this copy prices the editor's live preview before a save.
import type { CoreQuote, CoreQuoteItem, GstMode, QuoteColumnLabels, QuoteTemplate } from "./types";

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

export function computeLine(input: { qty: number; rate: number; gstPct: number }, mode: GstMode = "exclusive"): { gstAmount: number; amount: number } {
  const base = num(input.rate) * num(input.qty);
  const pct = clampGst(input.gstPct);
  if (mode === "inclusive") {
    const amount = round2(base);
    return { gstAmount: round2(amount - amount / (1 + pct / 100)), amount };
  }
  const gstAmount = round2((base * pct) / 100);
  return { gstAmount, amount: round2(base + gstAmount) };
}

export function computeTotals(items: Array<Pick<CoreQuoteItem, "gstAmount" | "amount">>): { subTotal: number; gstTotal: number; total: number } {
  let gstTotal = 0;
  let total = 0;
  for (const it of items) { gstTotal += num(it.gstAmount); total += num(it.amount); }
  return { subTotal: round2(total - gstTotal), gstTotal: round2(gstTotal), total: round2(total) };
}

/** Plain 2-decimal Indian grouping — no currency glyph (jsPDF's base fonts
 *  cannot draw ₹, so both renderers print "INR" in the header instead). */
export function money(n: number): string {
  return (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** ISO instant → "09 Dec 2026" in IST. */
export function istDate(iso: string, addDays = 0): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + 5.5 * 3_600_000 + addDays * 86_400_000);
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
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
}

export interface QuoteDocument {
  title: string;
  companyName: string;
  companyBlock: string;
  gstin: string;
  logoUrl: string;
  quoteNo: string;
  meta: Array<{ label: string; value: string }>;
  billTo: string[];
  columns: QuoteColumnLabels;
  gstMode: GstMode;
  rows: QuoteDocRow[];
  slabs: Array<{ pct: number; taxable: number; gst: number }>;
  subTotal: number;
  gstTotal: number;
  total: number;
  bankDetails: string;
  terms: string[];
  footer: string;
  fileName: string;
}

/** Quotation + its lines + the sales-head template → the printable document. */
export function buildQuoteDocument(quote: CoreQuote, items: CoreQuoteItem[], template: QuoteTemplate): QuoteDocument {
  const dated = quote.issuedAt || quote.createdAt;
  const rows: QuoteDocRow[] = items.map((it, i) => ({
    no: i + 1, name: it.name, description: it.description, rate: it.rate, qty: it.qty, unit: it.unit,
    gstPct: it.gstPct, gstAmount: it.gstAmount, amount: it.amount,
  }));
  const bySlab = new Map<number, { taxable: number; gst: number }>();
  for (const r of rows) {
    const s = bySlab.get(r.gstPct) ?? { taxable: 0, gst: 0 };
    s.taxable = round2(s.taxable + r.amount - r.gstAmount);
    s.gst = round2(s.gst + r.gstAmount);
    bySlab.set(r.gstPct, s);
  }
  const totals = computeTotals(rows);
  return {
    title: template.title,
    companyName: template.companyName,
    companyBlock: template.companyBlock,
    gstin: template.gstin,
    logoUrl: template.logoUrl,
    quoteNo: quote.quoteNo,
    meta: [
      { label: "Quotation No", value: quote.quoteNo },
      { label: "Date", value: istDate(dated) },
      { label: "Valid till", value: istDate(dated, template.validityDays) },
      ...(quote.createdBy ? [{ label: "Prepared by", value: quote.createdBy }] : []),
    ],
    billTo: [quote.clientName, quote.contactName, quote.contactPhone, quote.contactEmail, quote.shipAddress].filter((v) => String(v || "").trim()),
    columns: template.columnLabels,
    gstMode: template.gstMode,
    rows,
    slabs: [...bySlab.entries()].sort((a, b) => a[0] - b[0]).map(([pct, s]) => ({ pct, ...s })),
    ...totals,
    bankDetails: template.bankDetails,
    terms: template.terms.split("\n").map((t) => t.trim()).filter(Boolean),
    footer: template.footer,
    fileName: `${quote.quoteNo || "Quotation"} - ${quote.clientName || "client"}.pdf`.replace(/[\\/:*?"<>|]+/g, "-"),
  };
}
