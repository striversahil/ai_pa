// core-quote/render-css.ts — one stylesheet for preview and print. Print uses
// explicit mm-sized sheets (never browser auto-pagination), so page breaks and
// page numbers are identical to the on-screen preview.
import type { QuoteTemplateDesign } from "./types";
import { FONT_STACKS } from "./template";
import { bodyBox, inchToMm, pageSize } from "./paginate";

export function renderCss(design: QuoteTemplateDesign): string {
  const size = pageSize(design);
  const stack = FONT_STACKS[design.type.fontFamily] || FONT_STACKS.Arial;
  const d = design;
  const ml = inchToMm(d.paper.marginLeft);
  const mr = inchToMm(d.paper.marginRight);
  const mt = inchToMm(d.paper.marginTop);
  const mb = inchToMm(d.paper.marginBottom);
  return `
@page { size: ${size.w}mm ${size.h}mm; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #e8edf3; color: ${d.type.textColor}; }
body { font-family: ${stack}; font-size: ${d.type.fontSize}pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet { position: relative; width: ${size.w}mm; height: ${size.h}mm; margin: 0 auto 9mm; background: ${d.type.pageBackground}; overflow: hidden; box-shadow: 0 10px 30px rgba(15,23,42,.18); }
.sheet:last-child { margin-bottom: 0; }
.watermark { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 52pt; font-weight: 700; letter-spacing: 2mm; color: ${d.type.accentColor}; transform: rotate(-28deg); pointer-events: none; white-space: nowrap; z-index: 0; }
.band { position: absolute; left: ${ml}mm; right: ${mr}mm; overflow: hidden; z-index: 1; }
.band-header { top: ${mt}mm; }
.band-footer { bottom: ${mb}mm; }
.band-img { position: absolute; inset: 0; width: 100%; height: 100%; }
.band-content { position: relative; z-index: 1; padding: 2mm 3mm; height: 100%; overflow: hidden; }
.body { position: absolute; left: ${ml}mm; right: ${mr}mm; overflow: hidden; z-index: 2; }
.brand { display: flex; flex-wrap: wrap; align-items: flex-start; column-gap: 4mm; row-gap: 1.5mm; margin-bottom: 3mm; min-width: 0; }
.brand-left, .brand-right { flex-wrap: nowrap; }
.brand-top, .brand-bottom { flex-direction: column; align-items: flex-start; }
.brand-bottom { flex-direction: column-reverse; }
.brand-logo { width: auto; max-width: 100%; object-fit: contain; flex: 0 0 auto; }
.brand-text { flex: 1 1 40mm; min-width: 0; overflow-wrap: anywhere; }
.brand-top .brand-text, .brand-bottom .brand-text { flex: 0 1 auto; width: 100%; }
.brand-name { font-weight: 700; line-height: 1.1; margin-bottom: 1.4mm; letter-spacing: .2pt; }
.brand-addr, .brand-contact { font-size: 7.4pt; line-height: 1.45; color: #475569; }
.brand-contact { margin-top: .8mm; }
.doc-head { display: flex; justify-content: flex-end; margin: 1mm 0 2mm; }
.doc-title { font-size: 19pt; font-weight: 800; letter-spacing: .8pt; }
.doc-sub { margin-top: 1mm; font-size: 8.4pt; color: #475569; max-width: 110mm; line-height: 1.4; white-space: pre-wrap; }
.parties { display: flex; align-items: flex-start; gap: 7mm; margin: 0 0 3mm; }
.party { flex: 0 1 42%; min-width: 0; }
.party-label { font-size: 7pt; font-weight: 700; color: ${d.type.accentColor}; text-transform: uppercase; letter-spacing: .5pt; margin-bottom: 1mm; }
.party-name { font-weight: 700; font-size: 8.6pt; line-height: 1.35; white-space: pre-wrap; }
.party-line { font-size: 7.6pt; line-height: 1.45; color: #475569; }
.meta { margin-left: auto; flex: 0 0 58mm; font-size: 7.3pt; }
.meta-row { display: flex; justify-content: space-between; gap: 3mm; border-bottom: .2mm solid #E2E8F0; padding: .55mm 0; }
.meta-row span { color: #64748B; } .meta-row b { font-weight: 600; text-align: right; }
.continuation { display: flex; justify-content: space-between; align-items: baseline; font-size: 9pt; font-weight: 700; color: ${d.type.accentColor}; margin-bottom: 2mm; }
.continuation span { font-size: 7.5pt; color: #64748B; font-weight: 500; }
table.items { border-collapse: collapse; table-layout: fixed; margin-top: 1mm; }
table.items th, table.items td { border: .2mm solid ${d.table.borderColor}; padding: ${d.table.padding}mm 1.2mm; vertical-align: top; text-align: left; overflow-wrap: anywhere; word-break: break-word; }
table.items th { overflow-wrap: anywhere; }
table.items .nw { white-space: nowrap; }
table.items th { font-weight: 700; font-size: ${Math.max(6.5, d.table.fontSize - .6)}pt; line-height: 1.25; }
table.items tr:nth-child(even) td { background: ${d.table.zebra ? "#F8FAFC" : "transparent"}; }
table.items td.num { text-align: right; white-space: nowrap; }
table.items th:last-child, table.items td:last-child { text-align: right; }
.item-name { font-weight: 600; }
.item-desc { font-weight: 400; color: #64748B; font-size: .86em; margin-top: .6mm; line-height: 1.35; }
.unit { color: #64748B; font-size: .85em; }
.tiny { color: #64748B; font-size: .78em; margin-top: .4mm; }
.totals { display: flex; justify-content: space-between; align-items: flex-end; gap: 6mm; margin-top: 4mm; page-break-inside: avoid; }
.totals-note { flex: 1 1 auto; font-size: 7.2pt; line-height: 1.5; color: #475569; }
.totals-note .words { margin-top: 1mm; max-width: 90mm; }
.total-table { flex: 0 0 70mm; border-collapse: collapse; font-size: 8pt; }
.total-table td { padding: 1.2mm 1.5mm; border-bottom: .2mm solid #E2E8F0; }
.total-table td:last-child { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.total-table .tax-head { font-size: 6.8pt; color: #64748B; text-transform: uppercase; letter-spacing: .4pt; }
.total-table .muted { color: #94A3B8; font-size: .82em; }
.total-table tr.grand td { border-top: .5mm solid ${d.type.accentColor}; border-bottom: none; font-size: 10pt; font-weight: 800; color: ${d.type.accentColor}; padding-top: 2mm; }
.extra { margin-top: 4mm; page-break-inside: avoid; }
.extra-title { font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: .5pt; color: ${d.type.accentColor}; margin-bottom: 1mm; }
.extra-text { line-height: 1.45; color: #334155; white-space: pre-wrap; }
.signature { margin-left: auto; width: 62mm; text-align: center; margin-top: 6mm; }
.sig-label { font-size: 7.5pt; color: #475569; text-align: left; }
.sig-space { height: 16mm; border-bottom: .2mm solid #94A3B8; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 1mm; }
.sig-img { width: auto; object-fit: contain; }
.sig-name { font-size: 7.5pt; font-weight: 600; margin-top: 1.2mm; }
.total-table tr.discount td { color: #64748B; }
.charge-icon { font-size: 1.55em; line-height: 1; display: inline-block; }
table.items tr.charge-row td { background: #FFFBEB !important; }
table.items tr.section-row td { background: #F1F5F9 !important; font-weight: 700; }
.section-row .item-desc { font-weight: 400; }
table.items th.num { text-align: right; }
.extra-row { display: flex; align-items: flex-start; gap: 6mm; margin-top: 4mm; page-break-inside: avoid; }
.extra-row .extra { margin-top: 0; flex: 1 1 auto; min-width: 0; }
.qr { flex: 0 0 auto; text-align: center; margin-top: 4mm; page-break-inside: avoid; }
.qr-row { margin-left: auto; width: max-content; }
.extra-row .qr { margin-top: 0; }
.qr-img { display: block; object-fit: contain; margin: 0 auto 1mm; }
.qr-cap { font-size: 6.8pt; line-height: 1.35; color: #475569; white-space: pre-line; }
.page-no { position: absolute; right: ${mr}mm; bottom: ${Math.max(0, mb - 2)}mm; font-size: 6.8pt; color: #64748B; z-index: 3; }
@media print {
  html, body { background: #fff; }
  body { margin: 0; }
  .sheet { margin: 0; box-shadow: none; break-after: page; page-break-after: always; }
  .sheet:last-child { break-after: auto; page-break-after: auto; }
}
`;
}

/** Inline per-sheet geometry used by renderSheet (kept here so the body box
 *  exported by paginate.ts remains the only source of page math). */
export function sheetStyle(design: QuoteTemplateDesign, page: number): string {
  const box = bodyBox(design, page);
  return `--body-top:${box.top}mm;--body-height:${box.height}mm;`;
}