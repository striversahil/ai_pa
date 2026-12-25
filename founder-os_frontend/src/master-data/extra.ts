// extra.ts — FE mirror of modules/master-data/customer-schema.ts (pure).
//
// The drawer renders the UNION of the selected client types' schemas and
// typechecks every answer before it reaches the wire; the worker re-runs the
// SAME rules server-side (never trust the browser). Keep this file free of
// fetch/React: guard `master-customer-schema` compares it with the backend.

export type CustomerFieldType =
  | 'text' | 'textarea' | 'number' | 'select' | 'multiselect' | 'date' | 'boolean' | 'rows';

export interface CustomerFieldDef {
  key: string;
  label: string;
  type: CustomerFieldType;
  unit?: string;
  options?: string[];
  min?: number | null;
  max?: number | null;
  required: boolean;
  help?: string;
  fields?: CustomerFieldDef[];
}

export interface CustomerSectionDef {
  key: string;
  title: string;
  fields: CustomerFieldDef[];
}

export interface CustomerTypeSchema {
  typeKey: string;
  label: string;
  sections: CustomerSectionDef[];
}

export const MAX_SCHEMA_SECTIONS = 12;
export const MAX_SECTION_FIELDS = 40;
export const MAX_ROW_FIELDS = 25;
export const MAX_FIELD_OPTIONS = 40;
export const MAX_CUSTOMER_TYPES = 10;
export const MAX_ROW_ENTRIES = 50;

function text(v: unknown, max = 200): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function block(v: unknown, max = 2000): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\r\n/g, '\n').trim().slice(0, max);
}

function isIsoDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

function cleanScalar(type: CustomerFieldType, raw: unknown): { value: unknown; error: string } {
  if (type === 'text' || type === 'textarea') {
    const v = type === 'textarea' ? block(raw, 1000) : text(raw, 200);
    return { value: v, error: '' };
  }
  if (type === 'number') {
    if (raw === null || raw === undefined || String(raw).trim() === '') return { value: null, error: '' };
    const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, '').trim());
    if (!Number.isFinite(n)) return { value: null, error: 'must be a number' };
    return { value: n, error: '' };
  }
  if (type === 'date') {
    const v = text(raw, 10);
    if (!v) return { value: '', error: '' };
    return { value: v, error: isIsoDay(v) ? '' : 'must be a valid date (YYYY-MM-DD)' };
  }
  if (type === 'boolean') {
    if (raw === true || raw === 1) return { value: true, error: '' };
    if (raw === false || raw === 0) return { value: false, error: '' };
    const s = text(raw, 10).toLowerCase();
    if (!s) return { value: null, error: '' };
    if (['true', 'yes', '1', 'on'].includes(s)) return { value: true, error: '' };
    if (['false', 'no', '0', 'off'].includes(s)) return { value: false, error: '' };
    return { value: null, error: 'must be yes or no' };
  }
  if (type === 'select') return { value: text(raw, 80), error: '' };
  if (type === 'multiselect') {
    const list = Array.isArray(raw) ? raw : text(raw, 500).split(/[,;\n]/);
    const out: string[] = [];
    const seen = new Set<string>();
    for (const v of list) {
      const s = text(v, 80);
      if (!s || seen.has(s.toLowerCase())) continue;
      seen.add(s.toLowerCase());
      out.push(s);
    }
    return { value: out, error: '' };
  }
  return { value: raw, error: '' };
}

/** Client types for a customer — trimmed, deduped, capped, primary fallback. */
export function normalizeCustomerTypes(raw: unknown, fallback = ''): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string' ? raw.split(/[,;|+]/) : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of [...list, fallback]) {
    const s = text(v, 80);
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= MAX_CUSTOMER_TYPES) break;
  }
  return out;
}

export function customerTypesFromRow(row: any): string[] {
  let raw: any = [];
  try {
    raw = JSON.parse(String(row?.customerTypesJson ?? '') || '[]');
  } catch { raw = []; }
  return normalizeCustomerTypes(raw, String(row?.customerTypeBase ?? ''));
}

/** UNION of the selected types' sections (first type wins a shared section
 * key; a field key is never asked twice). */
export function sectionsForTypes(
  schemas: CustomerTypeSchema[],
  typeKeys: string[],
): CustomerSectionDef[] {
  const out: CustomerSectionDef[] = [];
  const seenFields = new Set<string>();
  const lower = new Map(schemas.map((s) => [s.typeKey.toLowerCase(), s]));
  for (const key of typeKeys) {
    const schema = lower.get(String(key ?? '').trim().toLowerCase());
    if (!schema) continue;
    for (const sec of schema.sections) {
      let target = out.find((s) => s.key === sec.key);
      if (!target) {
        target = { key: sec.key, title: sec.title, fields: [] };
        out.push(target);
      }
      for (const f of sec.fields) {
        if (seenFields.has(f.key)) continue;
        seenFields.add(f.key);
        target.fields.push(f);
      }
    }
  }
  return out;
}

/** Typecheck answers against the union schema — same messages as the worker.
 * `enforceRequired: false` is the Customer Master mode: required fields are a
 * field-staff collection rule, never a gate on tagging/editing a client. */
export function normalizeExtraValues(
  sections: CustomerSectionDef[],
  raw: unknown,
  opts: { enforceRequired?: boolean } = {},
): { values: Record<string, unknown>; errors: string[] } {
  const enforceRequired = opts.enforceRequired !== false;
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const values: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const sec of sections) {
    for (const field of sec.fields) {
      const has = Object.prototype.hasOwnProperty.call(input, field.key);
      const fieldRaw = has ? input[field.key] : undefined;
      if (field.type === 'rows') {
        const list = Array.isArray(fieldRaw) ? fieldRaw : [];
        if (list.length > MAX_ROW_ENTRIES) {
          errors.push(field.label + ': at most ' + MAX_ROW_ENTRIES + ' rows');
          continue;
        }
        const rows: Array<Record<string, unknown>> = [];
        list.forEach((entry, i) => {
          const src = entry && typeof entry === 'object' && !Array.isArray(entry) ? entry as Record<string, unknown> : {};
          const row: Record<string, unknown> = {};
          let touched = false;
          for (const sub of field.fields ?? []) {
            const r = cleanScalar(sub.type, src[sub.key]);
            const where = field.label + ' row ' + (i + 1) + ' — ' + sub.label;
            if (r.error) { errors.push(where + ': ' + r.error); touched = true; continue; }
            if (sub.type === 'select' && !isEmptyValue(r.value) && sub.options && !sub.options.includes(String(r.value))) {
              errors.push(where + ': ' + String(r.value) + ' is not an allowed option');
              touched = true;
              continue;
            }
            if (sub.type === 'number' && typeof r.value === 'number') {
              if (sub.min !== null && sub.min !== undefined && r.value < sub.min) {
                errors.push(where + ': must be at least ' + sub.min); touched = true;
              }
              if (sub.max !== null && sub.max !== undefined && r.value > sub.max) {
                errors.push(where + ': must be at most ' + sub.max); touched = true;
              }
            }
            if (enforceRequired && sub.required && isEmptyValue(r.value)) {
              errors.push(where + ' is required');
              touched = true;
              continue;
            }
            if (!isEmptyValue(r.value)) touched = true;
            row[sub.key] = r.value;
          }
          if (touched) rows.push(row);
        });
        if (enforceRequired && field.required && rows.length === 0) errors.push(field.label + ' is required');
        values[field.key] = rows;
        continue;
      }
      const r = cleanScalar(field.type, fieldRaw);
      if (r.error) { errors.push(field.label + ': ' + r.error); continue; }
      if (field.type === 'select' && !isEmptyValue(r.value) && field.options && !field.options.includes(String(r.value))) {
        errors.push(field.label + ': ' + String(r.value) + ' is not an allowed option');
        continue;
      }
      if (field.type === 'number' && typeof r.value === 'number') {
        if (field.min !== null && field.min !== undefined && r.value < field.min) {
          errors.push(field.label + ': must be at least ' + field.min + (field.unit ? ' ' + field.unit : ''));
          continue;
        }
        if (field.max !== null && field.max !== undefined && r.value > field.max) {
          errors.push(field.label + ': must be at most ' + field.max + (field.unit ? ' ' + field.unit : ''));
          continue;
        }
      }
      if (enforceRequired && field.required && isEmptyValue(r.value)) {
        errors.push(field.label + ' is required');
        continue;
      }
      values[field.key] = r.value;
    }
  }
  return { values, errors };
}

export function mergeExtraValues(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}
