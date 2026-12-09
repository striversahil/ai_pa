// core-quote/template.ts — frontend helpers for the quotation document design.
// mirror: founder-os_backend/src/modules/core-quote/template.ts (guard
// core-quote-template-builder). The worker normalizes; this file only keeps the
// builder's draft save lossless and gives the renderer safe primitives.
import type { BoundColumnKey, QuoteColumnLabels, QuoteTemplate, QuoteTemplateDesign, TemplateColumn } from "./types";
import { BOUND_COLUMN_KEYS, BRAND_FIELDS } from "./types";

/** mirror: founder-os_backend/src/modules/core-quote/template.ts#ColumnCompute */
export type ColumnCompute = TemplateColumn["compute"];
export const COLUMN_COMPUTES: readonly ColumnCompute[] = ["discountPct", "discountAmount", "gross"];
type ComputedKey = Exclude<ColumnCompute, "">;
export const DEFAULT_COMPUTE_LABEL: Record<ComputedKey, string> = {
  discountPct: "Discount", discountAmount: "Discount", gross: "Gross Amount",
};
export const MAX_TABLE_COLUMNS = 12;
export const MAX_CUSTOM_COLUMNS = 3;

export const MAX_RICH_HTML = 20000;
const ALLOWED_TAGS = new Set(["b", "strong", "i", "em", "u", "p", "br", "ul", "ol", "li", "div", "span"]);

/** No attributes survive — custom content is letterhead text only. */
export function sanitizeRichHtml(raw: unknown, max = MAX_RICH_HTML): string {
  let html = String(raw ?? "").replace(/\r\n/g, "\n").slice(0, max + 2000);
  html = html.replace(/<(script|style|iframe|object|embed|svg|math|link|meta)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  html = html.replace(/<!--[\s\S]*?-->/g, "");
  html = html.replace(/<\/?([a-z][a-z0-9]*)\b[^>]*>/gi, (_m, name: string) => {
    const tag = String(name).toLowerCase();
    return ALLOWED_TAGS.has(tag) ? `<${tag}>` : "";
  });
  return html.trim().slice(0, max);
}

export function stripHtml(raw: unknown): string {
  return String(raw ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").trim();
}

export const plainToHtml = (raw: string): string =>
  raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");

export function safeImageUrl(raw: unknown): string {
  const s = String(raw ?? "").trim().slice(0, 600);
  if (!s) return "";
  if (/^\/api\/core-quotes\/template\/assets\/[a-z0-9-]+\.(png|jpe?g|bmp)$/i.test(s)) return s;
  if (/^\/quote-templates\/[a-z0-9_-]+\.svg$/i.test(s)) return s;
  if (s === "/bui_logo.png") return s;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  return "";
}

/** The document face list — every stack is a system font family, so a print
 *  never waits for a webfont and the preview cannot drift from the paper. */
export const FONT_FAMILIES = [
  "Arial", "Helvetica", "Verdana", "Tahoma", "Trebuchet MS", "Segoe UI", "Calibri", "Inter", "system-ui",
  "Georgia", "Times New Roman", "Cambria", "Garamond", "Palatino Linotype", "Book Antiqua",
  "Courier New", "Consolas", "Lucida Console",
] as const;
/** The picker's grouping — presentation order only, never a second list. */
export const TEXT_FACE_GROUPS: Array<{ label: string; faces: string[] }> = [
  { label: "Sans-serif", faces: ["Arial", "Helvetica", "Verdana", "Tahoma", "Trebuchet MS", "Segoe UI", "Calibri", "Inter", "system-ui"] },
  { label: "Serif", faces: ["Georgia", "Times New Roman", "Cambria", "Garamond", "Palatino Linotype", "Book Antiqua"] },
  { label: "Monospace", faces: ["Courier New", "Consolas", "Lucida Console"] },
];
/** Quick size steps every text block offers beside the free number box. */
export const TEXT_SIZE_PRESETS = [7, 8, 9, 10, 12, 14, 16, 19, 24];
export const FONT_STACKS: Record<string, string> = {
  Arial: "Arial, Helvetica, sans-serif",
  Helvetica: "Helvetica, Arial, sans-serif",
  Verdana: "Verdana, Geneva, sans-serif",
  Tahoma: "Tahoma, Verdana, Geneva, sans-serif",
  "Trebuchet MS": "'Trebuchet MS', 'Lucida Grande', Tahoma, sans-serif",
  "Segoe UI": "'Segoe UI', Tahoma, Geneva, sans-serif",
  Calibri: "Calibri, 'Segoe UI', Tahoma, sans-serif",
  Inter: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif",
  "system-ui": "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  Georgia: "Georgia, 'Times New Roman', serif",
  "Times New Roman": "'Times New Roman', Times, serif",
  Cambria: "Cambria, Georgia, 'Times New Roman', serif",
  Garamond: "Garamond, 'Times New Roman', serif",
  "Palatino Linotype": "'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
  "Book Antiqua": "'Book Antiqua', Palatino, Georgia, serif",
  "Courier New": "'Courier New', Courier, monospace",
  Consolas: "Consolas, 'Courier New', monospace",
  "Lucida Console": "'Lucida Console', Monaco, 'Courier New', monospace",
};
/** Every text block starts at the sheet's own defaults; the builder edits the
 *  copy and the renderer falls back to these when a field is blank. */
export const DEFAULT_TEXT_STYLES = {
  title: { family: "", size: 19, color: "", bold: true, align: "" },
  meta: { family: "", size: 7.3, color: "", bold: false, align: "" },
  parties: { family: "", size: 8.6, color: "", bold: false, align: "" },
  totals: { family: "", size: 8, color: "", bold: false, align: "" },
  section: { family: "", size: 7.2, color: "", bold: false, align: "" },
} as const;

export const DEFAULT_LABELS: QuoteColumnLabels = {
  no: "Items No.", name: "Item Name", rate: "Rate", qty: "Qty", gst: "GST", amount: "Amount",
};
const ALIGNS = ["left", "center", "right"] as const;
export const alignOf = (v: unknown): TemplateColumn["align"] =>
  (ALIGNS as readonly string[]).includes(String(v)) ? (v as TemplateColumn["align"]) : "";
export const DEFAULT_COLUMNS: TemplateColumn[] = [
  { key: "no", compute: "", label: "Items No.", visible: true, width: 8, align: "" },
  { key: "name", compute: "", label: "Item Name", visible: true, width: 40, align: "" },
  { key: "qty", compute: "", label: "Qty", visible: true, width: 10, align: "" },
  { key: "rate", compute: "", label: "Rate", visible: true, width: 14, align: "" },
  { key: "gst", compute: "", label: "GST", visible: true, width: 8, align: "" },
  { key: "amount", compute: "", label: "Amount", visible: true, width: 20, align: "" },
];

export const DEFAULT_COLUMN = (key: BoundColumnKey): TemplateColumn => DEFAULT_COLUMNS.find((c) => c.key === key)!;
const isBound = (v: unknown): v is BoundColumnKey => BOUND_COLUMN_KEYS.includes(String(v) as BoundColumnKey);

/** mirror: BE template.ts#normalizeColumns — a column is bound to a line
 *  value (`key`), bound to a computed value (`compute`) or free text. */
export function normalizeColumns(raw: unknown): TemplateColumn[] {
  const list = Array.isArray(raw) ? (raw as TemplateColumn[]) : [];
  const bound = new Map<BoundColumnKey, TemplateColumn>();
  const computed = new Map<string, TemplateColumn>();
  const custom: TemplateColumn[] = [];
  for (const item of list) {
    const key = String(item?.key ?? "");
    const compute = COLUMN_COMPUTES.includes(item?.compute) ? String(item.compute) : "";
    if (compute) {
      if (!computed.has(compute)) computed.set(compute, {
        key: "", compute: compute as ColumnCompute,
        label: String(item?.label ?? "").slice(0, 30) || DEFAULT_COMPUTE_LABEL[compute as ComputedKey],
        visible: item.visible !== false, width: Number(item.width) || 8, align: alignOf(item?.align),
      });
    } else if (isBound(key)) {
      if (!bound.has(key)) bound.set(key, { ...DEFAULT_COLUMN(key), ...item, key, compute: '', label: String(item.label ?? '').slice(0, 30) || DEFAULT_COLUMN(key).label, visible: item.visible !== false, width: Number(item.width) || DEFAULT_COLUMN(key).width, align: alignOf(item?.align) });
    } else if (!key && custom.length < MAX_CUSTOM_COLUMNS) {
      custom.push({ key: "", compute: "", label: String(item?.label ?? "").slice(0, 30), visible: item?.visible !== false, width: Number(item?.width) || 10, align: alignOf(item?.align) });
    }
  }
  const out: TemplateColumn[] = [];
  for (const item of list) {
    const col = item.compute ? computed.get(item.compute) : isBound(item.key) ? bound.get(item.key) : undefined;
    if (!col || out.includes(col)) continue;
    out.push(col);
    if (custom.includes(col)) custom.splice(custom.indexOf(col), 1);
  }
  for (const c of computed.values()) if (!out.includes(c)) out.push(c);
  for (const c of bound.values()) if (!out.includes(c)) out.push(c);
  // A standard column the saved design never mentioned comes back before any
  // custom column, so the six known keys stay together.
  for (const k of BOUND_COLUMN_KEYS) if (!out.some((c) => c.key === k)) out.push({ ...DEFAULT_COLUMN(k) });
  for (const c of custom) if (!out.includes(c)) out.push(c);
  const cols = out.length > MAX_TABLE_COLUMNS ? out.filter((c, i) => i < MAX_TABLE_COLUMNS || !c.visible) : out;
  if (!cols.some((c) => c.visible)) cols[0].visible = true;
  return cols;
}

export const GALLERY = [
  { id: "classic", label: "Classic", url: "/quote-templates/classic.svg" },
  { id: "grid", label: "Blueprint grid", url: "/quote-templates/grid.svg" },
  { id: "wave", label: "Soft wave", url: "/quote-templates/wave.svg" },
  { id: "minimal", label: "Minimal rule", url: "/quote-templates/minimal.svg" },
] as const;

export const DESIGN_TOKENS = [
  "{company_name}", "{gstin}", "{address}", "{phone}", "{email}", "{website}",
  "{quote_no}", "{quote_date}", "{valid_till}", "{client_name}", "{total}", "{salesperson}",
] as const;

const DEFAULT_DESIGN: QuoteTemplateDesign = {
  paper: { size: "A4", orientation: "portrait", marginTop: 0.5, marginRight: 0.5, marginBottom: 0.5, marginLeft: 0.5 },
  type: { fontFamily: "Arial", fontSize: 10, textColor: "#0F172A", accentColor: "#0F3456", pageBackground: "#FFFFFF" },
  watermark: { enabled: false, text: "Brindavan Udyog India", opacity: 0.06 },
  header: { enabled: true, imageUrl: "", fit: "cover", placement: "center", backgroundColor: "#FFFFFF", height: 28, html: "", firstPageOnly: false, pageNumbers: false },
  footer: { enabled: true, imageUrl: "", fit: "contain", placement: "center", backgroundColor: "#FFFFFF", height: 16, html: "Thank you for your enquiry.", firstPageOnly: false, pageNumbers: true },
  brand: {
    showLogo: true, logoUrl: "/bui_logo.png", logoScale: 1,
    fields: { name: true, address: true, gstin: true, phone: false, email: false, website: false },
    companyName: "Brindavan Udyog India", addressFormat: "{address}\nGSTIN: {gstin}", address: "", gstin: "",
    phone: "", email: "", website: "", nameColor: "#0F3456", nameSize: 15, nameFamily: "", nameAlign: "left", logoPlacement: "left",
  },
  parties: { showBillTo: true, billToLabel: "Bill To", showShipTo: true, shipToLabel: "Ship To", fields: { contact: true, phone: true, email: true, address: false } },
  meta: { title: "QUOTATION", showMeta: true, meta: { quoteNo: true, date: true, validTill: true, reference: true, salesperson: true }, labels: { quoteNo: "Quotation No.", date: "Date", validTill: "Valid Till", reference: "Reference", salesperson: "Salesperson" }, subject: "", description: "" },
  table: { columns: DEFAULT_COLUMNS, headerFill: "#0F3456", headerText: "#FFFFFF", borderColor: "#D1D5DB", zebra: false, fontSize: 9, padding: 1.5, showDescription: true, showUnit: true, qtyDecimals: 2, singlePageMaxItems: 15 },
  totals: { enabled: true, labels: { subTotal: "Sub Total", taxDetails: "Tax Details", total: "Total" }, currencyBefore: true, showAmountInWords: false, showTotalQty: false, showDiscount: true, discountLabel: "Discount", currency: "INR" },
  other: {
    notes: { enabled: false, label: "Notes", text: "", fontSize: 8, imageUrl: "", showName: false, name: "", imageScale: 1 },
    bank: { enabled: true, label: "Bank Details", text: "", fontSize: 8, imageUrl: "", showName: false, name: "", imageScale: 1 },
    terms: { enabled: true, label: "Terms & Conditions", text: "Prices are ex-works. Freight and insurance extra unless stated.\nPayment: as agreed.", fontSize: 8, imageUrl: "", showName: false, name: "", imageScale: 1 },
    signature: { enabled: true, label: "For", text: "", fontSize: 8, imageUrl: "", showName: true, name: "", imageScale: 1 },
  },
  paymentQr: { enabled: false, imageUrl: "", caption: "", size: 24 },
  textStyles: DEFAULT_TEXT_STYLES,
};

export const DEFAULT_TEMPLATE: QuoteTemplate = {
  schemaVersion: 2,
  design: DEFAULT_DESIGN,
  companyName: DEFAULT_DESIGN.brand.companyName,
  companyBlock: "",
  gstin: "",
  logoUrl: DEFAULT_DESIGN.brand.logoUrl,
  title: DEFAULT_DESIGN.meta.title,
  columnLabels: DEFAULT_LABELS,
  defaultGstPct: 18,
  gstMode: "exclusive",
  validityDays: 15,
  bankDetails: "",
  terms: DEFAULT_DESIGN.other.terms.text,
  footer: "Thank you for your enquiry.",
  updatedAt: "",
  updatedBy: "",
};

/** Every save re-derives the flat rollout aliases from design, so the worker's
 *  legacy-authoritative pass reads exactly the values the builder shows. */
export function withLegacyAliases(t: QuoteTemplate): QuoteTemplate {
  const d = t.design;
  const label = (k: keyof QuoteColumnLabels) => d.table.columns.find((c) => c.key === k)?.label || DEFAULT_LABELS[k];
  return {
    ...t,
    schemaVersion: 2,
    companyName: d.brand.companyName,
    companyBlock: d.brand.address,
    gstin: d.brand.gstin,
    logoUrl: d.brand.logoUrl,
    title: d.meta.title,
    columnLabels: { no: label("no"), name: label("name"), rate: label("rate"), qty: label("qty"), gst: label("gst"), amount: label("amount") },
    bankDetails: d.other.bank.text,
    terms: d.other.terms.text,
    footer: stripHtml(d.footer.html),
  };
}

/** Deep clone without structuredClone (Safari 14 / older webviews). */
export function cloneTemplate(t: QuoteTemplate): QuoteTemplate {
  return JSON.parse(JSON.stringify(t)) as QuoteTemplate;
}

export function brandFieldsOn(t: QuoteTemplate): number {
  return BRAND_FIELDS.filter((f) => t.design.brand.fields[f]).length;
}