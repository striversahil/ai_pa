// core-quote/render.ts — the single HTML entry point for the quotation document.
// The builder preview, the quote drawer and the print window all call this;
// no component is allowed to assemble its own quotation markup.
import type { QuoteTemplate } from "./types";
import type { QuoteDocument } from "./document";
import { escapeHtml, renderSheet } from "./render-parts";
import { renderCss } from "./render-css";
import { planPages } from "./paginate";

export interface RenderOptions {
  /** 0-based page to render. Omit for every page (print + drawer). */
  page?: number;
  baseHref?: string;
  print?: boolean;
}

export interface RenderedQuote {
  html: string;
  pageCount: number;
  page: number;
  widthMm: number;
  heightMm: number;
  /** Distance from the top of the sheet to the items table's header row (mm),
   *  used by the builder to lay its column-drag grips over the preview. */
  tableTopMm: number;
}

const normBase = (raw: string): string => {
  const s = String(raw || "").trim();
  if (!s) return "";
  return s.endsWith("/") ? s : `${s}/`;
};

export function renderQuoteHtml(doc: QuoteDocument, tpl: QuoteTemplate, opts: RenderOptions = {}): RenderedQuote {
  const plan = planPages(doc, tpl.design);
  const total = plan.pages.length;
  const page = Math.min(Math.max(0, opts.page ?? 0), Math.max(0, total - 1));
  const list = opts.page === undefined ? plan.pages : [plan.pages[page]];
  const sheets = list.map((p) => renderSheet(p, doc, tpl, total, plan.tableWidth)).join("");
  const single = opts.page !== undefined;
  const extraCss = single ? ".sheet{margin-bottom:0!important}html,body{overflow:hidden}" : "";
  const base = normBase(opts.baseHref || "");
  const html = [
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">",
    `<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">`,
    `<title>${escapeHtml(doc.fileName.replace(/\.pdf$/i, ""))}</title>`,
    base ? `<base href="${escapeHtml(base)}">` : "",
    `<style>${renderCss(tpl.design)}${extraCss}</style></head><body>${sheets}</body></html>`,
  ].join("");
  return { html, pageCount: total, page, widthMm: plan.size.w, heightMm: plan.size.h, tableTopMm: plan.tableTopMm };
}

/** Convenience for a single preview page; the drawer/print use no `page`. */
export function renderQuotePage(doc: QuoteDocument, tpl: QuoteTemplate, page: number, baseHref = ""): string {
  return renderQuoteHtml(doc, tpl, { page, baseHref }).html;
}