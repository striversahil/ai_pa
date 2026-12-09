// core-quote/render-parts.ts — one HTML fragment builder for the quotation
// document. Used by the builder preview, the quote drawer and the print window.
import type { QuoteTemplate, QuoteTemplateDesign, TemplateBand, TemplateSection } from "./types";
import type { QuoteDocColumn, QuoteDocRow, QuoteDocument } from "./document";
import { bodyBox } from "./paginate";
import { FONT_STACKS } from "./template";
import type { ExtraChunk, RenderPage } from "./paginate";

export const escapeHtml = (v: unknown): string => String(v ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const money = (n: number): string => (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cur = (n: number, before: boolean): string => (before ? `\u20b9 ${money(n)}` : `${money(n)} \u20b9`);

export function fillTokens(raw: string, doc: QuoteDocument, tpl: QuoteTemplate): string {
  const b = tpl.design.brand;
  const values: Record<string, string> = {
    company_name: b.companyName, gstin: b.gstin, address: b.address.replace(/\n/g, " "), phone: b.phone,
    email: b.email, website: b.website, quote_no: doc.quoteNo, quote_date: doc.quoteDate || "",
    valid_till: doc.validTill || "", client_name: doc.billTo[0] || "", total: cur(doc.total, true),
    salesperson: doc.salesperson || "",
  };
  const safe = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, escapeHtml(v)]));
  // `raw` is sanitized letterhead HTML (template.ts#sanitizeRichHtml), so its
  // allowed tags must survive; only token VALUES are escaped above.
  return raw.replace(/\{([a-z_]+)\}/g, (m, k: string) => safe[k] ?? m);
}

export function addressLines(tpl: QuoteTemplate): string[] {
  const b = tpl.design.brand;
  if (!b.fields.address) return [];
  const fmt = b.addressFormat || "{address}";
  const values: Record<string, string> = {
    company_name: b.companyName, address: b.address.replace(/\n/g, " "), gstin: b.gstin,
    phone: b.phone, email: b.email, website: b.website,
  };
  return fmt.split("\n").map((line) => line.replace(/\{([a-z_]+)\}/g, (m, k: string) => values[k] ?? m).trim())
    .filter((line) => line && !/^[A-Za-z ]+:?$/.test(line)).slice(0, 8);
}

function brandHtml(tpl: QuoteTemplate): string {
  const b = tpl.design.brand;
  const logo = b.showLogo && b.logoUrl ? `<img class="brand-logo" src="${escapeHtml(b.logoUrl)}" alt="" style="height:${13 * b.logoScale}mm" />` : "";
  const face = FONT_STACKS[b.nameFamily] ? `font-family:${FONT_STACKS[b.nameFamily]};` : "";
  const name = b.fields.name
    ? `<div class="brand-name" style="${face}color:${b.nameColor};font-size:${b.nameSize}pt">${escapeHtml(b.companyName)}</div>`
    : "";
  const addr = addressLines(tpl).map((l) => `<div>${escapeHtml(l)}</div>`).join("");
  const contact: string[] = [];
  if (b.fields.phone && b.phone) contact.push(b.phone);
  if (b.fields.email && b.email) contact.push(b.email);
  if (b.fields.website && b.website) contact.push(b.website);
  if (b.fields.gstin && b.gstin && !addr.includes(escapeHtml(b.gstin))) contact.push(`GSTIN: ${b.gstin}`);
  const contactHtml = contact.length ? `<div class="brand-contact">${contact.map(escapeHtml).join(" &nbsp;·&nbsp; ")}</div>` : "";
  if (!logo && !name && !addr && !contactHtml) return "";
  // The alignment moves the whole text block (name + address + contact) so a
  // centred or right-aligned letterhead never leaves stray left-aligned lines.
  return `<div class="brand">${logo}<div class="brand-text" style="text-align:${b.nameAlign}">${name}${addr ? `<div class="brand-addr">${addr}</div>` : ""}${contactHtml}</div></div>`;
}

function bandHtml(band: TemplateBand, side: "header" | "footer", doc: QuoteDocument, tpl: QuoteTemplate, page: number): string {
  if (!band.enabled || (band.firstPageOnly && page > 0)) return "";
  const image = band.imageUrl
    ? `<img class="band-img" src="${escapeHtml(band.imageUrl)}" alt="" style="object-fit:${band.fit === "repeat" ? "cover" : band.fit};object-position:${band.placement === "left" ? "left center" : band.placement === "right" ? "right center" : band.placement === "top" ? "center top" : "center center"}" />`
    : "";
  const html = band.html ? `<div class="band-content">${fillTokens(band.html, doc, tpl)}</div>` : "";
  return `<div class="band band-${side}" style="height:${band.height}mm;background:${band.backgroundColor}">${image}${html}</div>`;
}

function metaHtml(doc: QuoteDocument): string {
  if (!doc.meta.length) return "";
  return `<div class="meta">${doc.meta.map((m) => `<div class="meta-row"><span>${escapeHtml(m.label)}</span><b>${escapeHtml(m.value)}</b></div>`).join("")}</div>`;
}

function partiesHtml(doc: QuoteDocument, design: QuoteTemplateDesign): string {
  const p = design.parties;
  const blocks: string[] = [];
  if (p.showBillTo && doc.billTo.length) {
    const lines = [doc.billTo[0]];
    if (p.fields.contact && doc.billTo[1]) lines.push(doc.billTo[1]);
    if (p.fields.phone && doc.billTo[2]) lines.push(doc.billTo[2]);
    if (p.fields.email && doc.billTo[3]) lines.push(doc.billTo[3]);
    blocks.push(`<div class="party"><div class="party-label">${escapeHtml(p.billToLabel || "Bill To")}</div>${lines.filter(Boolean).map((l, i) => `<div class="${i === 0 ? "party-name" : "party-line"}">${escapeHtml(l)}</div>`).join("")}</div>`);
  }
  if (p.showShipTo && doc.shipTo && p.fields.address) {
    blocks.push(`<div class="party"><div class="party-label">${escapeHtml(p.shipToLabel || "Ship To")}</div><div class="party-name">${escapeHtml(doc.shipTo)}</div></div>`);
  }
  return blocks.length ? `<div class="parties">${blocks.join("")}${metaHtml(doc)}</div>` : metaHtml(doc);
}

/** One table cell: a bound line value, a computed value or an empty free-text
 *  column (the renderer prints no placeholder). Shared by the header so a
 *  column's alignment always matches its body cells. */
export function cellHtml(col: QuoteDocColumn, row: QuoteDocRow, tpl: QuoteTemplate): string {
  const before = tpl.design.totals.currencyBefore;
  if (col.compute === "discountPct") return `<td class="num">${row.discountPct ? `${row.discountPct}%` : "\u2014"}</td>`;
  if (col.compute === "discountAmount") return `<td class="num">${row.discount ? cur(row.discount, before) : "\u2014"}</td>`;
  if (col.compute === "gross") return `<td class="num">${row.discount ? cur(row.gross, before) : "\u2014"}</td>`;
  if (col.key === "no") return `<td class="num">${row.no}</td>`;
  if (col.key === "name") {
    const desc = tpl.design.table.showDescription && row.description ? `<div class="item-desc">${escapeHtml(row.description)}</div>` : "";
    return `<td class="item-name">${escapeHtml(row.name)}${desc}</td>`;
  }
  if (col.key === "qty") return `<td class="num">${row.qty.toFixed(tpl.design.table.qtyDecimals)}${tpl.design.table.showUnit && row.unit ? ` <span class="unit">${escapeHtml(row.unit)}</span>` : ""}</td>`;
  if (col.key === "rate") return `<td class="num">${cur(row.rate, before)}</td>`;
  if (col.key === "gst") return `<td class="num">${row.gstPct}%<div class="tiny">${cur(row.gstAmount, before)}</div></td>`;
  if (col.key === "amount") return `<td class="num">${cur(row.amount, before)}</td>`;
  return "<td></td>";
}

export const isNumericColumn = (col: QuoteDocColumn): boolean =>
  !!col.compute || ["no", "qty", "rate", "gst", "amount"].includes(col.key);

function tableHtml(page: RenderPage, doc: QuoteDocument, tpl: QuoteTemplate, width: number): string {
  const cols = doc.tableColumns;
  if (!cols.length) return "";
  const sum = cols.reduce((s, c) => s + c.width, 0) || 1;
  const label = (c: QuoteDocColumn) => escapeHtml(c.label) || "&nbsp;";
  const colgroup = cols.map((c) => `<col style="width:${(c.width / sum) * 100}%" />`).join("");
  const head = cols.map((c, i) => `<th data-col="${escapeHtml(c.key || c.compute || `custom-${i}`)}" class="${isNumericColumn(c) ? "num" : ""}">${label(c)}</th>`).join("");
  const rows = page.rows.map((r) => `<tr>${cols.map((c) => cellHtml(c, r, tpl)).join("")}</tr>`).join("");
  return `<table class="items" style="width:${width}mm;font-size:${tpl.design.table.fontSize}pt;border-color:${tpl.design.table.borderColor}">` +
    `<colgroup>${colgroup}</colgroup><thead><tr style="background:${tpl.design.table.headerFill};color:${tpl.design.table.headerText}">${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

function totalsHtml(doc: QuoteDocument, tpl: QuoteTemplate): string {
  const t = tpl.design.totals;
  if (!t.enabled) return "";
  const before = t.currencyBefore;
  const taxRows = doc.slabs.map((s) => `<tr><td>GST @ ${s.pct}% <span class="muted">(on ${cur(s.taxable, before)})</span></td><td>${cur(s.gst, before)}</td></tr>`).join("");
  const discount = t.showDiscount && doc.discount > 0
    ? `<tr class="discount"><td>${escapeHtml(t.discountLabel || "Discount")}</td><td>− ${cur(doc.discount, before)}</td></tr>`
    : "";
  return `<div class="totals"><div class="totals-note">` +
    (t.showTotalQty ? `<div>Total Qty: <b>${doc.totalQty.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</b></div>` : "") +
    (t.showAmountInWords ? `<div class="words"><b>Amount in words:</b> ${escapeHtml(doc.amountInWords)}</div>` : "") +
    `</div><table class="total-table"><tbody>${discount}<tr><td>${escapeHtml(t.labels.subTotal)}</td><td>${cur(doc.subTotal, before)}</td></tr>` +
    (doc.slabs.length ? `<tr><td colspan="2" class="tax-head">${escapeHtml(t.labels.taxDetails)}</td></tr>${taxRows}` : "") +
    `<tr class="grand"><td>${escapeHtml(t.labels.total)}</td><td>${cur(doc.total, before)}</td></tr></tbody></table></div>`;
}

function extraHtml(block: ExtraChunk): string {
  if (block.signature) {
    const s = block.section;
    const img = s.imageUrl ? `<img class="sig-img" src="${escapeHtml(s.imageUrl)}" alt="" style="height:${8 * s.imageScale}mm" />` : "";
    return `<div class="extra signature"><div class="sig-label">${escapeHtml(s.label || "For")}</div><div class="sig-space">${img}</div>${s.showName && s.name ? `<div class="sig-name">${escapeHtml(s.name)}</div>` : ""}</div>`;
  }
  const title = block.first ? block.label : `${block.label} (continued)`;
  return `<div class="extra"><div class="extra-title">${escapeHtml(title)}</div><div class="extra-text" style="font-size:${block.section.fontSize}pt">${block.lines.map((l) => escapeHtml(l) || "&nbsp;").join("<br>")}</div></div>`;
}
/** Pay-online QR (UPI, or any bank QR the sales head uploads) printed beside
 *  the bank block so a client can scan instead of typing account details. */
function qrHtml(doc: QuoteDocument, tpl: QuoteTemplate, row = false): string {
  const qr = tpl.design.paymentQr;
  if (!qr || !qr.enabled || !qr.imageUrl) return "";
  const caption = (qr.caption || "Scan to pay").split("\n").filter(Boolean)
    .concat(doc.total > 0 ? [`Total ${cur(doc.total, tpl.design.totals.currencyBefore)}`] : [])
    .map(escapeHtml).join("<br>");
  return `<div class="qr${row ? " qr-row" : ""}"><img class="qr-img" src="${escapeHtml(qr.imageUrl)}" alt="" style="width:${qr.size}mm;height:${qr.size}mm" /><div class="qr-cap">${caption}</div></div>`;
}

export function renderSheet(page: RenderPage, doc: QuoteDocument, tpl: QuoteTemplate, totalPages: number, tableWidth: number): string {
  const d = tpl.design;
  const bandParts = bandHtml(d.header, "header", doc, tpl, page.index) + bandHtml(d.footer, "footer", doc, tpl, page.index);
  const cont = page.showContinuation ? `<div class="continuation">${escapeHtml(doc.title)} <span>${escapeHtml(doc.quoteNo)}</span></div>` : "";
  const brand = page.showBrand ? brandHtml(tpl) : "";
  const sub = [doc.subject, doc.description].filter(Boolean).map((s) => `<div class="doc-sub">${escapeHtml(s)}</div>`).join("");
  const head = page.index === 0 ? `<div class="doc-head"><div><div class="doc-title" style="color:${d.type.accentColor}">${escapeHtml(doc.title)}</div>${sub}</div></div>` : "";
  const parties = page.showParties ? partiesHtml(doc, d) : "";
  const table = page.rows.length ? tableHtml(page, doc, tpl, tableWidth) : "";
  const totals = page.showTotals ? totalsHtml(doc, tpl) : "";
  // The QR shares the bank block's row; without a bank block it still prints
  // on its own, after the text sections.
  const bankAt = page.extras.findIndex((b) => b.key === "bank");
  const extras = page.extras.map((b, i) => (i === bankAt ? `<div class="extra-row">${extraHtml(b)}${qrHtml(doc, tpl)}</div>` : extraHtml(b))).join("") + (bankAt >= 0 ? "" : qrHtml(doc, tpl, true));
  const watermark = d.watermark.enabled && d.watermark.text ? `<div class="watermark" style="opacity:${d.watermark.opacity}">${escapeHtml(d.watermark.text)}</div>` : "";
  const pageNo = d.footer.pageNumbers && d.footer.enabled && (!d.footer.firstPageOnly || page.index === 0) ? `<div class="page-no">Page ${page.index + 1} of ${totalPages}</div>` : "";
  const box = bodyBox(d, page.index);
  return `<section class="sheet" data-page="${page.index}">${watermark}${bandParts}${pageNo}<div class="body" style="top:${box.top}mm;height:${box.height}mm">${brand}${head}${cont}${parties}${table}${totals}${extras}</div></section>`;
}