// order-sheet-render.ts — pure HTML renderer for Product Order Sheets.
// Resolves the selected type's required specs with the shared spec-conditions
// math (never exposing the formula), renders form controls + type media into
// the editable HTML/CSS base template, and escapes every product value.
import { requiredKeys, type SpecCondition } from './spec-conditions';
import { DEFAULT_CONTACT_FOOTER } from './order-sheet-template-pure';
import type { LiveProduct } from './catalog-live';
import type { AttachmentRow } from './attachments';

export interface OrderSheetRenderInput {
  product: LiveProduct;
  attachments: AttachmentRow[];
  template: string;
  /** Selected value of the product's typeSpecKey; empty = General/first. */
  type?: string;
  /** Origin used for the logo URL. */
  baseUrl?: string;
}

export interface OrderSheetRenderResult {
  html: string;
  selectedType: string;
  typeSpecKey: string;
  typeSpecLabel: string;
  typeChoices: string[];
}

const esc = (v: unknown): string => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const orderSheetChoiceLabel = (v: string) => String(v ?? '').replace(/_/g, ' ');

export function orderSheetVariants(product: LiveProduct): { typeSpecKey: string; typeSpecLabel: string; choices: string[] } {
  const key = String(product.typeSpecKey ?? '');
  const prop = key ? product.props?.[key] : null;
  const choices = Array.isArray(prop?.enum) ? prop.enum.map(String) : [];
  return { typeSpecKey: choices.length ? key : '', typeSpecLabel: choices.length ? String(prop?.label ?? key) : '', choices };
}

function mediaSrc(att: AttachmentRow): string {
  if (att.kind === 'image') return att.previewUrl || att.url || '';
  if (att.provider === 'drive' && att.previewUrl) return att.previewUrl;
  return '';
}

function mediaHtml(list: AttachmentRow[], emptyText: string): string {
  const renderable = list.filter((a) => mediaSrc(a));
  if (!renderable.length) {
    const other = list[0];
    return other
      ? `<a href="${esc(other.openUrl || other.url)}" target="_blank" rel="noreferrer" class="muted">${esc(other.title)}</a>`
      : `<div class="muted">${esc(emptyText)}</div>`;
  }
  return renderable.map((a) => `<img src="${esc(mediaSrc(a))}" alt="${esc(a.title)}" loading="lazy" />`).join('');
}

function videoHtml(list: AttachmentRow[]): string {
  if (!list.length) return '<div class="muted">No product video attached for this type.</div>';
  return list.map((att) => {
    const href = att.openUrl || att.url;
    if (att.kind === 'video' && att.source === 'upload' && att.url) {
      return `<video src="${esc(att.url)}" controls preload="metadata"></video>`;
    }
    const thumb = att.previewUrl ? `<img src="${esc(att.previewUrl)}" alt="" />` : '';
    return `<a class="videoLink" href="${esc(href)}" target="_blank" rel="noreferrer">${thumb}<span>${esc(att.title)}</span></a>`;
  }).join('');
}

function customHtml(list: AttachmentRow[]): string {
  if (!list.length) return '';
  return `<div class="collateralTitle">Additional attachments</div>` + list.map((att) =>
    `<div class="collateralItem"><span class="tag">${esc(att.roleLabel || 'Custom')}</span>` +
    `<a href="${esc(att.openUrl || att.url)}" target="_blank" rel="noreferrer">${esc(att.title)}</a></div>`
  ).join('');
}

function inputHtml(key: string, prop: LiveProduct['props'][string]): string {
  const choices = Array.isArray(prop.enum) ? prop.enum.map(String) : [];
  const name = `spec_${key}`;
  if (choices.length) {
    const dflt = prop.default !== undefined ? String(prop.default) : '';
    return `<select name="${esc(name)}" data-spec-key="${esc(key)}"><option value="">Choose</option>${choices
      .map((c) => `<option value="${esc(c)}"${c === dflt ? ' selected' : ''}>${esc(orderSheetChoiceLabel(c))}</option>`).join('')}</select>`;
  }
  if (prop.type === 'boolean') {
    return `<select name="${esc(name)}" data-spec-key="${esc(key)}"><option value="">Choose</option><option value="true">Yes</option><option value="false">No</option></select>`;
  }
  if (prop.type === 'number' || prop.type === 'integer') {
    const min = typeof prop.min === 'number' ? ` min="${prop.min}"` : '';
    const max = typeof prop.max === 'number' ? ` max="${prop.max}"` : '';
    const dflt = prop.default !== undefined ? ` value="${esc(prop.default)}"` : '';
    return `<input type="number" step="${prop.type === 'integer' ? '1' : 'any'}" name="${esc(name)}" data-spec-key="${esc(key)}"${min}${max}${dflt} placeholder="Enter value" />`;
  }
  const dflt = prop.default !== undefined ? ` value="${esc(prop.default)}"` : '';
  return `<input type="text" name="${esc(name)}" data-spec-key="${esc(key)}"${dflt} placeholder="Enter value" />`;
}

function rowHtml(no: number, key: string, prop: LiveProduct['props'][string]): string {
  const label = String(prop.label ?? key);
  const note = String((prop as any).guideNote ?? '').trim();
  const noteHtml = note ? `<div class="specNote">${esc(note)}</div>` : '';
  return `<tr><td>${no}</td><td><div class="specName">${esc(label)}</div>${noteHtml}</td>` +
    `<td>${inputHtml(key, prop)}</td><td class="missBox"><input type="checkbox" name="missing_${esc(key)}" aria-label="Missing ${esc(label)}" /></td></tr>`;
}

function buildSpecRows(product: LiveProduct, selectedType: string, typeSpecKey: string): string {
  const props = product.props ?? {};
  const contract = { props, required: product.required ?? [], conditions: (product.conditions ?? []) as SpecCondition[] };
  const doc = typeSpecKey && selectedType ? { [typeSpecKey]: selectedType } : {};
  const required = new Set(requiredKeys(contract, doc));
  const orderedKeys = Object.keys(props).filter((k) => k !== typeSpecKey);
  const requiredKeysList = orderedKeys.filter((k) => required.has(k));
  const optionalKeysList = orderedKeys.filter((k) => !required.has(k));
  const out: string[] = [];
  let n = 1;
  if (requiredKeysList.length) {
    out.push('<tr class="section"><td colspan="4">Must have</td></tr>');
    for (const key of requiredKeysList) out.push(rowHtml(n++, key, props[key]));
  }
  if (optionalKeysList.length) {
    out.push('<tr class="section"><td colspan="4">Optional</td></tr>');
    for (const key of optionalKeysList) out.push(rowHtml(n++, key, props[key]));
  }
  if (!out.length) out.push('<tr><td colspan="4" class="muted">No specs configured for this product.</td></tr>');
  return out.join('');
}

export function renderOrderSheet(input: OrderSheetRenderInput): OrderSheetRenderResult {
  const { product, attachments, template, baseUrl = '' } = input;
  const variants = orderSheetVariants(product);
  const selectedType = variants.typeSpecKey
    ? (input.type && variants.choices.includes(input.type) ? input.type : variants.choices[0] ?? '')
    : '';
  const typeSpecKey = variants.typeSpecKey;

  const scoped = typeSpecKey
    ? attachments.filter((a) => a.specKey === typeSpecKey && a.specValue === selectedType)
    : attachments.filter((a) => !a.specKey && !a.specValue);
  const images = scoped.filter((a) => !!mediaSrc(a));
  const videos = scoped.filter((a) => a.role === 'video');
  const custom = scoped.filter((a) => a.role === 'custom');
  let diagrams = scoped.filter((a) => a.role === 'diagram');
  let photos = scoped.filter((a) => a.role === 'photo');
  if (!diagrams.length && !photos.length) {
    photos = images.slice(0, 1);
    diagrams = images.slice(1);
  } else {
    if (!photos.length) photos = images.filter((a) => !diagrams.includes(a)).slice(0, 1);
    if (!diagrams.length) diagrams = images.filter((a) => !photos.includes(a));
  }

  const variantTabs = variants.choices.length
    ? variants.choices.map((v) => `<span class="variant${v === selectedType ? ' active' : ''}">${esc(orderSheetChoiceLabel(v))}</span>`).join('')
    : '<span class="variant active">General</span>';
  const logoUrl = `${String(baseUrl || '').replace(/\/$/, '')}/bui_logo.png`;

  const values: Record<string, string> = {
    logo_url: logoUrl,
    product_name: esc(product.label),
    product_key: esc(product.key),
    category: esc(product.category),
    variant_tabs: variantTabs,
    variant_label: esc(selectedType ? orderSheetChoiceLabel(selectedType) : 'General'),
    diagram_html: mediaHtml(diagrams, 'No measurement diagram attached for this type.'),
    photo_html: mediaHtml(photos, 'No product photo attached for this type.'),
    video_html: videoHtml(videos),
    custom_html: customHtml(custom),
    spec_rows_html: buildSpecRows(product, selectedType, typeSpecKey),
    contact_footer: DEFAULT_CONTACT_FOOTER,
  };
  let html = String(template ?? '');
  for (const [key, value] of Object.entries(values)) html = html.split(`{{${key}}}`).join(value);
  return { html, selectedType, typeSpecKey, typeSpecLabel: variants.typeSpecLabel, typeChoices: variants.choices };
}
