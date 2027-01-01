// master-export-import.test.mjs — Guard the 2026-12-10 Customer Master data
// transfer rework:
//   • export/import are ROOT-ONLY (endpoints and UI, not merely hidden)
//   • the export picker defaults to the historical 22-column download, byte
//     and order identical, and only reads extra depth when asked
//   • a matching-id import overwrites every field the file CARRIES (empty
//     values clear); keys absent from the file keep stored values
//   • business history, call logs and receivables are never written by import
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = (...parts) => readFileSync(join(BACKEND_DIR, ...parts), 'utf8');
const fe = (...parts) => readFileSync(join(FRONTEND_SRC, ...parts), 'utf8');
const BE_SRC = join(BACKEND_DIR, 'src', 'modules', 'master-data');

const ROUTE = be('src', 'worker', 'routes', 'master-data.ts');
const LIST = be('src', 'modules', 'master-data', 'list-query.ts');
const OUTSTANDING = be('src', 'modules', 'master-data', 'outstanding.ts');
const VIEW = fe('components', 'master-data', 'MasterDataView.tsx');
const HELPERS = fe('components', 'master-data', 'master-data-view', 'helpers.ts');
const PERMISSIONS = fe('master-data', 'permissions.ts');
const API = fe('master-data', 'api.ts');

const fieldsModule = await import(pathToFileURL(bundleToFile(join(BE_SRC, 'export-fields.ts'))).href);
const exporter = await import(pathToFileURL(bundleToFile(join(BE_SRC, 'export.ts'))).href);
const parser = await import(pathToFileURL(bundleToFile(join(BE_SRC, 'import-parse.ts'))).href);
const upsertModule = await import(pathToFileURL(bundleToFile(join(BE_SRC, 'upsert.ts'))).href);

const HISTORICAL_LABELS = [
  'Customer ID', 'Company', 'Client Type', 'Client Types', 'Status', 'Country',
  'State / Province', 'City', 'Pincode', 'Zone', 'Contact Person', 'Designation',
  'Phone', 'Email', 'GSTIN', 'Additional Contacts', 'Billing Address',
  'Shipping Address', 'Office Address', 'Factory Address', 'Latitude', 'Longitude',
];

const HISTORICAL_KEYS = [
  'customerId', 'company', 'clientType', 'clientTypes', 'status', 'country', 'state', 'city',
  'pincode', 'zone', 'contactPerson', 'designation', 'phone', 'email', 'gstin',
  'additionalContacts', 'billingAddress', 'shippingAddress', 'officeAddress', 'factoryAddress',
  'latitude', 'longitude',
];

const row = {
  id: 'Z1', zohoCustomerId: 'Z1', name: 'Acme Mills', company: 'Acme Mills',
  customerType: 'Flour Mill', customerTypes: ['Flour Mill', 'Reseller'], typeBase: 'Flour Mill', typeTag: '',
  status: 'Active', contact: 'Asha', designation: 'Owner', region: 'R1', zone: 'West & South',
  subArea: 'Kothrud', state: 'Maharashtra', country: 'India', district: 'Pune District',
  city: 'Pune', pincode: '411001',
  phones: ['+91 98200 00000', '+91 90000 00000'], emails: ['asha@acme.in'], gstin: '27AAAAA0000A1Z5',
  billingAddress: 'Billing 1', shippingAddress: 'Plot 1, Pune', officeAddress: '', factoryAddress: '',
  latitude: '18.5', longitude: '73.8',
  secondaryContacts: [{ name: 'Ravi', designation: 'Buyer', phones: ['+91 90000 00000'] }],
  notes: 'SECRET INTERNAL NOTE', owner: 'root', pipelineStage: 'Won', estimateCount: 9, salesOrderCount: 4,
  cityZohoRaw: 'Pune Zoho', cityVerifiedRaw: 'Pune Verified',
  extra: { belt_width: 1000 },
  businessHistory: {
    years: {
      2026: {
        accepted: { flour_mill: { valuePaise: 612000, items: ['Roller'] } },
        declined: { conveyor_belt: { items: ['Belt'] } },
      },
    },
  },
  outstanding: {
    matched: true,
    customer: {
      totalReceivable: 123450, grossDue: 50000, netDue: 73450, advanceReceived: 1000,
      invoiceCount: 3, lastInvoiceDate: '2026-12-01', situation: 'REMINDER', promisedDate: '2026-12-15',
    },
  },
};

function blockOf(source, needle, size = 1400) {
  const at = source.indexOf(needle);
  assert.ok(at >= 0, `missing ${needle}`);
  return source.slice(at, at + size);
}

describe('data transfer is root-only', () => {
  it('every export/import endpoint gates on requireRoot', () => {
    for (const [needle, size] of [
      ["app.get('/api/master-data/export/fields'", 600],
      ["app.get('/api/master-data/export'", 1200],
      ["app.post('/api/master-data/import'", 600],
    ]) {
      const block = blockOf(ROUTE, needle, size);
      assert.match(block, /requireRoot\(c\)/, `${needle} must require root`);
      assert.ok(!block.includes('requireEdit(c)'), `${needle} must not ride the editor gate`);
      assert.ok(!block.includes('requireManager(c)'), `${needle} must not ride the manager gate`);
    }
  });

  it('capabilities expose transfer only for root, on both sides', () => {
    assert.match(ROUTE, /canImport: !!me\.isRoot/);
    assert.match(ROUTE, /canExport: !!me\.isRoot/);
    assert.match(PERMISSIONS, /canImport: !!me\?\.isRoot/);
    assert.match(PERMISSIONS, /canExport: !!me\?\.isRoot/);
  });

  it('the UI mounts the picker only when the server grants export', () => {
    assert.match(VIEW, /\{canExport && \(/);
    assert.match(VIEW, /<ExportModal/);
    assert.ok(!VIEW.includes('exportMenuRef'), 'the old inline format menu must be gone');
    assert.match(HELPERS, /ExportModal = dynamic\(\(\) => import\("\.\.\/ExportModal"\)/);
    assert.match(API, /export async function getExportFields/);
    assert.match(API, /fields: fields && fields\.length \? fields\.join\(","\) : undefined/);
  });
});

describe('export field registry keeps the historical default', () => {
  it('defaults are the exact 22 historical keys in their historical order', () => {
    assert.deepEqual(fieldsModule.DEFAULT_EXPORT_FIELDS, HISTORICAL_KEYS);
    const options = fieldsModule.exportFieldOptions();
    assert.deepEqual(options.defaultKeys, HISTORICAL_KEYS);
    const labels = options.groups.flatMap((group) => group.fields).filter((field) => field.defaults).map((field) => field.label);
    assert.deepEqual(labels.sort(), [...HISTORICAL_LABELS].sort(), 'every historical label is still offered');
    assert.equal(options.groups.length, 10, 'picker groups: identity, client, contact, addresses, units + 5 depth groups');
    assert.ok(options.groups.some((g) => g.key === 'units'), 'Units export group exists');
  });

  it('omitted selection resolves to the defaults; unknown keys are reported', () => {
    assert.deepEqual(fieldsModule.resolveExportFields(undefined), { keys: HISTORICAL_KEYS, unknown: [] });
    assert.deepEqual(fieldsModule.resolveExportFields(''), { keys: HISTORICAL_KEYS, unknown: [] });
    assert.deepEqual(fieldsModule.resolveExportFields('notes,bogus'), { keys: ['notes'], unknown: ['bogus'] });
    const fallback = fieldsModule.resolveExportFields('bogus');
    assert.deepEqual(fallback.keys, HISTORICAL_KEYS, 'an unknown-only request falls back to the default set');
    assert.deepEqual(fallback.unknown, ['bogus']);
  });

  it('extra query columns are requested only by their fields', () => {
    assert.deepEqual(fieldsModule.exportNeeds(HISTORICAL_KEYS), { extra: false, history: false, outstanding: false, units: false });
    assert.deepEqual(fieldsModule.exportNeeds(['notes']), { extra: false, history: false, outstanding: false, units: false });
    assert.deepEqual(fieldsModule.exportNeeds(['extra', 'businessHistory', 'outstandingNet', 'units']), {
      extra: true, history: true, outstanding: true, units: true,
    });
    assert.match(LIST, /needs\.extra \? 'extraJson' : ''/, 'extraJson is selected only when asked');
    assert.match(LIST, /needs\.history \? 'business_history' : ''/, 'business history is selected only when asked');
    assert.match(LIST, /if \(needs\.history\) customer\.businessHistory = parseBusinessHistory/, 'history parsed only when asked');
    assert.match(OUTSTANDING, /export async function outstandingIndex/, 'batch resolver must exist — never N+1 per row');
    assert.match(blockOf(ROUTE, "app.get('/api/master-data/export'"), /outstandingIndex\(rows\)/);
  });
});

describe('the default download is byte-compatible with the old export', () => {
  it('JSON carries the 22 historical labels in the historical order', () => {
    const json = JSON.parse(exporter.buildCustomerExport([row], 'json').body)[0];
    assert.deepEqual(Object.keys(json), HISTORICAL_LABELS);
    assert.equal(json['Customer ID'], 'Z1');
    assert.equal(json.Phone, '+91 98200 00000; +91 90000 00000');
    assert.equal(json['Additional Contacts'], 'Ravi — Buyer: +91 90000 00000');
    assert.equal(json['State / Province'], 'Maharashtra');
    assert.equal(json.Country, 'India');
    assert.ok(!('Notes' in json), 'notes must not enter a default download');
    assert.ok(!('Business History' in json), 'business history must not enter a default download');
    assert.ok(!('Outstanding Receivable' in json), 'receivables must not enter a default download');
    assert.ok(!('Additional Information' in json), 'additional information must not enter a default download');
    assert.ok(!JSON.stringify(json).includes('SECRET INTERNAL NOTE'));
  });

  it('CSV header and cells match the historical projection', () => {
    const csv = exporter.buildCustomerExport([row], 'csv').body;
    assert.ok(csv.startsWith('\uFEFF'));
    assert.equal(csv.split('\r\n')[0], '\uFEFF' + HISTORICAL_LABELS.join(','));
    assert.ok(!csv.includes('SECRET INTERNAL NOTE'));
    assert.ok(!csv.includes('2026: accepted'));
  });
});

describe('opt-in depth renders readable cells', () => {
  const keys = ['customerId', 'notes', 'businessHistory', 'outstandingTotal', 'advanceReceived', 'extra', 'district'];

  it('JSON keeps structured values (history, outstanding in rupees, extra)', () => {
    const json = JSON.parse(exporter.buildCustomerExport([row], 'json', keys).body)[0];
    assert.equal(json.Notes, 'SECRET INTERNAL NOTE');
    assert.equal(json['Business History'].years['2026'].accepted.flour_mill.valuePaise, 612000);
    assert.equal(json['Outstanding Receivable'], 1234.5, 'paise are converted to rupees');
    assert.equal(json['Advance Received'], 10);
    assert.equal(json['Additional Information'].belt_width, 1000);
    assert.equal(json['District'], 'Pune District');
  });

  it('CSV/TSV render human text for history, money and extra', () => {
    const csv = exporter.buildCustomerExport([row], 'csv', keys).body;
    assert.ok(csv.includes('2026: accepted ₹6120.00 (1 items), declined (1 items)'));
    assert.ok(csv.includes('1234.50'));
    assert.ok(csv.includes('belt_width: 1000'));
    assert.ok(csv.split('\r\n')[0].includes('Business History,Outstanding Receivable,Advance Received'));
  });
});

describe('import reads a Customer Master JSON export back', () => {
  const exported = JSON.parse(exporter.buildCustomerExport([row], 'json', [
    ...HISTORICAL_KEYS, 'notes', 'district', 'region', 'subArea', 'extra',
  ]).body)[0];

  it('the exported labels map onto the canonical row', () => {
    const parsed = parser.parseImportPayload([exported]).customers[0];
    assert.equal(parsed.zohoCustomerId, 'Z1');
    assert.equal(parsed.companyName, 'Acme Mills');
    assert.deepEqual(parsed.customerTypes, ['Flour Mill', 'Reseller']);
    assert.equal(parsed.contactPerson, 'Asha');
    assert.equal(parsed.cityZoho, '', 'legacy Zoho city is no longer populated');
    assert.equal(parsed.district, 'Pune District');
    assert.equal(parsed.notes, 'SECRET INTERNAL NOTE');
    assert.deepEqual(parsed.secondaryContacts, [{ name: 'Ravi', designation: 'Buyer', phones: ['+919000000000'], emails: [] }]);
  });

  it('presence is key-based: carried keys (even empty) overwrite, absent keys keep', () => {
    const full = new Set(parser.parseImportPayload([exported]).customers[0].present);
    for (const key of ['company', 'customerTypes', 'status', 'phones', 'emails', 'notes', 'district', 'extra']) {
      assert.ok(full.has(key), `${key} must be marked carried by the export`);
    }
    const partial = parser.parseImportPayload([{
      'Customer ID': 'Z2', Company: 'Partial Co', City: '', 'Additional information': '',
    }]).customers[0];
    const present = new Set(partial.present);
    assert.ok(present.has('company'));
    assert.ok(!present.has('district'), 'an empty City carries no route district');
    assert.ok(present.has('extra'));
    assert.deepEqual(partial.extra, {}, 'empty additional information clears the answers');
    assert.ok(!present.has('notes'), 'an absent Notes key keeps the stored note');
    assert.ok(!present.has('gstin'), 'an absent GSTIN key keeps the stored value');
    assert.ok(!present.has('phones'), 'an absent phone column keeps the stored numbers');
  });

  it('region comes from Customer Master state (service), never the Zoho zone', () => {
    const parsed = parser.parseImportPayload([{
      'Customer ID': '1584229000000574075',
      Company: '( Closed) AR TAVARGIRI & RK Roller Flour Mill (KA) Hubli',
      Zone: 'West & South', Region: '', 'State / Province': 'Karnataka', City: 'Dharwad',
    }]).customers[0];
    assert.equal(parsed.region, '', 'parser leaves region to the state-derived service');
    assert.equal(parsed.zone, 'West & South');
    assert.ok(new Set(parsed.present).has('region'), 'derived region must overwrite the stored value');
    assert.equal(parsed.district, 'Dharwad', 'city resolves to its route-synced district');
  });

  it('Additional Contacts readable text round-trips', () => {
    const parsed = parser.parseImportPayload([{
      'Customer ID': 'Z3', Company: 'Contacts Co',
      'Additional Contacts': 'Ravi — Buyer: +91 90000 00000 | Asha: +91 91111 11111',
    }]).customers[0];
    assert.equal(parsed.secondaryContacts.length, 2);
    assert.deepEqual(parsed.secondaryContacts[0], { name: 'Ravi', designation: 'Buyer', phones: ['+919000000000'], emails: [] });
    assert.deepEqual(parsed.secondaryContacts[1], { name: 'Asha', designation: '', phones: ['+919111111111'], emails: [] });
    assert.deepEqual(parsed.phones, ['+919000000000', '+919111111111']);
  });

  it('the transformed extract maps location.district to the route-synced District, never City', () => {
    const parsed = parser.parseImportPayload([{
      'Customer ID (Zoho)': 'Z4', 'company-name': 'Extract Co',
      location: { state: 'Chandigarh', district: 'Chandigarh' },
    }]).customers[0];
    assert.equal(parsed.cityZoho, '', 'legacy Zoho city is no longer populated');
    assert.equal(parsed.district, 'Chandigarh');
    assert.ok(new Set(parsed.present).has('district'));
    assert.ok(!new Set(parsed.present).has('cityZoho'));
  });
});

describe('the upsert overwrites only carried columns and never protected stores', () => {
  function capture(customer) {
    let sql = '';
    let args = [];
    const db = {
      prepare(query) {
        sql = query;
        return { bind(...values) { args = values; return {}; } };
      },
    };
    upsertModule.prepareUpsert(db, customer);
    return { sql, args };
  }

  const base = {
    id: 'Z1', zohoCustomerId: 'Z1', region: 'R1', zone: 'North', subArea: '', state: 'Maharashtra',
    country: 'India', district: 'Pune District', pincode: '411001', displayName: 'Acme', companyName: 'Acme',
    customerType: 'Flour Mill', customerTypes: ['Flour Mill'], extra: { belt_width: 1000 }, typeBase: 'Flour Mill',
    typeTag: '', status: 'Active', contactPerson: 'Asha', designation: 'Owner',
    phones: ['9820000000'], emails: ['asha@acme.in'], secondaryContacts: [], shippingAddress: '',
    officeAddress: '', factoryAddress: '', latitude: '', longitude: '', billingAddress: '', gstin: '',
    owner: '', pipelineStage: '', estimateCount: 0, lastEstimateDate: '', salesOrderCount: 0,
    lastSalesOrderDate: '', cityZoho: 'Pune', cityVerified: '', citySource: '', locationBasis: '',
    duplicateGroup: '', duplicateConfidence: '', suggestedAction: '', notes: '',
  };

  it('a carried column overwrites even when empty; an absent one keeps the stored value', () => {
    const { sql } = capture({ ...base, gstin: '', notes: '', present: ['phones', 'district', 'notes'] });
    assert.match(sql, /phonesJson = CASE WHEN 1 THEN excluded\.phonesJson ELSE core_customer\.phonesJson END/);
    assert.match(sql, /district = CASE WHEN 1 THEN excluded\.district ELSE core_customer\.district END/);
    assert.match(sql, /notes = CASE WHEN 1 THEN excluded\.notes ELSE core_customer\.notes END/);
    assert.match(sql, /gstin = CASE WHEN 0 THEN excluded\.gstin ELSE core_customer\.gstin END/);
    assert.match(sql, /emailsJson = CASE WHEN 0 THEN excluded\.emailsJson ELSE core_customer\.emailsJson END/);
  });

  it('binds district and the typed additional-information JSON', () => {
    const { args } = capture({ ...base, present: ['district', 'extra'] });
    assert.ok(args.includes('Pune District'), 'district is bound');
    assert.ok(args.includes(JSON.stringify({ belt_width: 1000 })), 'extraJson is bound');
  });

  it('a create (no presence map) writes every column', () => {
    const { sql } = capture({ ...base, district: '', extra: undefined });
    assert.ok(!sql.includes('CASE WHEN 0'), 'manual/field-report creates have no absent keys');
  });

  it('never touches business history, call logs, receivables or duplicate review', () => {
    const { sql } = capture({ ...base, present: ['district'] });
    assert.ok(!/business_history/.test(sql), 'business history is not a write target');
    assert.ok(!/DeviceCall|PaymentCustomer|DebtorInvoice|duplicateReview/.test(sql), 'side stores stay untouched');
    assert.match(sql, /ON CONFLICT\(id\) DO UPDATE SET/, 'matching id updates instead of duplicating');
  });
});

describe('large imports stay inside one Worker request', () => {
  const UPSERT = be('src', 'modules', 'master-data', 'upsert.ts');
  const MODAL = fe('components', 'master-data', 'ImportModal.tsx');

  it('D1 batches ship 50 statements (debtors parity), not 20', () => {
    assert.match(UPSERT, /const CHUNK = 50;/);
  });

  it('the modal slices a full book into ~1000-row POSTs with progress + totals', () => {
    assert.match(MODAL, /const CHUNK = 1000;/);
    assert.match(MODAL, /rows\.slice\(i, i \+ CHUNK\)/);
    assert.match(MODAL, /Importing \$\{i \+ 1\}\/\$\{slices\.length\}/);
    assert.match(MODAL, /total\.received \+= res\.received/);
    assert.match(MODAL, /total\.inserted \+= res\.inserted/);
    assert.match(MODAL, /Math\.max\(total\.regions, res\.regions\)/);
  });
});

describe('Import customer master shows its JSON schema in the modal', () => {
  const MODAL = fe('components', 'master-data', 'ImportModal.tsx');
  const SCHEMA = fe('components', 'master-data', 'ImportSchema.tsx');

  it('the schema block is rendered inside Import customer master', () => {
    assert.match(MODAL, /import ImportSchema from "\.\/ImportSchema"/);
    assert.match(MODAL, /<ImportSchema \/>/);
    assert.match(MODAL, /title="Import customer master"/);
  });

  it('opens closed by default and explains re-import overwrite/delete rules inside', () => {
    assert.doesNotMatch(SCHEMA, /<details\s+open/);
    assert.match(SCHEMA, /How re-import affects existing clients/);
    assert.match(SCHEMA, /Matching Customer ID updates the existing client/);
    assert.match(SCHEMA, /never deleted/);
    assert.match(SCHEMA, /A field key absent from a row keeps its stored value/);
    assert.match(SCHEMA, /Region is always re-derived/);
  });

  it('documents both top-level shapes, the required row keys and field spellings', () => {
    assert.match(SCHEMA, /"summary":/);
    assert.match(SCHEMA, /"regions": \{ "R1"/);
    assert.match(SCHEMA, /"customers": \[/);
    for (const key of [
      'Customer ID (Zoho)', 'zohoCustomerId', 'Display Name', 'Company Name',
      'Customer Types', 'Contact Person', 'Phones', 'Emails', 'GSTIN',
      'Country', 'State', 'District', 'Pincode', 'Zone',
      'Billing Address', 'Shipping Address', 'Office Address', 'Factory Address',
      'Additional Contact Persons', 'Additional information',
    ]) {
      assert.ok(SCHEMA.includes(key), `schema block is missing ${key}`);
    }
  });
});
