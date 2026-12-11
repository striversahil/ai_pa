// export.ts — the Customer Master download builder.
//
// A download is NOT the workspace payload: it carries the list-safe profile
// projection by default. The founder's 2026-12-10 rule adds opt-in depth
// (notes, business history, receivables, additional information) for root,
// while the historical 22-column selection stays the default and byte-identical.
// The field vocabulary lives in export-fields.ts; this file only serialises.
import type { ExportCustomer, ExportField } from './export-fields';
import {
  DEFAULT_EXPORT_FIELDS, exportFieldByKey, exportFieldText,
} from './export-fields';

export type ExportFormat = 'csv' | 'json' | 'tsv';
export const EXPORT_FORMATS: readonly ExportFormat[] = ['csv', 'json', 'tsv'];

function safeText(value: string): string {
  // Leading =, +, - and @ turn a CSV cell into a spreadsheet formula. The book
  // legitimately has +91 phones, so prefix those with an apostrophe instead of
  // dropping the data.
  return /^[=+\-@]/.test(value) ? "'" + value : value;
}

function csvCell(value: string, separator: string): string {
  const text = safeText(value).replace(/\r?\n/g, ' ').replace(/\r/g, ' ');
  if (separator === '\t') return text.replace(/\t/g, ' ');
  return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function selectedFields(keys?: string[]): ExportField[] {
  const wanted = keys && keys.length ? keys : DEFAULT_EXPORT_FIELDS;
  return wanted.map((key) => exportFieldByKey(key)).filter((field): field is ExportField => !!field);
}

function serialise(customer: ExportCustomer, fields: ExportField[]): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = field.value(customer);
    record[field.label] = raw === undefined ? null : raw;
  }
  return record;
}

export function exportFormat(value: unknown): ExportFormat {
  const format = String(value ?? '').trim().toLowerCase();
  return (EXPORT_FORMATS as string[]).includes(format) ? format as ExportFormat : 'csv';
}

export function exportFilename(format: ExportFormat, now = new Date()): string {
  return 'customer-master-' + now.toISOString().slice(0, 10) + '.' + format;
}

export interface BuiltExport {
  body: string;
  contentType: string;
}

/** Build one download body. JSON keeps structured values (history, outstanding
 *  and additional information objects); CSV/TSV render their readable text. */
export function buildCustomerExport(
  customers: ExportCustomer[],
  format: ExportFormat,
  keys?: string[],
): BuiltExport {
  const fields = selectedFields(keys);
  if (format === 'json') {
    return {
      body: JSON.stringify(customers.map((customer) => serialise(customer, fields)), null, 2),
      contentType: 'application/json; charset=utf-8',
    };
  }
  const separator = format === 'tsv' ? '\t' : ',';
  const lines = [fields.map((field) => csvCell(field.label, separator)).join(separator)];
  for (const customer of customers) {
    lines.push(fields.map((field) => csvCell(exportFieldText(field, customer), separator)).join(separator));
  }
  return {
    body: (format === 'csv' ? '\uFEFF' : '') + lines.join('\r\n') + '\r\n',
    contentType: format === 'tsv'
      ? 'text/tab-separated-values; charset=utf-8'
      : 'text/csv; charset=utf-8',
  };
}
