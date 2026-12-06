// export.ts — the Customer Master download.
//
// A download is NOT the workspace payload: it carries the list-safe profile
// projection only. Business history, notes, duplicate-review state, ownership,
// pipeline and estimate/order counters are deliberately absent, so exporting a
// client can never leak the internal book (or turn a CSV into a history dump).
// Only appointed editors (or the sales-head/root) reach this builder — the
// route checks requireEdit before calling it.
import type { MasterCustomer } from './types';

export type ExportFormat = 'csv' | 'json' | 'tsv';
export const EXPORT_FORMATS: readonly ExportFormat[] = ['csv', 'json', 'tsv'];

type ExportField = {
  label: string;
  value: (customer: MasterCustomer) => string | string[];
};

const list = (values: string[]) => values.filter(Boolean).join('; ');
const contacts = (customer: MasterCustomer) => customer.secondaryContacts
  .map((contact) => {
    const name = [contact.name, contact.designation].filter(Boolean).join(' — ');
    return [name, list(contact.phones)].filter(Boolean).join(': ');
  })
  .filter(Boolean)
  .join(' | ');

const FIELDS: ExportField[] = [
  { label: 'Customer ID', value: (c) => c.zohoCustomerId || c.id },
  { label: 'Company', value: (c) => c.company || c.name },
  { label: 'Client Type', value: (c) => c.customerType },
  { label: 'Client Types', value: (c) => list(c.customerTypes) },
  { label: 'Status', value: (c) => c.status },
  { label: 'Country', value: (c) => c.country },
  { label: 'State / Province', value: (c) => c.state },
  { label: 'City', value: (c) => c.city },
  { label: 'Pincode', value: (c) => c.pincode },
  { label: 'Zone', value: (c) => c.zone },
  { label: 'Contact Person', value: (c) => c.contact },
  { label: 'Designation', value: (c) => c.designation },
  { label: 'Phone', value: (c) => list(c.phones) },
  { label: 'Email', value: (c) => list(c.emails) },
  { label: 'GSTIN', value: (c) => c.gstin },
  { label: 'Additional Contacts', value: contacts },
  { label: 'Billing Address', value: (c) => c.billingAddress },
  { label: 'Shipping Address', value: (c) => c.shippingAddress },
  { label: 'Office Address', value: (c) => c.officeAddress },
  { label: 'Factory Address', value: (c) => c.factoryAddress },
  { label: 'Latitude', value: (c) => c.latitude },
  { label: 'Longitude', value: (c) => c.longitude },
];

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

function serialise(customer: MasterCustomer): Record<string, string> {
  const record: Record<string, string> = {};
  for (const field of FIELDS) {
    const raw = field.value(customer);
    record[field.label] = Array.isArray(raw) ? raw.join('; ') : raw;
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

/** Build one download body. The JSON shape is the same flat record set as CSV:
 *  no nested history, no internal notes, no per-row audit metadata. */
export function buildCustomerExport(customers: MasterCustomer[], format: ExportFormat): BuiltExport {
  if (format === 'json') {
    return {
      body: JSON.stringify(customers.map(serialise), null, 2),
      contentType: 'application/json; charset=utf-8',
    };
  }
  const separator = format === 'tsv' ? '\t' : ',';
  const lines = [FIELDS.map((field) => csvCell(field.label, separator)).join(separator)];
  for (const customer of customers) {
    lines.push(FIELDS.map((field) => {
      const raw = field.value(customer);
      return csvCell(Array.isArray(raw) ? raw.join('; ') : raw, separator);
    }).join(separator));
  }
  return {
    body: (format === 'csv' ? '\uFEFF' : '') + lines.join('\r\n') + '\r\n',
    contentType: format === 'tsv'
      ? 'text/tab-separated-values; charset=utf-8'
      : 'text/csv; charset=utf-8',
  };
}
