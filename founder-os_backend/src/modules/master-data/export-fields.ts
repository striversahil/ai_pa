// export-fields.ts — the ONE Customer Master export field registry.
//
// The download has always been the lean 22-column profile; the founder's
// 2026-12-10 rule keeps those exact defaults while letting root pick extra
// depth (location detail, notes, business history, receivables, additional
// information). The UI reads this registry from GET /export/fields, so labels
// and defaults can never drift between the browser and the builder.
//
// `value` is the JSON-safe value; `text` is the CSV/TSV cell rendering. A
// strict default export stays byte-identical to the pre-registry projection.
import type { BusinessHistory, CustomerUnit, MasterCustomer } from './types';
import type { CustomerAgeingRow } from '../../automations/debtors-tracker/types-parts/types';

export interface ExportOutstanding {
  matched: boolean;
  customer: CustomerAgeingRow | null;
}

/** One row handed to the export builder (list columns plus opt-in detail). */
export interface ExportCustomer extends MasterCustomer {
  notes?: string;
  extra?: Record<string, unknown>;
  businessHistory?: BusinessHistory;
  outstanding?: ExportOutstanding | null;
  units?: CustomerUnit[];
}

/** Canonical import-ready unit shape: only non-null overrides are emitted so
 *  a round-trip never turns inherited company defaults into unit overrides. */
function exportUnit(unit: CustomerUnit) {
  const o = unit.overrides;
  const overrides: Record<string, unknown> = {};
  if (o.contactPerson !== null) overrides.contactPerson = o.contactPerson;
  if (o.designation !== null) overrides.designation = o.designation;
  if (o.phones !== null) overrides.phones = o.phones;
  if (o.emails !== null) overrides.emails = o.emails;
  if (o.secondaryContacts !== null) overrides.secondaryContacts = o.secondaryContacts;
  if (o.gstin !== null) overrides.gstin = o.gstin;
  if (o.notes !== null) overrides.notes = o.notes;
  if (o.shippingAddress !== null) overrides.shippingAddress = o.shippingAddress;
  if (o.billingAddress !== null) overrides.billingAddress = o.billingAddress;
  if (o.officeAddress !== null) overrides.officeAddress = o.officeAddress;
  if (o.factoryAddress !== null) overrides.factoryAddress = o.factoryAddress;
  if (o.extra !== null) overrides.extra = o.extra;
  return {
    'Unit ID': unit.id,
    'Unit Name': unit.name,
    Country: unit.country,
    State: unit.state,
    District: unit.district,
    Pincode: unit.pincode,
    Latitude: unit.latitude,
    Longitude: unit.longitude,
    Overrides: overrides,
  };
}

function unitsText(customer: ExportCustomer): string {
  return (customer.units ?? [])
    .map((u) => [u.name, u.district, u.state].filter(Boolean).join(' — '))
    .filter(Boolean)
    .join(' | ');
}

export type ExportFieldValue = string | number | null | BusinessHistory | Record<string, unknown> | unknown[];

export interface ExportField {
  key: string;
  label: string;
  /** True = part of the historical default download. */
  defaults: boolean;
  value: (customer: ExportCustomer) => ExportFieldValue;
  /** Human cell text for CSV/TSV (JSON keeps `value`). */
  text?: (customer: ExportCustomer) => string;
}

export interface ExportFieldGroup {
  key: string;
  label: string;
  hint: string;
  fields: ExportField[];
}

const list = (values: string[]) => values.filter(Boolean).join('; ');

const contacts = (customer: ExportCustomer) => customer.secondaryContacts
  .map((contact) => {
    const name = [contact.name, contact.designation].filter(Boolean).join(' — ');
    return [name, list([...(contact.phones ?? []), ...(contact.emails ?? [])])].filter(Boolean).join(': ');
  })
  .filter(Boolean)
  .join(' | ');

const outstandingRow = (customer: ExportCustomer) => customer.outstanding?.customer ?? null;

/** Paise → rupees (the book stores integer paise; a download reads rupees). */
const rupees = (paise: number | null | undefined): number | null => (
  paise === null || paise === undefined ? null : Math.round(Number(paise)) / 100
);

const rupeesText = (paise: number | null | undefined): string => {
  const value = rupees(paise);
  return value === null ? '' : value.toFixed(2);
};

function historyText(customer: ExportCustomer): string {
  const years = customer.businessHistory?.years ?? {};
  return Object.keys(years).sort().reverse().map((year) => {
    const entry = years[year];
    const accepted = Object.values(entry.accepted ?? {});
    const declined = Object.values(entry.declined ?? {});
    const valuePaise = accepted.reduce((sum, bucket) => sum + Number(bucket.valuePaise || 0), 0);
    const acceptedItems = accepted.reduce((sum, bucket) => sum + (bucket.items?.length ?? 0), 0);
    const declinedItems = declined.reduce((sum, bucket) => sum + (bucket.items?.length ?? 0), 0);
    const parts: string[] = [];
    if (accepted.length) parts.push('accepted ₹' + (valuePaise / 100).toFixed(2) + ' (' + acceptedItems + ' items)');
    if (declined.length) parts.push('declined (' + declinedItems + ' items)');
    return year + ': ' + (parts.join(', ') || 'none');
  }).join(' | ');
}

function extraText(customer: ExportCustomer): string {
  const extra = customer.extra ?? {};
  return Object.keys(extra).sort()
    .map((key) => key + ': ' + (typeof extra[key] === 'object' ? JSON.stringify(extra[key]) : String(extra[key] ?? '')))
    .join(' | ');
}

export const EXPORT_FIELD_GROUPS: ExportFieldGroup[] = [
  {
    key: 'identity',
    label: 'Identity',
    hint: 'Record id, company name and status',
    fields: [
      { key: 'customerId', label: 'Customer ID', defaults: true, value: (c) => c.zohoCustomerId || c.id },
      { key: 'company', label: 'Company', defaults: true, value: (c) => c.company || c.name },
      { key: 'status', label: 'Status', defaults: true, value: (c) => c.status },
    ],
  },
  {
    key: 'client',
    label: 'Client & location',
    hint: 'Client type, geography and zone',
    fields: [
      { key: 'clientType', label: 'Client Type', defaults: true, value: (c) => c.customerType },
      { key: 'clientTypes', label: 'Client Types', defaults: true, value: (c) => list(c.customerTypes) },
      { key: 'country', label: 'Country', defaults: true, value: (c) => c.country },
      { key: 'state', label: 'State / Province', defaults: true, value: (c) => c.state },
      { key: 'city', label: 'City', defaults: true, value: (c) => c.city },
      { key: 'pincode', label: 'Pincode', defaults: true, value: (c) => c.pincode },
      { key: 'zone', label: 'Zone', defaults: true, value: (c) => c.zone },
    ],
  },
  {
    key: 'contact',
    label: 'Contact',
    hint: 'People, phone numbers, emails and tax id',
    fields: [
      { key: 'contactPerson', label: 'Contact Person', defaults: true, value: (c) => c.contact },
      { key: 'designation', label: 'Designation', defaults: true, value: (c) => c.designation },
      { key: 'phone', label: 'Phone', defaults: true, value: (c) => list(c.phones) },
      { key: 'email', label: 'Email', defaults: true, value: (c) => list(c.emails) },
      { key: 'gstin', label: 'GSTIN', defaults: true, value: (c) => c.gstin },
      { key: 'additionalContacts', label: 'Additional Contacts', defaults: true, value: contacts },
    ],
  },
  {
    key: 'addresses',
    label: 'Addresses',
    hint: 'The four address cards and map coordinates',
    fields: [
      { key: 'billingAddress', label: 'Billing Address', defaults: true, value: (c) => c.billingAddress },
      { key: 'shippingAddress', label: 'Shipping Address', defaults: true, value: (c) => c.shippingAddress },
      { key: 'officeAddress', label: 'Office Address', defaults: true, value: (c) => c.officeAddress },
      { key: 'factoryAddress', label: 'Factory Address', defaults: true, value: (c) => c.factoryAddress },
      { key: 'latitude', label: 'Latitude', defaults: true, value: (c) => c.latitude },
      { key: 'longitude', label: 'Longitude', defaults: true, value: (c) => c.longitude },
    ],
  },
  {
    key: 'units',
    label: 'Units / locations',
    hint: 'Physical units with their own geography and optional overrides (JSON round-trips)',
    fields: [
      {
        key: 'units',
        label: 'Units',
        defaults: false,
        value: (c) => (c.units ?? []).map(exportUnit),
        text: unitsText,
      },
    ],
  },
  {
    key: 'locationDetail',
    label: 'Location detail',
    hint: 'Region, sub-area and the route-synced district',
    fields: [
      { key: 'region', label: 'Region', defaults: false, value: (c) => c.region },
      { key: 'subArea', label: 'Sub-area', defaults: false, value: (c) => c.subArea },
      { key: 'district', label: 'District', defaults: false, value: (c) => c.district },
    ],
  },
  {
    key: 'notes',
    label: 'Notes',
    hint: 'The editable free-text note on the record',
    fields: [
      { key: 'notes', label: 'Notes', defaults: false, value: (c) => c.notes ?? '', text: (c) => c.notes ?? '' },
    ],
  },
  {
    key: 'history',
    label: 'Business history',
    hint: 'Per-year accepted and declined business',
    fields: [
      {
        key: 'businessHistory',
        label: 'Business History',
        defaults: false,
        value: (c) => c.businessHistory ?? null,
        text: historyText,
      },
    ],
  },
  {
    key: 'outstanding',
    label: 'Outstanding',
    hint: 'Receivables from the Debtors Tracker (read-only)',
    fields: [
      { key: 'outstandingTotal', label: 'Outstanding Receivable', defaults: false, value: (c) => rupees(outstandingRow(c)?.totalReceivable), text: (c) => rupeesText(outstandingRow(c)?.totalReceivable) },
      { key: 'outstandingOverdue', label: 'Outstanding Overdue', defaults: false, value: (c) => rupees(outstandingRow(c)?.grossDue), text: (c) => rupeesText(outstandingRow(c)?.grossDue) },
      { key: 'outstandingNet', label: 'Outstanding Net Due', defaults: false, value: (c) => rupees(outstandingRow(c)?.netDue), text: (c) => rupeesText(outstandingRow(c)?.netDue) },
      { key: 'advanceReceived', label: 'Advance Received', defaults: false, value: (c) => rupees(outstandingRow(c)?.advanceReceived), text: (c) => rupeesText(outstandingRow(c)?.advanceReceived) },
      { key: 'invoiceCount', label: 'Invoice Count', defaults: false, value: (c) => outstandingRow(c)?.invoiceCount ?? null },
      { key: 'lastInvoiceDate', label: 'Last Invoice Date', defaults: false, value: (c) => outstandingRow(c)?.lastInvoiceDate ?? '' },
      { key: 'situation', label: 'Situation', defaults: false, value: (c) => outstandingRow(c)?.situation ?? '' },
      { key: 'promisedDate', label: 'Promised Date', defaults: false, value: (c) => outstandingRow(c)?.promisedDate ?? '' },
    ],
  },
  {
    key: 'additional',
    label: 'Additional information',
    hint: 'Answers from the client-type additional-information schema',
    fields: [
      { key: 'extra', label: 'Additional Information', defaults: false, value: (c) => c.extra ?? null, text: extraText },
    ],
  },
];

const FIELD_BY_KEY = new Map<string, ExportField>(
  EXPORT_FIELD_GROUPS.flatMap((group) => group.fields.map((field) => [field.key, field] as const)),
);

export const EXPORT_FIELDS: ExportField[] = [...FIELD_BY_KEY.values()];

/** The historical download, in its historical column order: every pre-2026-12-10
 *  field, so a default export stays byte-identical (labels, order and cells). */
export const DEFAULT_EXPORT_FIELDS: string[] = [
  'customerId', 'company', 'clientType', 'clientTypes', 'status', 'country', 'state', 'city',
  'pincode', 'zone', 'contactPerson', 'designation', 'phone', 'email', 'gstin',
  'additionalContacts', 'billingAddress', 'shippingAddress', 'officeAddress', 'factoryAddress',
  'latitude', 'longitude',
];

const OUTSTANDING_KEYS = new Set([
  'outstandingTotal', 'outstandingOverdue', 'outstandingNet', 'advanceReceived',
  'invoiceCount', 'lastInvoiceDate', 'situation', 'promisedDate',
]);

/** Resolve a requested key list. Empty/omitted → the historical defaults. */
export function resolveExportFields(raw: unknown): { keys: string[]; unknown: string[] } {
  const text = Array.isArray(raw) ? raw.join(',') : String(raw ?? '').trim();
  if (!text) return { keys: [...DEFAULT_EXPORT_FIELDS], unknown: [] };
  const seen = new Set<string>();
  const keys: string[] = [];
  const unknown: string[] = [];
  for (const part of text.split(',')) {
    const key = part.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (FIELD_BY_KEY.has(key)) keys.push(key);
    else unknown.push(key);
  }
  return { keys: keys.length ? keys : [...DEFAULT_EXPORT_FIELDS], unknown };
}

/** Which non-default columns the query must read / join for a key list. */
export function exportNeeds(keys: string[]): { extra: boolean; history: boolean; outstanding: boolean; units: boolean } {
  return {
    extra: keys.includes('extra'),
    history: keys.includes('businessHistory'),
    outstanding: keys.some((key) => OUTSTANDING_KEYS.has(key)),
    units: keys.includes('units'),
  };
}

/** Registry metadata for the picker (never the getter functions). */
export function exportFieldOptions() {
  return {
    groups: EXPORT_FIELD_GROUPS.map((group) => ({
      key: group.key,
      label: group.label,
      hint: group.hint,
      fields: group.fields.map((field) => ({ key: field.key, label: field.label, defaults: field.defaults })),
    })),
    defaultKeys: DEFAULT_EXPORT_FIELDS,
  };
}

/** One download cell: structured `value` for JSON, readable `text` for CSV. */
export function exportFieldText(field: ExportField, customer: ExportCustomer): string {
  if (field.text) return field.text(customer);
  const raw = field.value(customer);
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'object') return JSON.stringify(raw);
  return String(raw);
}

export function exportFieldByKey(key: string): ExportField | null {
  return FIELD_BY_KEY.get(key) ?? null;
}
