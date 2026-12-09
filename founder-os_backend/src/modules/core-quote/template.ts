// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/template.ts — ONE normalizer for the quotation document
// design (Setting `core_quote:template`). FE mirror:
// founder-os_frontend/src/core-quote/types.ts + template.ts (guard
// core-quote-template-builder).
//
// v2 stores `design`; the old flat fields remain as rollout aliases. When a
// legacy alias arrives it is authoritative for its design field (the new
// builder re-serializes aliases from design), so an older open tab still saves
// into the same document instead of silently diverging.
// ─────────────────────────────────────────────────────────────────────────────
import type {
  BrandField, GstMode, LogoPlacement, MetaField, QuoteColumnLabels, QuoteTemplate, QuoteTemplateDesign,
  TemplateBand, TemplatePaymentQr, TemplateSection, TemplateTextStyle, TextStyleKey, TotalField,
} from './types';
import { BRAND_FIELDS, CURRENCY_CODES, LOGO_PLACEMENTS, META_FIELDS, TEXT_STYLE_KEYS, TOTAL_FIELDS } from './types';
import { bool, clamp, color, num, txt } from './coerce';
import { DEFAULT_COLUMNS, normalizeColumns } from './template-columns';

// The column registry lives in template-columns.ts (shared with its FE mirror);
// re-exported here so every existing importer keeps its one entry point.
export { DEFAULT_COLUMNS, normalizeColumns } from './template-columns';

export const MAX_RICH_HTML = 20000;
const ALLOWED_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 'p', 'br', 'ul', 'ol', 'li', 'div', 'span']);
/** No attributes survive: custom content is used only for letterhead text. */
export function sanitizeRichHtml(raw: unknown, max = MAX_RICH_HTML): string {
  let html = String(raw ?? '').replace(/\r\n/g, '\n').slice(0, max + 2000);
  html = html.replace(/<(script|style|iframe|object|embed|svg|math|link|meta)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = html.replace(/<\/?([a-z][a-z0-9]*)\b[^>]*>/gi, (_m, name: string) => {
    const tag = String(name).toLowerCase();
    return ALLOWED_TAGS.has(tag) ? `<${tag}>` : '';
  });
  return html.trim().slice(0, max);
}

export function stripHtml(raw: unknown): string {
  return String(raw ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim();
}
const plainToHtml = (raw: string): string =>
  raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');

export function safeImageUrl(raw: unknown): string {
  const s = String(raw ?? '').trim().slice(0, 600);
  if (!s) return '';
  if (/^\/api\/core-quotes\/template\/assets\/[a-z0-9-]+\.(png|jpe?g|bmp)$/i.test(s)) return s;
  if (/^\/quote-templates\/[a-z0-9_-]+\.svg$/i.test(s)) return s;
  if (s === '/bui_logo.png') return s;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  return '';
}

/** mirror: FE template.ts#FONT_FAMILIES — system faces only, so print and
 *  preview always resolve the same stack. */
export const FONT_FAMILIES = [
  'Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Segoe UI', 'Calibri', 'Inter', 'system-ui',
  'Georgia', 'Times New Roman', 'Cambria', 'Garamond', 'Palatino Linotype', 'Book Antiqua',
  'Courier New', 'Consolas', 'Lucida Console',
] as const;

export const DEFAULT_TEXT_STYLES: Record<TextStyleKey, TemplateTextStyle> = {
  title: { family: '', size: 19, color: '', bold: true, align: '' },
  meta: { family: '', size: 7.3, color: '', bold: false, align: '' },
  parties: { family: '', size: 8.6, color: '', bold: false, align: '' },
  totals: { family: '', size: 8, color: '', bold: false, align: '' },
  section: { family: '', size: 7.2, color: '', bold: false, align: '' },
};

export const DEFAULT_LABELS: QuoteColumnLabels = {
  no: 'Items No.', name: 'Item Name', rate: 'Rate', qty: 'Qty', gst: 'GST', amount: 'Amount',
};

const DEFAULT_META_LABELS: Record<MetaField, string> = {
  quoteNo: 'Quotation No.', date: 'Date', validTill: 'Valid Till', reference: 'Reference', salesperson: 'Salesperson',
};
const DEFAULT_TOTAL_LABELS: Record<TotalField, string> = {
  subTotal: 'Sub Total', taxDetails: 'Tax Details', total: 'Total',
};

const band = (over: Partial<TemplateBand> = {}): TemplateBand => ({
  enabled: true, imageUrl: '', fit: 'cover', placement: 'center', backgroundColor: '#FFFFFF',
  height: 28, html: '', firstPageOnly: false, pageNumbers: false, ...over,
});

function section(over: Partial<TemplateSection> = {}): TemplateSection {
  return {
    enabled: false, label: '', text: '', fontSize: 8, imageUrl: '', showName: false, name: '', imageScale: 1, ...over,
  };
}

export const DEFAULT_DESIGN: QuoteTemplateDesign = {
  paper: { size: 'A4', orientation: 'portrait', marginTop: 0.5, marginRight: 0.5, marginBottom: 0.5, marginLeft: 0.5 },
  type: { fontFamily: 'Arial', fontSize: 10, textColor: '#0F172A', accentColor: '#0F3456', pageBackground: '#FFFFFF' },
  watermark: { enabled: false, text: 'Brindavan Udyog India', opacity: 0.06 },
  header: band({ backgroundColor: '#FFFFFF', height: 28, fit: 'cover' }),
  footer: band({ backgroundColor: '#FFFFFF', height: 16, fit: 'contain', pageNumbers: true, html: 'Thank you for your enquiry.' }),
  brand: {
    showLogo: true, logoUrl: '/bui_logo.png', logoScale: 1,
    fields: { name: true, address: true, gstin: true, phone: false, email: false, website: false },
    companyName: 'Brindavan Udyog India', addressFormat: '{address}\nGSTIN: {gstin}', address: '', gstin: '',
    phone: '', email: '', website: '', nameColor: '#0F3456', nameSize: 15, nameFamily: '', nameAlign: 'left', logoPlacement: 'left',
  },
  parties: {
    showBillTo: true, billToLabel: 'Bill To', showShipTo: true, shipToLabel: 'Ship To',
    fields: { contact: true, phone: true, email: true, address: false },
  },
  meta: { title: 'QUOTATION', showMeta: true, meta: { quoteNo: true, date: true, validTill: true, reference: true, salesperson: true }, labels: DEFAULT_META_LABELS, subject: '', description: '' },
  table: {
    columns: DEFAULT_COLUMNS, headerFill: '#0F3456', headerText: '#FFFFFF', borderColor: '#D1D5DB',
    zebra: false, fontSize: 9, padding: 1.5, showDescription: true, showUnit: true, qtyDecimals: 2, singlePageMaxItems: 15,
  },
  totals: { enabled: true, labels: DEFAULT_TOTAL_LABELS, currencyBefore: true, showAmountInWords: false, showTotalQty: false, showDiscount: true, discountLabel: 'Discount', currency: 'INR' },
  other: {
    notes: section({ label: 'Notes' }),
    bank: section({ enabled: true, label: 'Bank Details' }),
    terms: section({ enabled: true, label: 'Terms & Conditions', text: 'Prices are ex-works. Freight and insurance extra unless stated.\nPayment: as agreed.' }),
    signature: section({ enabled: true, label: 'For', showName: true }),
  },
  paymentQr: { enabled: false, imageUrl: '', caption: '', size: 24 },
  textStyles: DEFAULT_TEXT_STYLES,
};

export const DEFAULT_TEMPLATE: QuoteTemplate = {
  schemaVersion: 2,
  design: DEFAULT_DESIGN,
  companyName: DEFAULT_DESIGN.brand.companyName,
  companyBlock: '',
  gstin: '',
  logoUrl: DEFAULT_DESIGN.brand.logoUrl,
  title: DEFAULT_DESIGN.meta.title,
  columnLabels: DEFAULT_LABELS,
  defaultGstPct: 18,
  gstMode: 'exclusive',
  validityDays: 15,
  bankDetails: '',
  terms: DEFAULT_DESIGN.other.terms.text,
  footer: 'Thank you for your enquiry.',
  updatedAt: '',
  updatedBy: '',
};

function normalizeBand(raw: any, base: TemplateBand): TemplateBand {
  const r = raw && typeof raw === 'object' ? raw : {};
  const fit = ['contain', 'cover', 'fill', 'repeat'].includes(r.fit) ? r.fit : base.fit;
  const placement = ['left', 'center', 'right', 'top'].includes(r.placement) ? r.placement : base.placement;
  return {
    enabled: bool(r.enabled, base.enabled),
    imageUrl: r.imageUrl === undefined ? base.imageUrl : safeImageUrl(r.imageUrl),
    fit, placement,
    backgroundColor: color(r.backgroundColor, base.backgroundColor),
    height: clamp(r.height, 6, 60, base.height),
    html: r.html === undefined ? base.html : sanitizeRichHtml(r.html),
    firstPageOnly: bool(r.firstPageOnly, base.firstPageOnly),
    pageNumbers: bool(r.pageNumbers, base.pageNumbers),
  };
}

const ALIGNS = ['left', 'center', 'right'] as const;
/** One text block's face/size/colour — blank means "keep the sheet default". */
function normalizeTextStyle(raw: any, base: TemplateTextStyle): TemplateTextStyle {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    family: (FONT_FAMILIES as readonly string[]).includes(String(r.family)) ? String(r.family) : '',
    size: clamp(r.size, 6, 36, base.size),
    color: r.color === undefined || r.color === '' ? base.color : color(r.color, base.color),
    bold: bool(r.bold, base.bold),
    align: (ALIGNS as readonly string[]).includes(String(r.align)) ? (r.align as TemplateTextStyle['align']) : '',
  };
}

function normalizeQr(raw: any, base: TemplatePaymentQr): TemplatePaymentQr {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: bool(r.enabled, base.enabled),
    imageUrl: r.imageUrl === undefined ? base.imageUrl : safeImageUrl(r.imageUrl),
    caption: r.caption === undefined ? base.caption : txt(r.caption, 160),
    size: clamp(r.size, 12, 50, base.size),
  };
}

function normalizeDesign(raw: any, legacy: any): QuoteTemplateDesign {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_DESIGN;
  const paper = r.paper && typeof r.paper === 'object' ? r.paper : {};
  const type = r.type && typeof r.type === 'object' ? r.type : {};
  const watermark = r.watermark && typeof r.watermark === 'object' ? r.watermark : {};
  const b = r.brand && typeof r.brand === 'object' ? r.brand : {};
  const p = r.parties && typeof r.parties === 'object' ? r.parties : {};
  const m = r.meta && typeof r.meta === 'object' ? r.meta : {};
  const table = r.table && typeof r.table === 'object' ? r.table : {};
  const totals = r.totals && typeof r.totals === 'object' ? r.totals : {};
  const other = r.other && typeof r.other === 'object' ? r.other : {};
  const rawText = r.textStyles && typeof r.textStyles === 'object' ? r.textStyles : {};
  const brandFields = b.fields && typeof b.fields === 'object' ? b.fields : {};
  const partyFields = p.fields && typeof p.fields === 'object' ? p.fields : {};
  const metaFlags = m.meta && typeof m.meta === 'object' ? m.meta : {};
  const metaLabels = m.labels && typeof m.labels === 'object' ? m.labels : {};
  const totalLabels = totals.labels && typeof totals.labels === 'object' ? totals.labels : {};
  const isLegacy = !raw || typeof raw !== 'object';
  const legacyCompany = isLegacy ? txt(legacy.companyName, 120) || d.brand.companyName : d.brand.companyName;
  const legacyAddress = isLegacy ? txt(legacy.companyBlock, 800) : '';
  const legacyGstin = isLegacy ? txt(legacy.gstin, 30) : '';
  const legacyLogo = isLegacy
    ? (safeImageUrl(legacy.logoUrl) || d.brand.logoUrl)
    : safeImageUrl(b.logoUrl) || d.brand.logoUrl;
  const fontSize = clamp(type.fontSize, 6, 18, d.type.fontSize);
  const font = FONT_FAMILIES.includes(type.fontFamily) ? type.fontFamily : d.type.fontFamily;
  const sectionOf = (key: 'notes' | 'bank' | 'terms' | 'signature'): TemplateSection => {
    const base = d.other[key];
    const x = other[key] && typeof other[key] === 'object' ? other[key] : {};
    const legacyText = isLegacy ? (key === 'terms' ? legacy.terms : key === 'bank' ? legacy.bankDetails : undefined) : undefined;
    return {
      enabled: bool(x.enabled, base.enabled),
      label: x.label === undefined ? base.label : txt(x.label, 40),
      text: x.text === undefined ? txt(legacyText, 3000) || base.text : txt(x.text, 3000),
      fontSize: clamp(x.fontSize, 6, 12, base.fontSize),
      imageUrl: x.imageUrl === undefined ? base.imageUrl : safeImageUrl(x.imageUrl),
      showName: bool(x.showName, base.showName),
      name: x.name === undefined ? base.name : txt(x.name, 120),
      imageScale: clamp(x.imageScale, 0.4, 2.5, base.imageScale),
    };
  };
  const header = normalizeBand(r.header, d.header);
  const footer = normalizeBand(r.footer, d.footer);
  if (isLegacy) {
    header.html = '';
    footer.html = plainToHtml(txt(legacy.footer, 3000) || DEFAULT_TEMPLATE.footer);
  }
  const columns = normalizeColumns(table.columns, isLegacy ? legacy.columnLabels : null);
  return {
    paper: {
      size: ['A4', 'A5', 'Letter'].includes(paper.size) ? paper.size : d.paper.size,
      orientation: paper.orientation === 'landscape' ? 'landscape' : 'portrait',
      marginTop: clamp(paper.marginTop, 0.15, 2, d.paper.marginTop),
      marginRight: clamp(paper.marginRight, 0.15, 2, d.paper.marginRight),
      marginBottom: clamp(paper.marginBottom, 0.15, 2, d.paper.marginBottom),
      marginLeft: clamp(paper.marginLeft, 0.15, 2, d.paper.marginLeft),
    },
    type: {
      fontFamily: font,
      fontSize,
      textColor: color(type.textColor, d.type.textColor),
      accentColor: color(type.accentColor, d.type.accentColor),
      pageBackground: color(type.pageBackground, d.type.pageBackground),
    },
    watermark: {
      enabled: bool(watermark.enabled, d.watermark.enabled),
      text: watermark.text === undefined ? txt(legacyCompany, 60) : txt(watermark.text, 60),
      opacity: clamp(watermark.opacity, 0.02, 0.25, d.watermark.opacity),
    },
    header, footer,
    brand: {
      showLogo: bool(b.showLogo, d.brand.showLogo),
      logoUrl: legacyLogo,
      logoScale: clamp(b.logoScale, 0.4, 2.5, d.brand.logoScale),
      fields: Object.fromEntries(BRAND_FIELDS.map((k: BrandField) => [k, bool(brandFields[k], d.brand.fields[k])])) as Record<BrandField, boolean>,
      companyName: b.companyName === undefined ? legacyCompany : txt(b.companyName, 120) || legacyCompany,
      addressFormat: b.addressFormat === undefined ? d.brand.addressFormat : txt(b.addressFormat, 600),
      address: b.address === undefined ? legacyAddress : txt(b.address, 800),
      gstin: b.gstin === undefined ? legacyGstin : txt(b.gstin, 30),
      phone: txt(b.phone, 40),
      email: txt(b.email, 120),
      website: txt(b.website, 160),
      nameColor: color(b.nameColor, d.brand.nameColor),
      nameSize: clamp(b.nameSize, 8, 28, d.brand.nameSize),
      nameFamily: (FONT_FAMILIES as readonly string[]).includes(String(b.nameFamily)) ? String(b.nameFamily) : '',
      nameAlign: (['left', 'center', 'right'] as const).includes(b.nameAlign) ? b.nameAlign : d.brand.nameAlign,
      logoPlacement: (LOGO_PLACEMENTS as readonly string[]).includes(String(b.logoPlacement))
        ? (b.logoPlacement as LogoPlacement) : d.brand.logoPlacement,
    },
    parties: {
      showBillTo: bool(p.showBillTo, d.parties.showBillTo),
      billToLabel: p.billToLabel === undefined ? d.parties.billToLabel : txt(p.billToLabel, 40),
      showShipTo: bool(p.showShipTo, d.parties.showShipTo),
      shipToLabel: p.shipToLabel === undefined ? d.parties.shipToLabel : txt(p.shipToLabel, 40),
      fields: {
        contact: bool(partyFields.contact, d.parties.fields.contact),
        phone: bool(partyFields.phone, d.parties.fields.phone),
        email: bool(partyFields.email, d.parties.fields.email),
        address: bool(partyFields.address, d.parties.fields.address),
      },
    },
    meta: {
      title: m.title === undefined ? (isLegacy ? txt(legacy.title, 40) || d.meta.title : d.meta.title) : txt(m.title, 40) || d.meta.title,
      showMeta: bool(m.showMeta, d.meta.showMeta),
      meta: Object.fromEntries(META_FIELDS.map((k: MetaField) => [k, bool(metaFlags[k], d.meta.meta[k])])) as Record<MetaField, boolean>,
      labels: Object.fromEntries(META_FIELDS.map((k: MetaField) => [k, txt(metaLabels[k], 40) || d.meta.labels[k]])) as Record<MetaField, string>,
      subject: txt(m.subject, 200),
      description: txt(m.description, 500),
    },
    table: {
      columns,
      headerFill: color(table.headerFill, d.table.headerFill),
      headerText: color(table.headerText, d.table.headerText),
      borderColor: color(table.borderColor, d.table.borderColor),
      zebra: bool(table.zebra, d.table.zebra),
      fontSize: clamp(table.fontSize, 6, 13, d.table.fontSize),
      padding: clamp(table.padding, 0.3, 4, d.table.padding),
      showDescription: bool(table.showDescription, d.table.showDescription),
      showUnit: bool(table.showUnit, d.table.showUnit),
      qtyDecimals: Math.round(clamp(table.qtyDecimals, 0, 2, d.table.qtyDecimals)),
      singlePageMaxItems: Math.round(clamp(table.singlePageMaxItems, 1, 60, d.table.singlePageMaxItems)),
    },
    totals: {
      enabled: bool(totals.enabled, d.totals.enabled),
      labels: Object.fromEntries(TOTAL_FIELDS.map((k: TotalField) => [k, txt(totalLabels[k], 40) || d.totals.labels[k]])) as Record<TotalField, string>,
      currencyBefore: bool(totals.currencyBefore, d.totals.currencyBefore),
      showAmountInWords: bool(totals.showAmountInWords, d.totals.showAmountInWords),
      showTotalQty: bool(totals.showTotalQty, d.totals.showTotalQty),
      showDiscount: bool(totals.showDiscount, d.totals.showDiscount),
      discountLabel: totals.discountLabel === undefined ? d.totals.discountLabel : txt(totals.discountLabel, 40),
      currency: (CURRENCY_CODES as readonly string[]).includes(String(totals.currency))
        ? String(totals.currency) : d.totals.currency,
    },
    other: { notes: sectionOf('notes'), bank: sectionOf('bank'), terms: sectionOf('terms'), signature: sectionOf('signature') },
    paymentQr: normalizeQr(r.paymentQr, d.paymentQr),
    textStyles: Object.fromEntries(TEXT_STYLE_KEYS.map((k: TextStyleKey) => [k, normalizeTextStyle(rawText[k], d.textStyles[k])])) as Record<TextStyleKey, TemplateTextStyle>,
  };
}

let cachedDefault: QuoteTemplate | null = null;
function aliases(design: QuoteTemplateDesign, r: any, base: QuoteTemplate): Omit<QuoteTemplate, 'design' | 'schemaVersion'> {
  const labels = (key: keyof QuoteColumnLabels) => design.table.columns.find((c) => c.key === key)?.label || DEFAULT_LABELS[key];
  const footerText = stripHtml(design.footer.html);
  return {
    companyName: design.brand.companyName,
    companyBlock: design.brand.address,
    gstin: design.brand.gstin,
    logoUrl: design.brand.logoUrl,
    title: design.meta.title,
    columnLabels: {
      no: labels('no'), name: labels('name'), rate: labels('rate'), qty: labels('qty'), gst: labels('gst'), amount: labels('amount'),
    },
    defaultGstPct: clamp(r.defaultGstPct, 0, 100, base.defaultGstPct),
    gstMode: r.gstMode === 'inclusive' ? 'inclusive' : 'exclusive',
    validityDays: Math.round(clamp(r.validityDays, 1, 365, base.validityDays)),
    bankDetails: design.other.bank.text,
    terms: design.other.terms.text,
    footer: footerText || (r.footer === undefined ? base.footer : txt(r.footer, 300)),
    updatedAt: txt(r.updatedAt, 40),
    updatedBy: txt(r.updatedBy, 120),
  };
}

export function normalizeTemplate(raw: any): QuoteTemplate {
  const r = raw && typeof raw === 'object' ? raw : {};
  if (!cachedDefault) cachedDefault = DEFAULT_TEMPLATE;
  const base = cachedDefault;
  const design = normalizeDesign(r.design, r);
  // Legacy aliases win for their mapped fields - the new builder derives them
  // from design on save, while an older tab edits only the flat fields.
  if (typeof r.companyName === 'string' && txt(r.companyName, 120)) design.brand.companyName = txt(r.companyName, 120);
  if (typeof r.companyBlock === 'string') design.brand.address = txt(r.companyBlock, 800);
  if (typeof r.gstin === 'string') design.brand.gstin = txt(r.gstin, 30);
  if (typeof r.title === 'string' && txt(r.title, 40)) design.meta.title = txt(r.title, 40);
  if (typeof r.logoUrl === 'string') design.brand.logoUrl = safeImageUrl(r.logoUrl) || design.brand.logoUrl;
  if (typeof r.bankDetails === 'string') design.other.bank.text = txt(r.bankDetails, 3000);
  if (typeof r.terms === 'string') design.other.terms.text = txt(r.terms, 3000);
  if (r.columnLabels && typeof r.columnLabels === 'object') {
    for (const c of design.table.columns) {
      const label = txt((r.columnLabels as any)[c.key], 30);
      if (label) c.label = label;
    }
  }
  if (typeof r.footer === 'string' && !r.design) design.footer.html = plainToHtml(txt(r.footer, 3000));
  return { schemaVersion: 2, design, ...aliases(design, r, base) };
}