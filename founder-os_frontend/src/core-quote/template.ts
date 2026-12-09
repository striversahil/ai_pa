// core-quote/template.ts — frontend helpers for the quotation document design.
// mirror: founder-os_backend/src/modules/core-quote/template.ts (guard
// core-quote-template-builder). The worker normalizes; this file only keeps the
// builder's draft save lossless and gives the renderer safe primitives.
import type { QuoteColumnLabels, QuoteTemplate, QuoteTemplateDesign, TemplateColumn } from "./types";
import { BRAND_FIELDS } from "./types";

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

export const FONT_FAMILIES = ["Arial", "Helvetica", "Georgia", "Times New Roman", "Courier New", "Inter", "Verdana"] as const;
export const FONT_STACKS: Record<string, string> = {
  Arial: "Arial, Helvetica, sans-serif",
  Helvetica: "Helvetica, Arial, sans-serif",
  Georgia: "Georgia, 'Times New Roman', serif",
  "Times New Roman": "'Times New Roman', Times, serif",
  "Courier New": "'Courier New', Courier, monospace",
  Inter: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif",
  Verdana: "Verdana, Geneva, sans-serif",
};

export const DEFAULT_LABELS: QuoteColumnLabels = {
  no: "Items No.", name: "Item Name", rate: "Rate", qty: "Qty", gst: "GST", amount: "Amount",
};
export const DEFAULT_COLUMNS: TemplateColumn[] = [
  { key: "no", label: "Items No.", visible: true, width: 8 },
  { key: "name", label: "Item Name", visible: true, width: 40 },
  { key: "qty", label: "Qty", visible: true, width: 10 },
  { key: "rate", label: "Rate", visible: true, width: 14 },
  { key: "gst", label: "GST", visible: true, width: 8 },
  { key: "amount", label: "Amount", visible: true, width: 20 },
];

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
    phone: "", email: "", website: "", nameColor: "#0F3456", nameSize: 15,
  },
  parties: { showBillTo: true, billToLabel: "Bill To", showShipTo: true, shipToLabel: "Ship To", fields: { contact: true, phone: true, email: true, address: false } },
  meta: { title: "QUOTATION", showMeta: true, meta: { quoteNo: true, date: true, validTill: true, reference: true, salesperson: true }, labels: { quoteNo: "Quotation No.", date: "Date", validTill: "Valid Till", reference: "Reference", salesperson: "Salesperson" }, subject: "", description: "" },
  table: { columns: DEFAULT_COLUMNS, headerFill: "#0F3456", headerText: "#FFFFFF", borderColor: "#D1D5DB", zebra: false, fontSize: 9, padding: 1.5, showDescription: true, showUnit: true, qtyDecimals: 2 },
  totals: { enabled: true, labels: { subTotal: "Sub Total", taxDetails: "Tax Details", total: "Total" }, currencyBefore: true, showAmountInWords: false, showTotalQty: false },
  other: {
    notes: { enabled: false, label: "Notes", text: "", fontSize: 8, imageUrl: "", showName: false, name: "", imageScale: 1 },
    bank: { enabled: true, label: "Bank Details", text: "", fontSize: 8, imageUrl: "", showName: false, name: "", imageScale: 1 },
    terms: { enabled: true, label: "Terms & Conditions", text: "Prices are ex-works. Freight and insurance extra unless stated.\nPayment: as agreed.", fontSize: 8, imageUrl: "", showName: false, name: "", imageScale: 1 },
    signature: { enabled: true, label: "For", text: "", fontSize: 8, imageUrl: "", showName: true, name: "", imageScale: 1 },
  },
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