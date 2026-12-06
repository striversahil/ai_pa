// master-country.test.mjs — Guard the 2026-12-06 Customer Master country
// picker, its evidence resolver/backfill contract and the editor-only
// multi-format export.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = (...parts) => readFileSync(join(BACKEND_DIR, ...parts), 'utf8');
const fe = (...parts) => readFileSync(join(FRONTEND_SRC, ...parts), 'utf8');
const BE_SRC = join(BACKEND_DIR, 'src', 'modules', 'master-data');

const RESOLVER_BUNDLE = bundleToFile(join(BE_SRC, 'countries.ts'));
const EXPORT_BUNDLE = bundleToFile(join(BE_SRC, 'export.ts'));
const resolver = await import(pathToFileURL(RESOLVER_BUNDLE).href);
const exporter = await import(pathToFileURL(EXPORT_BUNDLE).href);

const ROUTE = be('src', 'worker', 'routes', 'master-data.ts');
const LIST = be('src', 'modules', 'master-data', 'list-query.ts');
const FILTERS = fe('master-data', 'filters.ts');
const API = fe('master-data', 'api.ts');
const VIEW = fe('components', 'master-data', 'MasterDataView.tsx');
const SEARCH = fe('components', 'master-data', 'master-data-view', 'SearchPanel.tsx');
const PANEL = fe('components', 'master-data', 'master-data-view', 'FilterPanel.tsx');
const DRAWER = fe('components', 'master-data', 'customer-drawer', 'ProfileSections.tsx');
const MODAL = fe('components', 'master-data', 'CreateCustomerModal.tsx');

describe('country vocabulary — backend and frontend are byte-identical', () => {
  it('ships the same JSON on both sides', () => {
    const backend = JSON.parse(be('src', 'modules', 'master-data', 'customer-countries.json'));
    const frontend = JSON.parse(fe('master-data', 'customer-countries.json'));
    assert.deepEqual(frontend, backend);
    assert.ok(backend.countries.length >= 190);
    assert.ok(backend.countries.includes('India'));
    assert.ok(backend.countries.includes('Morocco'));
  });
});

describe('country resolver — evidence only, never a guess', () => {
  it('opens with the domestic zone', () => {
    assert.deepEqual(resolver.resolveCustomerCountry({ zone: 'North' }), { country: 'India', source: 'domestic-zone' });
    assert.deepEqual(resolver.resolveCustomerCountry({ zone: 'West & South' }), { country: 'India', source: 'domestic-zone' });
  });

  it('resolves a state/province or a customer-type tag', () => {
    assert.deepEqual(resolver.resolveCustomerCountry({ state: 'Maharashtra' }), { country: 'India', source: 'state' });
    assert.deepEqual(resolver.resolveCustomerCountry({ state: 'Ile-de-France' }), { country: 'France', source: 'state' });
    assert.deepEqual(resolver.resolveCustomerCountry({ typeTag: 'Nepal' }), { country: 'Nepal', source: 'state' });
  });

  it('falls through to an unambiguous address, phone or email', () => {
    assert.deepEqual(
      resolver.resolveCustomerCountry({ addresses: ['12 Rue X, Casablanca, Morocco'] }),
      { country: 'Morocco', source: 'address' },
    );
    assert.deepEqual(
      resolver.resolveCustomerCountry({ addresses: ['Office 107, Dammam – Saudi Arabia. 34225'] }),
      { country: 'Saudi Arabia', source: 'address' },
    );
    assert.deepEqual(
      resolver.resolveCustomerCountry({ addresses: ['9A/9B, Kira Road, Kampala, Uganda-10022'] }),
      { country: 'Uganda', source: 'address' },
    );
    assert.deepEqual(
      resolver.resolveCustomerCountry({ addresses: ['64C Toyin Street Ikeja, Lagos, 100271 Nigeria​'] }),
      { country: 'Nigeria', source: 'address' },
    );
    assert.deepEqual(
      resolver.resolveCustomerCountry({ phones: ['+212 661 000000'] }),
      { country: 'Morocco', source: 'phone' },
    );
    assert.deepEqual(
      resolver.resolveCustomerCountry({ emails: ['achat@example.fr'] }),
      { country: 'France', source: 'email' },
    );
  });

  it('does not confuse a domestic India phone with another country', () => {
    assert.deepEqual(
      resolver.resolveCustomerCountry({ phones: ['+91 98200 00000'] }),
      { country: 'India', source: 'phone' },
    );
  });

  it('is deliberately Unknown when no evidence exists', () => {
    assert.deepEqual(resolver.resolveCustomerCountry({}), { country: 'Unknown', source: 'unknown' });
    assert.deepEqual(
      resolver.resolveCustomerCountry({ state: 'Amazon', addresses: ['Mr. X (Amazon)'] }),
      { country: 'Unknown', source: 'unknown' },
    );
  });
});

describe('export — lean profile projection, editor-only', () => {
  const row = {
    id: 'Z1', zohoCustomerId: 'Z1', name: 'Acme Mills', company: 'Acme Mills',
    customerType: 'Flour Mill', customerTypes: ['Flour Mill'], typeBase: 'Flour Mill', typeTag: '',
    status: 'Active', contact: 'Asha', designation: 'Owner', region: 'R1', zone: 'West & South',
    subArea: '', state: 'Maharashtra', country: 'India', district: '', city: 'Pune', pincode: '411001',
    phones: ['+91 98200 00000'], emails: ['asha@acme.in'], gstin: '27AAAAA0000A1Z5',
    shippingAddress: 'Plot 1, Pune', billingAddress: '', officeAddress: '', factoryAddress: '',
    latitude: '', longitude: '', secondaryContacts: [{ name: 'Ravi', designation: 'Buyer', phones: ['+91 90000 00000'] }],
    secondaryContactCount: 1, hasNote: true, businessHistory: { years: { 2026: { accepted: {} } } },
    notes: 'SECRET INTERNAL NOTE', owner: 'root', pipelineStage: 'Won', estimateCount: 9, salesOrderCount: 4,
  };

  it('CSV/JSON/TSV all carry the profile, none carry history or notes', () => {
    for (const format of ['csv', 'json', 'tsv']) {
      const built = exporter.buildCustomerExport([row], format);
      assert.ok(built.body.includes('Acme Mills'));
      assert.ok(built.body.includes('India'));
      assert.ok(!built.body.includes('SECRET INTERNAL NOTE'), format + ' leaked notes');
      assert.ok(!built.body.includes('businessHistory'), format + ' leaked business history');
      assert.ok(!built.body.includes('pipelineStage'), format + ' leaked pipeline');
      assert.ok(!built.body.includes('salesOrderCount'), format + ' leaked counters');
    }
    const json = JSON.parse(exporter.buildCustomerExport([row], 'json').body);
    assert.equal(json[0].Country, 'India');
    assert.equal(json[0]['Customer ID'], 'Z1');
    assert.ok(!('Business History' in json[0]));
  });

  it('the route gates export behind requireEdit and the UI hides it otherwise', () => {
    const start = ROUTE.indexOf("app.get('/api/master-data/export'");
    const end = ROUTE.indexOf("app.get('/api/master-data/customers/:id'");
    assert.ok(start > -1 && end > start);
    const block = ROUTE.slice(start, end);
    assert.match(block, /await requireEdit\(c\)/);
    assert.match(block, /exportCustomers\(/);
    assert.match(block, /buildCustomerExport\(/);
    assert.ok(!block.includes('businessHistory'));
    assert.match(VIEW, /canEdit && \(/);
    assert.match(VIEW, /downloadCustomers\(/);
    assert.match(VIEW, /"csv" \| "json" \| "tsv"/);
    assert.match(API, /export async function downloadCustomers/);
    assert.ok(!FILTERS.includes('toCsv'));
  });
});

describe('country picker order and dependent controls', () => {
  it('country is before state, and state/district stay disabled until their parent', () => {
    assert.ok(PANEL.indexOf('label="Country"') < PANEL.indexOf('label="State / province"'));
    assert.match(PANEL, /disabled=\{!filters\.country\}/);
    assert.match(PANEL, /disabled=\{!filters\.state\}/);
    assert.match(SEARCH, /setCountry\(/);
    assert.ok(SEARCH.indexOf('filters.country') < SEARCH.indexOf('filters.state'));
    assert.match(DRAWER, /stateOptionsForCountry/);
    assert.match(DRAWER, /changeCountry/);
    assert.match(MODAL, /stateOptionsForCountry/);
    assert.match(MODAL, /disabled=\{!form\.country\}/);
  });

  it('the filter state and API carry country', () => {
    assert.match(FILTERS, /country: string/);
    assert.match(FILTERS, /country: f\.country/);
    assert.match(API, /getMasterSummary\(region: string \| undefined, state: string, country = ""\)/);
    assert.match(LIST, /country: s\('country'\)/);
    assert.match(LIST, /country \? distinct/);
    assert.match(LIST, /country \? \[state, country\] : \[state\]/, 'district options must stay inside the selected country');
  });
});

describe('dark-mode search and full-width landing regressions', () => {
  it('the search field keeps its dark background on focus', () => {
    assert.match(SEARCH, /dark:focus:bg-zinc-900/);
  });

  it('the Customer Master no longer caps itself below the workspace width', () => {
    assert.ok(!VIEW.includes('max-w-[1500px]'));
    assert.match(VIEW, /className="w-full space-y-5/);
  });
});
