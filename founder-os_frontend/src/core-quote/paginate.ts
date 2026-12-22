// core-quote/paginate.ts — deterministic page planner for the shared quotation
// renderer. Every height is an estimate in millimetres, but the SAME estimate
// drives preview and print, so a page break can never differ between them.
// No DOM: guard core-quote-template-builder bundles this file directly.
import type { QuoteTemplateDesign, TemplateBand, TemplateSection } from "./types";
import type { QuoteDocRow, QuoteDocument } from "./document";

export const PAPER_MM: Record<string, { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  A5: { w: 148, h: 210 },
  Letter: { w: 215.9, h: 279.4 },
};

export function pageSize(design: QuoteTemplateDesign): { w: number; h: number } {
  const base = PAPER_MM[design.paper.size] || PAPER_MM.A4;
  return design.paper.orientation === "landscape" ? { w: base.h, h: base.w } : { ...base };
}

export const mm = (n: number): number => Math.round(n * 100) / 100;
/** Page margins travel in INCHES (the builder's control); layout is millimetres. */
export const INCH_MM = 25.4;
export const inchToMm = (n: number): number => (Number.isFinite(n) ? n : 0) * INCH_MM;
const PT_MM = 0.352778;
const bandOn = (band: TemplateBand, page: number): boolean => band.enabled && (!band.firstPageOnly || page === 0);

export function bodyBox(design: QuoteTemplateDesign, page: number): { top: number; height: number } {
  const size = pageSize(design);
  const header = bandOn(design.header, page) ? design.header.height : 0;
  const footer = bandOn(design.footer, page) ? design.footer.height : 0;
  const top = inchToMm(design.paper.marginTop) + header + (header ? 3 : 0);
  const bottom = inchToMm(design.paper.marginBottom) + footer + (footer ? 3 : 0);
  return { top, height: mm(size.h - top - bottom) };
}

const chars = (widthMm: number, fontPt: number): number =>
  Math.max(6, Math.floor(widthMm / (fontPt * 0.55 * PT_MM)));

export function wrapText(raw: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const para of String(raw ?? "").replace(/\r\n/g, "\n").split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(""); continue; }
    let line = "";
    for (const word of words) {
      if (line && line.length + 1 + word.length > maxChars) { out.push(line); line = word; }
      else line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
  }
  return out;
}

function addressLines(design: QuoteTemplateDesign): string[] {
  const b = design.brand;
  if (!b.fields.address) return [];
  return b.addressFormat.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 8);
}

function brandHeight(design: QuoteTemplateDesign): number {
  const b = design.brand;
  const logo = b.showLogo && b.logoUrl ? 13 * b.logoScale : 0;
  const name = b.fields.name ? b.nameSize * 1.3 * PT_MM : 0;
  const address = addressLines(design).length * 3.2;
  return Math.max(logo, name + address) + 5;
}

export interface ExtraChunk {
  key: "notes" | "bank" | "terms" | "signature";
  label: string;
  lines: string[];
  first: boolean;
  signature: boolean;
  section: TemplateSection;
}

export interface RenderPage {
  index: number;
  rows: QuoteDocRow[];
  showBrand: boolean;
  showParties: boolean;
  showContinuation: boolean;
  showTotals: boolean;
  extras: ExtraChunk[];
}

export interface PagePlan {
  pages: RenderPage[];
  size: { w: number; h: number };
  tableWidth: number;
  /** Sheet-top → items header row (mm), for the builder's drag grips. */
  tableTopMm: number;
}

function visibleColumns(design: QuoteTemplateDesign) {
  return design.table.columns.filter((c) => c.visible);
}

function rowHeight(row: QuoteDocRow, design: QuoteTemplateDesign, tableWidth: number): number {
  if (row.section) return design.table.padding * 2 + design.table.fontSize * 1.5 * PT_MM + 2.4;
  const cols = visibleColumns(design);
  const sum = cols.reduce((s, c) => s + c.width, 0) || 1;
  const nameCol = cols.find((c) => c.key === "name" && !c.compute);
  const width = nameCol ? (nameCol.width / sum) * tableWidth : tableWidth;
  const lh = design.table.fontSize * 1.3 * PT_MM;
  const nameLines = nameCol ? wrapText(row.name, chars(width, design.table.fontSize)).length : 1;
  const descLines = nameCol && design.table.showDescription && row.description
    ? wrapText(row.description, chars(width, design.table.fontSize * 0.92)).length : 0;
  return design.table.padding * 2 + Math.max(1, nameLines + descLines) * lh + 1.4;
}

const tableHeadHeight = (design: QuoteTemplateDesign): number =>
  design.table.fontSize * 1.3 * PT_MM + design.table.padding * 2 + 2;

function totalsHeight(doc: QuoteDocument, design: QuoteTemplateDesign): number {
  if (!design.totals.enabled) return 0;
  const rows = 2 + doc.slabs.length + (design.totals.showTotalQty ? 1 : 0)
    + (design.totals.showAmountInWords ? 1 : 0) + (design.totals.showDiscount && doc.discount > 0 ? 1 : 0)
    + (doc.txDiscount > 0 ? 1 : 0) + (doc.shippingBase > 0 ? 1 : 0) + (doc.shippingGst > 0 ? 1 : 0) + (doc.roundOff !== 0 ? 1 : 0);
  return 5 + rows * 5.2;
}

function partyHeight(doc: QuoteDocument, design: QuoteTemplateDesign, width: number): number {
  const p = design.parties;
  const addrLines = String(doc.billingAddress || "").split("\n").map((l) => l.trim()).filter(Boolean).length;
  const bill = p.showBillTo && doc.billTo.length ? (doc.billTo.length + addrLines) * 4 + 6 : 0;
  const ship = p.showShipTo && doc.shipTo && p.fields.address ? 4 * 4 + 6 : 0;
  const meta = doc.meta.length ? Math.ceil(doc.meta.length / 2) * 4 + 4 : 0;
  return Math.max(bill, ship, meta, 12);
}

function sectionLines(sec: TemplateSection, width: number, fallbackLabel: string): { label: string; lines: string[] } | null {
  if (!sec.enabled) return null;
  const label = sec.label || fallbackLabel;
  const lines = wrapText(sec.text, chars(width - 2, sec.fontSize));
  if (!lines.length && !sec.imageUrl && !sec.name) return null;
  return { label, lines };
}

export function planPages(doc: QuoteDocument, design: QuoteTemplateDesign): PagePlan {
  const size = pageSize(design);
  const tableWidth = size.w - inchToMm(design.paper.marginLeft) - inchToMm(design.paper.marginRight);
  const cols = visibleColumns(design);
  const pages: RenderPage[] = [];
  let pageIndex = 0;
  let page: RenderPage = {
    index: 0, rows: [], showBrand: true, showParties: true, showContinuation: false, showTotals: false, extras: [],
  };
  pages.push(page);
  let used = brandHeight(design) + 9 + partyHeight(doc, design, tableWidth);
  const tableTopMm = bodyBox(design, 0).top + used;
  if (cols.length) used += tableHeadHeight(design);

  const newPage = (withTable: boolean) => {
    pageIndex += 1;
    page = {
      index: pageIndex, rows: [], showBrand: false, showParties: false,
      showContinuation: true, showTotals: false, extras: [],
    };
    pages.push(page);
    used = 7;
    if (withTable) used += tableHeadHeight(design);
  };

  // One page unless the table really is long: spill only past the threshold.
  const spill = doc.rows.length > Math.max(1, design.table.singlePageMaxItems);
  for (const row of doc.rows) {
    const h = rowHeight(row, design, tableWidth);
    if (spill && used + h > bodyBox(design, pageIndex).height && page.rows.length > 0) newPage(true);
    // A FIRST row that cannot fit the refined budget (the party block is an
    // estimate) starts page 1 instead of printing an item-less sheet whose
    // header alone overflows.
    if (!page.rows.length && pageIndex === 0 && used + h > bodyBox(design, pageIndex).height) {
      page.showBrand = false; page.showParties = false; page.showContinuation = true;
      used = 7 + tableHeadHeight(design);
    }
    page.rows.push(row);
    used += h;
  }

  if (design.totals.enabled) {
    const h = totalsHeight(doc, design);
    if (spill && used + h > bodyBox(design, pageIndex).height && used > 10) newPage(false);
    page.showTotals = true;
    used += h;
  }

  const addText = (key: "notes" | "bank" | "terms", sec: TemplateSection, fallback: string, override?: string) => {
    const text = String(override ?? "").trim();
    const effective: TemplateSection = text ? { ...sec, enabled: true, text } : sec;
    const parsed = sectionLines(effective, tableWidth, fallback);
    if (!parsed) return;
    const lh = effective.fontSize * 1.35 * PT_MM;
    const queue = [...parsed.lines];
    let first = true;
    while (queue.length) {
      const list: string[] = [];
      while (queue.length && used + 5 + (list.length + 1) * lh <= bodyBox(design, pageIndex).height) {
        list.push(queue.shift()!);
      }
      if (!list.length) { newPage(spill); continue; }
      page.extras.push({ key, label: parsed.label, lines: list, first, signature: false, section: effective });
      used += 5 + list.length * lh;
      first = false;
      if (queue.length) newPage(spill);
    }
  };

  addText("notes", design.other.notes, "Notes", doc.notesOverride);
  addText("bank", design.other.bank, "Bank Details");
  addText("terms", design.other.terms, "Terms & Conditions", doc.termsOverride);

  const sig = design.other.signature;
  if (sig.enabled) {
    const sigH = 24 + (sig.imageUrl ? 10 * sig.imageScale : 0);
    if (spill && used + sigH > bodyBox(design, pageIndex).height) newPage(false);
    page.extras.push({ key: "signature", label: sig.label || "For", lines: [], first: true, signature: true, section: sig });
    used += sigH;
  }

  return { pages, size, tableWidth, tableTopMm };
}