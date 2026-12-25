// customer-schema.ts — customer-type additional-information schemas.
//
// ONE schema per client type (the same base the sales-head rules use, e.g.
// Flour Mill or Conveyor Belt), authored from the Sales Controller. A
// customer whose type is Flour Mill records the Flour Mill fields; a customer
// that is BOTH Flour Mill and Conveyor Belt records the UNION of both schemas
// (never an intersection — every type the client falls in is asked).
//
// Pure: no I/O, no globals. Mirrored by frontend/src/master-data/extra.ts
// (normalizeExtraValues / sectionsForTypes) — change both together; guard
// `master-customer-schema` compares them.

/** Field kinds the drawer knows how to render and the server knows how to
 * typecheck. `rows` is a repeatable group (machines, contacts, …): the value
 * is an array of objects each keyed by the subfield key. */
export type CustomerFieldType =
  | 'text' | 'textarea' | 'number' | 'select' | 'multiselect' | 'date' | 'boolean' | 'rows';

export interface CustomerFieldDef {
  key: string;
  label: string;
  type: CustomerFieldType;
  /** Display-only suffix (ton/day, mm, ft) — never part of the value. */
  unit?: string;
  options?: string[];
  min?: number | null;
  max?: number | null;
  required: boolean;
  help?: string;
  /** Subfields for type=rows (one nesting level, never rows inside rows). */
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
export const MAX_ROW_ENTRIES = 50;
export const MAX_CUSTOMER_TYPES = 10;

const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
const CONTROL_TYPES: CustomerFieldType[] = [
  'text', 'textarea', 'number', 'select', 'multiselect', 'date', 'boolean', 'rows',
];
const ROW_TYPES: CustomerFieldType[] = ['text', 'textarea', 'number', 'select', 'date', 'boolean'];

function text(v: unknown, max = 200): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function block(v: unknown, max = 2000): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\r\n/g, '\n').trim().slice(0, max);
}

function optionList(raw: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const list = Array.isArray(raw) ? raw : [];
  for (const v of list) {
    const s = text(v, 80);
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= MAX_FIELD_OPTIONS) break;
  }
  return out;
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function isIsoDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** One field definition → normalized copy + human error messages. */
function normalizeField(
  raw: any,
  opts: { path: string; allowRows: boolean },
): { field: CustomerFieldDef | null; errors: string[] } {
  const { path, allowRows } = opts;
  const errors: string[] = [];
  const key = text(raw?.key, 40).toLowerCase();
  if (!KEY_RE.test(key)) errors.push(path + ': key must look like capacity_per_day');
  const label = text(raw?.label, 80);
  if (!label) errors.push(path + ': label is required');
  const rawType = text(raw?.type, 20).toLowerCase();
  const allowed = allowRows ? CONTROL_TYPES : ROW_TYPES;
  if (!allowed.includes(rawType as CustomerFieldType)) {
    errors.push(path + ': type must be one of ' + allowed.join(', '));
  }
  const type = (allowed.includes(rawType as CustomerFieldType) ? rawType : 'text') as CustomerFieldType;
  const unit = text(raw?.unit, 24);
  const help = block(raw?.help, 200);
  const required = raw?.required === true;
  const options = type === 'select' || type === 'multiselect' ? optionList(raw?.options) : [];
  if ((type === 'select' || type === 'multiselect') && options.length === 0) {
    errors.push(path + ': a ' + type + ' needs at least one option');
  }
  const min = type === 'number' ? numOrNull(raw?.min) : null;
  const max = type === 'number' ? numOrNull(raw?.max) : null;
  if (min !== null && max !== null && min > max) errors.push(path + ': min cannot exceed max');
  let fields: CustomerFieldDef[] | undefined;
  if (type === 'rows') {
    if (!allowRows) errors.push(path + ': rows cannot nest inside rows');
    const list = Array.isArray(raw?.fields) ? raw.fields : [];
    if (list.length === 0) errors.push(path + ': a rows field needs subfields');
    if (list.length > MAX_ROW_FIELDS) errors.push(path + ': at most ' + MAX_ROW_FIELDS + ' subfields');
    fields = [];
    const seen = new Set<string>();
    list.slice(0, MAX_ROW_FIELDS).forEach((sub: any, i: number) => {
      const r = normalizeField(sub, { path: path + ' subfield ' + (i + 1), allowRows: false });
      errors.push(...r.errors);
      if (!r.field) return;
      if (seen.has(r.field.key)) errors.push(path + ': duplicate subfield key ' + r.field.key);
      seen.add(r.field.key);
      fields!.push(r.field);
    });
  }
  if (errors.length > 0) return { field: null, errors };
  const field: CustomerFieldDef = { key, label, type, required };
  if (unit) field.unit = unit;
  if (help) field.help = help;
  if (options.length > 0) field.options = options;
  if (min !== null) field.min = min;
  if (max !== null) field.max = max;
  if (fields) field.fields = fields;
  return { field, errors };
}

/** One customer-type schema (Controller PUT body) → normalized or errors. */
export function normalizeTypeSchema(raw: any): { schema: CustomerTypeSchema | null; errors: string[] } {
  const errors: string[] = [];
  const typeKey = text(raw?.typeKey, 80);
  if (!typeKey) errors.push('typeKey is required');
  const label = text(raw?.label, 80) || typeKey;
  const rawSections = Array.isArray(raw?.sections) ? raw.sections : [];
  if (rawSections.length > MAX_SCHEMA_SECTIONS) {
    errors.push('at most ' + MAX_SCHEMA_SECTIONS + ' sections per client type');
  }
  const sections: CustomerSectionDef[] = [];
  const sectionKeys = new Set<string>();
  const fieldKeys = new Set<string>();
  rawSections.slice(0, MAX_SCHEMA_SECTIONS).forEach((sec: any, i: number) => {
    const path = 'section ' + (i + 1);
    const key = text(sec?.key, 40).toLowerCase();
    const title = text(sec?.title, 80);
    if (!KEY_RE.test(key)) errors.push(path + ': key must look like client_factory');
    else if (sectionKeys.has(key)) errors.push(path + ': duplicate section key ' + key);
    else sectionKeys.add(key);
    if (!title) errors.push(path + ': title is required');
    const rawFields = Array.isArray(sec?.fields) ? sec.fields : [];
    if (rawFields.length > MAX_SECTION_FIELDS) errors.push(path + ': at most ' + MAX_SECTION_FIELDS + ' fields');
    const fields: CustomerFieldDef[] = [];
    rawFields.slice(0, MAX_SECTION_FIELDS).forEach((f: any, j: number) => {
      const r = normalizeField(f, { path: path + ' field ' + (j + 1), allowRows: true });
      errors.push(...r.errors);
      if (!r.field) return;
      if (fieldKeys.has(r.field.key)) errors.push(path + ': duplicate field key ' + r.field.key);
      fieldKeys.add(r.field.key);
      fields.push(r.field);
    });
    if (KEY_RE.test(key) && title) sections.push({ key, title, fields });
  });
  if (errors.length > 0 || !typeKey) return { schema: null, errors };
  return { schema: { typeKey, label, sections }, errors };
}

/** Stored sectionsJson → schema, tolerating junk from an older rule set. */
export function parseStoredSections(typeKey: string, label: string, json: unknown): CustomerTypeSchema {
  let raw: any = [];
  try {
    raw = typeof json === 'string' ? JSON.parse(json || '[]') : json;
  } catch { raw = []; }
  const parsed = normalizeTypeSchema({ typeKey, label, sections: Array.isArray(raw) ? raw : [] });
  return parsed.schema ?? { typeKey, label: typeKey, sections: [] };
}

/** Client types for a customer — trimmed, deduped (case-insensitive), capped,
 * falling back to the stored primary type. */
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

/** Parse a stored customerTypesJson (or fall back to the primary type). */
export function customerTypesFromRow(row: any): string[] {
  let raw: any = [];
  try {
    raw = JSON.parse(String(row?.customerTypesJson ?? '') || '[]');
  } catch { raw = []; }
  return normalizeCustomerTypes(raw, String(row?.customerTypeBase ?? ''));
}

/** Display string for the legacy single customerType column. */
export function customerTypeLabel(types: string[], tag: string): string {
  const base = types.filter(Boolean).join(' + ');
  const t = text(tag, 20).toUpperCase();
  return t ? base + ' ' + t : base;
}

/** UNION of the selected types schemas (first type wins a shared section
 * key; a field key is never asked twice). A multi-type client must record
 * what EACH of its types requires. */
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

function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

/** Typecheck submitted additional information against the union schema.
 * Unknown keys are dropped (never stored), option values must be members,
 * numbers honour min/max and required fields must be non-empty when the
 * caller asks for it. Required is a FIELD-STAFF collection rule; Customer
 * Master saves pass `enforceRequired: false` so tagging a client type never
 * forces fields Sales did not collect. Returns the cleaned values plus one
 * message per violation (the drawer renders them). */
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

/** Stored extras object (never an array/null). */
export function mergeExtraValues(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}
