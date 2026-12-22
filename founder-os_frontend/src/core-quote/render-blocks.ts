// core-quote/render-blocks.ts — the letterhead, table cells and the one
// style-to-CSS helper every text block reads (so a face/size the builder
// offers is honoured by the preview, the drawer and the print alike).
import type { QuoteTemplate, QuoteTemplateDesign, TemplateTextStyle } from "./types";
import type { QuoteDocColumn, QuoteDocRow, QuoteDocument } from "./document";
import { FONT_STACKS } from "./template";
import { curOf, escapeHtml, fillTokens } from "./render-html";

/** Inline CSS for one text style. A blank field keeps the block's own look. */
export function textStyleCss(s: TemplateTextStyle | undefined, design: QuoteTemplateDesign): string {
  if (!s) return "";
  const face = FONT_STACKS[s.family] || FONT_STACKS[design.type.fontFamily];
  return `${face ? `font-family:${face};` : ""}font-size:${s.size}pt;${s.bold ? "font-weight:700;" : ""}`
    + `${s.color ? `color:${s.color};` : ""}${s.align ? `text-align:${s.align};` : ""}`;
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

/** The letterhead: logo + company block. `logoPlacement` decides whether the
 *  logo sits beside the text (left/right) or above/below it, and the text
 *  block's own alignment never moves the logo. */
export function brandHtml(tpl: QuoteTemplate, lines = addressLines(tpl)): string {
  const b = tpl.design.brand;
  const logo = b.showLogo && b.logoUrl
    ? `<img class="brand-logo" src="${escapeHtml(b.logoUrl)}" alt="" style="height:${13 * b.logoScale}mm" />`
    : "";
  const face = FONT_STACKS[b.nameFamily] ? `font-family:${FONT_STACKS[b.nameFamily]};` : "";
  const name = b.fields.name
    ? `<div class="brand-name" style="${face}color:${b.nameColor};font-size:${b.nameSize}pt">${escapeHtml(b.companyName)}</div>`
    : "";
  const addr = lines.map((l) => `<div>${escapeHtml(l)}</div>`).join("");
  const contact: string[] = [];
  if (b.fields.phone && b.phone) contact.push(b.phone);
  if (b.fields.email && b.email) contact.push(b.email);
  if (b.fields.website && b.website) contact.push(b.website);
  if (b.fields.gstin && b.gstin && !addr.includes(escapeHtml(b.gstin))) contact.push(`GSTIN: ${b.gstin}`);
  const contactHtml = contact.length ? `<div class="brand-contact">${contact.map(escapeHtml).join(" &nbsp;·&nbsp; ")}</div>` : "";
  if (!logo && !name && !addr && !contactHtml) return "";
  const text = `<div class="brand-text" style="text-align:${b.nameAlign}">${name}${addr ? `<div class="brand-addr">${addr}</div>` : ""}${contactHtml}</div>`;
  const place = b.logoPlacement || "left";
  const order = place === "right" || place === "bottom" ? `${text}${logo}` : `${logo}${text}`;
  return `<div class="brand brand-${place}">${order}</div>`;
}

/** Letterhead custom content with its `{token}`s filled. */
export function brandedHtml(raw: string, tpl: QuoteTemplate, doc?: QuoteDocument): string {
  return fillTokens(raw, doc ?? emptyDoc, tpl);
}
const emptyDoc = { total: 0, quoteNo: "", quoteDate: "", validTill: "", billTo: [], salesperson: "" } as unknown as QuoteDocument;

/** One table cell: a bound line value, a computed value or an empty free-text
 *  column. Shared by the header so a column's alignment always matches. */
/** Column id used by the data-col attribute and the per-line overrides. */
export const colId = (col: QuoteDocColumn): string => col.key || col.compute || `custom-${col.label}`;

/** The alignment a column prints with: the column's own choice, else the
 *  one its type implies (amounts right, labels left, the name column left). */
export function colAlign(col: QuoteDocColumn): "left" | "center" | "right" {
  if (col.align) return col.align;
  return isNumericColumn(col) ? "right" : "left";
}

export function cellHtml(col: QuoteDocColumn, row: QuoteDocRow, tpl: QuoteTemplate, doc: QuoteDocument): string {
  const before = tpl.design.totals.currencyBefore;
  const money = (n: number) => curOf(n, doc, before);
  const align = row.align?.[colId(col)] || colAlign(col);
  const td = (cls: string, inner: string) => `<td class="${cls}" style="text-align:${align}">${inner}</td>`;
  if (col.compute === "discountPct") return td("num", row.discountPct ? `${row.discountPct}%` : "\u2014");
  if (col.compute === "discountAmount") return td("num", row.discount ? money(row.discount) : "\u2014");
  if (col.compute === "gross") return td("num", row.discount ? money(row.gross) : "\u2014");
  if (col.key === "no") {
    if (row.charge) return td("num charge-cell", `<span class="charge-icon">\uD83D\uDCE6</span>`);
    return td("num", String(row.no));
  }
  if (col.key === "name") {
    const desc = tpl.design.table.showDescription && row.description
      ? `<div class="item-desc">${escapeHtml(row.description)}</div>` : "";
    return td("item-name", `${escapeHtml(row.name)}${desc}`);
  }
  if (col.key === "qty") {
    const unit = tpl.design.table.showUnit && row.unit ? ` <span class="unit">${escapeHtml(row.unit)}</span>` : "";
    return td("num", `<span class="nw">${row.qty.toFixed(tpl.design.table.qtyDecimals)}</span>${unit}`);
  }
  if (col.key === "rate") return td("num nw", money(row.rate));
  if (col.key === "gst") return td("num", `${row.gstPct}%<div class="tiny nw">${money(row.gstAmount)}</div>`);
  if (col.key === "amount") return td("num nw", money(row.amount));
  return "<td></td>";
}

export const isNumericColumn = (col: QuoteDocColumn): boolean =>
  !!col.compute || ["no", "qty", "rate", "gst", "amount"].includes(col.key);
