// core-quote/render-parts.ts — HTML fragment builders shared by the preview,
// the quote drawer and the print window. Every fragment reads TextStyles so a
// block's face/size/colour can never drift between the three surfaces.
import type { QuoteTemplate, QuoteTemplateDesign, TemplateBand } from "./types";
import type { QuoteDocColumn, QuoteDocument } from "./document";
import type { ExtraChunk, RenderPage } from "./paginate";
import { curOf, escapeHtml } from "./render-html";
import { addressLines, brandHtml, brandedHtml, cellHtml, colAlign, colId, isNumericColumn, textStyleCss } from "./render-blocks";
import { bodyBox } from "./paginate";

export { escapeHtml } from "./render-html";
export { cellHtml, isNumericColumn, brandedHtml, textStyleCss, colId, colAlign } from "./render-blocks";

function bandHtml(band: TemplateBand, side: "header" | "footer", doc: QuoteDocument, tpl: QuoteTemplate, page: number): string {
  if (!band.enabled || (band.firstPageOnly && page > 0)) return "";
  const image = band.imageUrl
    ? `<img class="band-img" src="${escapeHtml(band.imageUrl)}" alt="" style="object-fit:${band.fit === "repeat" ? "cover" : band.fit};object-position:${band.placement === "left" ? "left center" : band.placement === "right" ? "right center" : band.placement === "top" ? "center top" : "center center"}" />`
    : "";
  const html = band.html ? `<div class="band-content">${brandedHtml(band.html, tpl, doc)}</div>` : "";
  return `<div class="band band-${side}" style="height:${band.height}mm;background:${band.backgroundColor}">${image}${html}</div>`;
}

function totalsHtml(doc: QuoteDocument, tpl: QuoteTemplate): string {
  const t = tpl.design.totals;
  if (!t.enabled) return "";
  const n = (v: number) => curOf(v, doc, t.currencyBefore);
  const taxRows = doc.slabs.map((s) => `<tr><td>GST @ ${s.pct}% <span class="muted">(on ${n(s.taxable)})</span></td><td>${n(s.gst)}</td></tr>`).join("")
    + (doc.shippingGst > 0
      ? `<tr><td>Packaging &amp; Forwarding GST @ ${doc.shippingGstPct}% <span class="muted">(on ${n(doc.shippingBase)})</span></td><td>${n(doc.shippingGst)}</td></tr>`
      : "");
  const discount = t.showDiscount && doc.discount > 0
    ? `<tr class="discount"><td>${escapeHtml(t.discountLabel || "Discount")}</td><td>− ${n(doc.discount)}</td></tr>`
    : "";
  const txDiscount = doc.txDiscount > 0
    ? `<tr class="discount"><td>Transaction discount</td><td>− ${n(doc.txDiscount)}</td></tr>`
    : "";
  const packaging = doc.shippingBase > 0
    ? `<tr><td>Packaging &amp; Forwarding</td><td>${n(doc.shippingBase)}</td></tr>`
    : "";
  const roundOff = doc.roundOff !== 0
    ? `<tr class="discount"><td>Round off</td><td>${doc.roundOff < 0 ? "−" : "+"} ${n(Math.abs(doc.roundOff))}</td></tr>`
    : "";
  const style = textStyleCss(tpl.design.textStyles.totals, tpl.design);
  return `<div class="totals" style="${style}"><div class="totals-note">` +
    (t.showTotalQty ? `<div>Total Qty: <b>${doc.totalQty.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</b></div>` : "") +
    (t.showAmountInWords ? `<div class="words"><b>Amount in words:</b> ${escapeHtml(doc.amountInWords)}</div>` : "") +
    `</div><table class="total-table" style="font-size:${tpl.design.textStyles.totals.size}pt;text-align:${tpl.design.textStyles.totals.align || "left"}"><tbody>${discount}<tr><td>${escapeHtml(t.labels.subTotal)}</td><td>${n(doc.preDiscountSubTotal)}</td></tr>${txDiscount}${packaging}` +
    (doc.slabs.length || doc.shippingGst > 0 ? `<tr><td colspan="2" class="tax-head">${escapeHtml(t.labels.taxDetails)}</td></tr>${taxRows}` : "") +
    `${roundOff}<tr class="grand"><td>${escapeHtml(t.labels.total)}</td><td>${n(doc.total)}</td></tr></tbody></table></div>`;
}

function extraHtml(block: ExtraChunk, tpl: QuoteTemplate): string {
  if (block.signature) {
    const s = block.section;
    const img = s.imageUrl ? `<img class="sig-img" src="${escapeHtml(s.imageUrl)}" alt="" style="height:${8 * s.imageScale}mm" />` : "";
    return `<div class="extra signature"><div class="sig-label">${escapeHtml(s.label || "For")}</div><div class="sig-space">${img}</div>${s.showName && s.name ? `<div class="sig-name">${escapeHtml(s.name)}</div>` : ""}</div>`;
  }
  const title = block.first ? block.label : `${block.label} (continued)`;
  const head = textStyleCss(tpl.design.textStyles.section, tpl.design);
  return `<div class="extra"><div class="extra-title" style="${head}">${escapeHtml(title)}</div><div class="extra-text" style="font-size:${block.section.fontSize}pt">${block.lines.map((l) => escapeHtml(l) || "&nbsp;").join("<br>")}</div></div>`;
}

/** Pay-online QR (UPI, or any bank QR the sales head uploads) printed beside
 *  the bank block so a client can scan instead of typing account details. */
function qrHtml(doc: QuoteDocument, tpl: QuoteTemplate, row = false): string {
  const qr = tpl.design.paymentQr;
  if (!qr || !qr.enabled || !qr.imageUrl) return "";
  const caption = (qr.caption || "Scan to pay").split("\n").filter(Boolean)
    .concat(doc.total > 0 ? [`Total ${curOf(doc.total, doc, tpl.design.totals.currencyBefore)}`] : [])
    .map(escapeHtml).join("<br>");
  return `<div class="qr${row ? " qr-row" : ""}"><img class="qr-img" src="${escapeHtml(qr.imageUrl)}" alt="" style="width:${qr.size}mm;height:${qr.size}mm" /><div class="qr-cap">${caption}</div></div>`;
}

function partiesHtml(doc: QuoteDocument, design: QuoteTemplateDesign): string {
  const p = design.parties;
  const style = textStyleCss(design.textStyles.parties, design);
  const blocks: string[] = [];
  if (p.showBillTo && doc.billTo.length) {
    const lines = [doc.billTo[0]];
    if (p.fields.contact && doc.billTo[1]) lines.push(doc.billTo[1]);
    if (p.fields.phone && doc.billTo[2]) lines.push(doc.billTo[2]);
    if (p.fields.email && doc.billTo[3]) lines.push(doc.billTo[3]);
    const body = lines.filter(Boolean).map((l, i) => `<div class="${i === 0 ? "party-name" : "party-line"}">${escapeHtml(l)}</div>`).join("");
    const addr = String(doc.billingAddress || "").split("\n").map((l) => l.trim()).filter(Boolean)
      .map((l) => `<div class="party-line">${escapeHtml(l)}</div>`).join("");
    blocks.push(`<div class="party"><div class="party-label">${escapeHtml(p.billToLabel || "Bill To")}</div>${body}${addr}</div>`);
  }
  if (p.showShipTo && doc.shipTo && p.fields.address) {
    blocks.push(`<div class="party"><div class="party-label">${escapeHtml(p.shipToLabel || "Ship To")}</div><div class="party-name">${escapeHtml(doc.shipTo)}</div></div>`);
  }
  const meta = metaHtml(doc, design);
  if (!blocks.length) return meta;
  return `<div class="parties" style="${style}">${blocks.join("")}${meta}</div>`;
}

function metaHtml(doc: QuoteDocument, design: QuoteTemplateDesign): string {
  if (!doc.meta.length) return "";
  const style = textStyleCss(design.textStyles.meta, design);
  const rows = doc.meta.map((m) => `<div class="meta-row"><span>${escapeHtml(m.label)}</span><b>${escapeHtml(m.value)}</b></div>`).join("");
  return `<div class="meta" style="${style}">${rows}</div>`;
}

function tableHtml(page: RenderPage, doc: QuoteDocument, tpl: QuoteTemplate, width: number): string {
  const cols = doc.tableColumns;
  if (!cols.length) return "";
  const sum = cols.reduce((s, c) => s + c.width, 0) || 1;
  const label = (c: QuoteDocColumn) => escapeHtml(c.label) || "&nbsp;";
  const colgroup = cols.map((c) => `<col style="width:${(c.width / sum) * 100}%" />`).join("");
  const head = cols.map((c) => `<th data-col="${escapeHtml(colId(c))}" class="${isNumericColumn(c) ? "num" : ""}" style="text-align:${colAlign(c)}">${label(c)}</th>`).join("");
  const rows = page.rows.map((r) => {
    if (r.section) {
      const desc = tpl.design.table.showDescription && r.description ? `<div class="item-desc">${escapeHtml(r.description)}</div>` : "";
      return `<tr class="section-row"><td colspan="${cols.length}"><div class="item-name">${escapeHtml(r.name)}</div>${desc}</td></tr>`;
    }
    return `<tr>${cols.map((c) => cellHtml(c, r, tpl, doc)).join("")}</tr>`;
  }).join("");
  return `<table class="items" style="width:${width}mm;font-size:${tpl.design.table.fontSize}pt;border-color:${tpl.design.table.borderColor}">` +
    `<colgroup>${colgroup}</colgroup><thead><tr style="background:${tpl.design.table.headerFill};color:${tpl.design.table.headerText}">${head}</tr></thead><tbody>${rows}</tbody></table>`;
}
export function renderSheet(page: RenderPage, doc: QuoteDocument, tpl: QuoteTemplate, totalPages: number, tableWidth: number): string {
  const d = tpl.design;
  const bandParts = bandHtml(d.header, "header", doc, tpl, page.index) + bandHtml(d.footer, "footer", doc, tpl, page.index);
  const cont = page.showContinuation ? `<div class="continuation">${escapeHtml(doc.title)} <span>${escapeHtml(doc.quoteNo)}</span></div>` : "";
  const brand = page.showBrand ? brandHtml(tpl, addressLines(tpl)) : "";
  const sub = [doc.subject, doc.description].filter(Boolean).map((s) => `<div class="doc-sub">${escapeHtml(s)}</div>`).join("");
  const head = page.index === 0 ? `<div class="doc-head"><div><div class="doc-title" style="color:${d.type.accentColor}${textStyleCss(d.textStyles.title, d)};">${escapeHtml(doc.title)}</div>${sub}</div></div>` : "";
  const parties = page.showParties ? partiesHtml(doc, d) : "";
  const table = page.rows.length ? tableHtml(page, doc, tpl, tableWidth) : "";
  const totals = page.showTotals ? totalsHtml(doc, tpl) : "";
  // The QR shares the bank block's row; without a bank block it still prints
  // on its own, after the text sections.
  const bankAt = page.extras.findIndex((b) => b.key === "bank");
  const extras = page.extras.map((b, i) => (i === bankAt ? `<div class="extra-row">${extraHtml(b, tpl)}${qrHtml(doc, tpl)}</div>` : extraHtml(b, tpl))).join("") + (bankAt >= 0 ? "" : qrHtml(doc, tpl, true));
  const watermark = d.watermark.enabled && d.watermark.text ? `<div class="watermark" style="opacity:${d.watermark.opacity}">${escapeHtml(d.watermark.text)}</div>` : "";
  const pageNo = d.footer.pageNumbers && d.footer.enabled && (!d.footer.firstPageOnly || page.index === 0) ? `<div class="page-no">Page ${page.index + 1} of ${totalPages}</div>` : "";
  const box = bodyBox(d, page.index);
  return `<section class="sheet" data-page="${page.index}">${watermark}${bandParts}${pageNo}<div class="body" style="top:${box.top}mm;height:${box.height}mm">${brand}${head}${cont}${parties}${table}${totals}${extras}</div></section>`;
}
