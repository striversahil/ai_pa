// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/template-columns.ts — the items table's column registry.
// Split out of template.ts (400-line rule). Mirror:
// founder-os_frontend/src/core-quote/template.ts#normalizeColumns.
//
// A column is BOUND to one stored line value (`key`), bound to a COMPUTED
// value (`compute`: Discount %, Discount amount, Amount before discount) or
// free text (neither). Computed columns need no new stored field — they read
// the line's rate, quantity and discount.
// ─────────────────────────────────────────────────────────────────────────────
import type { BoundColumnKey, TemplateColumn } from './types';
import { BOUND_COLUMN_KEYS } from './types';
import { bool, clamp, txt } from './coerce';

export type ColumnCompute = TemplateColumn['compute'];
export const COLUMN_COMPUTES: readonly ColumnCompute[] = ['discountPct', 'discountAmount', 'gross'];
export const MAX_TABLE_COLUMNS = 12;
export const MAX_CUSTOM_COLUMNS = 3;
export const DEFAULT_COMPUTE_LABEL: Record<Exclude<ColumnCompute, ''>, string> = {
  discountPct: 'Discount', discountAmount: 'Discount', gross: 'Gross Amount',
};

export const DEFAULT_COLUMNS: TemplateColumn[] = [
  { key: 'no', compute: '', label: 'Items No.', visible: true, width: 8, align: '' },
  { key: 'name', compute: '', label: 'Item Name', visible: true, width: 40, align: '' },
  { key: 'qty', compute: '', label: 'Qty', visible: true, width: 10, align: '' },
  { key: 'rate', compute: '', label: 'Rate', visible: true, width: 14, align: '' },
  { key: 'gst', compute: '', label: 'GST', visible: true, width: 8, align: '' },
  { key: 'amount', compute: '', label: 'Amount', visible: true, width: 20, align: '' },
];
const ALIGNS = ['left', 'center', 'right'] as const;
const alignOf = (v: unknown): TemplateColumn['align'] =>
  (ALIGNS as readonly string[]).includes(String(v)) ? (v as TemplateColumn['align']) : '';

export const DEFAULT_COLUMN = (key: BoundColumnKey): TemplateColumn => DEFAULT_COLUMNS.find((c) => c.key === key)!;
export const isBound = (v: unknown): v is BoundColumnKey => BOUND_COLUMN_KEYS.includes(String(v) as BoundColumnKey);

/**
 * Table columns in print order. The six standard keys always exist (a hidden
 * one stays available to the Labels panel), custom columns are capped and a
 * repeated computed column is dropped rather than printed twice.
 */
export function normalizeColumns(raw: any, legacyLabels: any): TemplateColumn[] {
  const list = Array.isArray(raw) ? raw : [];
  const bound = new Map<BoundColumnKey, TemplateColumn>();
  const computed = new Map<string, TemplateColumn>();
  const custom: TemplateColumn[] = [];
  for (const item of list) {
    const key = String(item?.key ?? '');
    const compute = COLUMN_COMPUTES.includes(item?.compute) ? String(item.compute) : '';
    if (compute) {
      if (computed.has(compute)) continue;
      computed.set(compute, {
        key: '', compute: compute as ColumnCompute,
        label: txt(item?.label, 30) || DEFAULT_COMPUTE_LABEL[compute as Exclude<ColumnCompute, ''>],
        visible: bool(item?.visible, true),
        width: clamp(item?.width, 2, 40, 8),
        align: alignOf(item?.align),
      });
      continue;
    }
    if (isBound(key)) {
      if (bound.has(key)) continue;
      const d = DEFAULT_COLUMN(key);
      bound.set(key, {
        key, compute: '',
        label: txt(item?.label, 30) || d.label,
        visible: bool(item?.visible, true),
        width: clamp(item?.width, 2, 80, d.width),
        align: alignOf(item?.align),
      });
      continue;
    }
    if (key || custom.length >= MAX_CUSTOM_COLUMNS) continue;
    custom.push({
      key: '', compute: '', label: txt(item?.label, 30), visible: bool(item?.visible, true),
      width: clamp(item?.width, 3, 60, 10), align: alignOf(item?.align),
    });
  }
  const out: TemplateColumn[] = [];
  for (const item of list) {
    const key = String(item?.key ?? '');
    const compute = String(item?.compute ?? '');
    const col = compute ? computed.get(compute) : isBound(key) ? bound.get(key) : undefined;
    if (!col || out.includes(col)) continue;
    out.push(col);
    if (custom.includes(col)) custom.splice(custom.indexOf(col), 1);
  }
  for (const c of computed.values()) if (!out.includes(c)) out.push(c);
  for (const c of bound.values()) if (!out.includes(c)) out.push(c);
  // A standard column the saved design never mentioned comes back before any
  // custom column, so the six known keys stay together.
  for (const k of BOUND_COLUMN_KEYS) if (!out.includes(bound.get(k)!) && !out.some((c) => c.key === k)) out.push({ ...DEFAULT_COLUMN(k) });
  for (const c of custom) if (!out.includes(c)) out.push(c);
  const cols = out.length > MAX_TABLE_COLUMNS ? out.filter((c, i) => i < MAX_TABLE_COLUMNS || !c.visible) : out;
  if (!cols.some((c) => c.visible)) cols[0].visible = true;
  for (const key of BOUND_COLUMN_KEYS) {
    if (legacyLabels && typeof legacyLabels[key] === 'string') {
      const c = cols.find((x) => x.key === key)!;
      c.label = txt(legacyLabels[key], 30) || c.label;
    }
  }
  return cols;
}