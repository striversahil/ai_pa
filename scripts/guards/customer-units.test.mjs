// customer-units.test.mjs — Guard Customer Master units, unit-owned geography,
// popup hybrid create/request, district vocabulary parity and search haystack.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = (...parts) => readFileSync(join(BACKEND_DIR, ...parts), 'utf8');
const fe = (...parts) => readFileSync(join(FRONTEND_SRC, ...parts), 'utf8');
const BE_SRC = join(BACKEND_DIR, 'src', 'modules', 'master-data');

const profile = await import(pathToFileURL(bundleToFile(join(BE_SRC, 'unit-profile.ts'))).href);
const searchText = await import(pathToFileURL(bundleToFile(join(BE_SRC, 'search-text.ts'))).href);
const fieldsModule = await import(pathToFileURL(bundleToFile(join(BE_SRC, 'export-fields.ts'))).href);
const parser = await import(pathToFileURL(bundleToFile(join(BE_SRC, 'import-parse.ts'))).href);

const MIGRATION = be('migrations', '0295_customer_units.sql');
const UNITS = be('src', 'modules', 'master-data', 'units.ts');
const UNIT_SERVICE = be('src', 'modules', 'master-data', 'unit-service.ts');
const CREATE = be('src', 'modules', 'master-data', 'create.ts');
const SERVICE = be('src', 'modules', 'master-data', 'service.ts');
const LOCATIONS = be('src', 'modules', 'master-data', 'locations.ts');
const LOC_RESOLVE = be('src', 'modules', 'master-data', 'location-resolve.ts');
const CLIENT_SVC = be('src', 'modules', 'client-link', 'service.ts');
const CLIENT_STORE = be('src', 'modules', 'client-link', 'store.ts');
const CLIENT_TYPES = be('src', 'modules', 'client-link', 'types.ts');
const REGION_UNITS = be('src', 'modules', 'sales-regions', 'region-units.ts');
const REGION_ALL = be('src', 'modules', 'sales-regions', 'region-all.ts');
const QUOTE_SERVICE = be('src', 'modules', 'core-quote', 'service.ts');
const QUOTE_ACCEPT = be('src', 'modules', 'core-quote', 'accept.ts');
const QUOTE_ROWS = be('src', 'modules', 'core-quote', 'accept-rows.ts');
const FIELD_SESSIONS = be('src', 'modules', 'field-logger', 'sessions.ts');
const LIST_QUERY = be('src', 'modules', 'master-data', 'list-query.ts');
const EXPORT_ROUTE = be('src', 'worker', 'routes', 'master-data.ts');
const PICKER = fe('components', 'enquiry-modal', 'ClientAccountPicker.tsx');
const MODAL = fe('components', 'master-data', 'CreateCustomerModal.tsx');
const DRAWER_UNITS = fe('components', 'master-data', 'UnitsSection.tsx');
const IMPORT_SCHEMA = fe('components', 'master-data', 'ImportSchema.tsx');
const SEARCH_PANEL = fe('components', 'master-data', 'master-data-view', 'SearchPanel.tsx');
const PAGED = fe('hooks', 'usePagedQuery.ts');

describe('CustomerUnit model + override semantics', () => {
  it('migration adds CustomerUnit, downstream unit links and request payload', () => {
    assert.match(MIGRATION, /CREATE TABLE IF NOT EXISTS "CustomerUnit"/);
    for (const col of ['customerId', 'name', 'contactPerson', 'phonesJson', 'shippingAddress', 'extraJson', 'country', 'state', 'district', 'pincode', 'region', 'zone']) {
      assert.match(MIGRATION, new RegExp(`\\b${col}\\b`));
    }
    assert.match(MIGRATION, /ALTER TABLE ClientLink ADD COLUMN unitId/);
    assert.match(MIGRATION, /ALTER TABLE core_quote ADD COLUMN customerUnitId/);
    assert.match(MIGRATION, /ALTER TABLE "CrmSalesOrder" ADD COLUMN customerUnitId/);
    assert.match(MIGRATION, /ALTER TABLE "FieldVisitSession" ADD COLUMN unitId/);
    assert.match(MIGRATION, /ALTER TABLE "ClientAccountRequest" ADD COLUMN payloadJson/);
    assert.match(UNITS, /NULL = inherit company/);
    assert.match(UNITS, /explicit blank/);
  });

  it('unit profile inherits company defaults, honors explicit blanks, overlays extra and owns geography', () => {
    const customer = {
      contactPerson: 'Head Office', designation: 'Owner', phonesJson: '["+911111111111"]',
      emailsJson: '["ho@example.com"]', gstin: '27AAAAA0000A1Z5', notes: 'HO note',
      shippingAddress: 'HO ship', billingAddress: 'HO bill', officeAddress: '', factoryAddress: '',
      secondaryContactsJson: '[]', extraJson: '{"capacity_per_day":100,"machines":2}',
      country: 'India', state: 'Maharashtra', district: 'Pune', pincode: '411001',
      latitude: '18.5', longitude: '73.8', region: 'R1', zone: 'North',
    };
    const unit = {
      id: 'u1', customerId: 'c1', name: 'Hyderabad Plant',
      country: 'India', state: 'Telangana', district: 'Hyderabad', pincode: '500001',
      latitude: '17.38', longitude: '78.48', region: 'R4', zone: 'West & South',
      overrides: {
        contactPerson: 'Asha Rao', designation: null, phones: [], emails: null,
        secondaryContacts: null, gstin: null, notes: '', shippingAddress: null,
        billingAddress: null, officeAddress: null, factoryAddress: null,
        extra: { capacity_per_day: 250 },
      },
    };
    const p = profile.resolveUnitProfile(customer, unit);
    assert.equal(p.contactPerson, 'Asha Rao', 'explicit override wins');
    assert.equal(p.designation, 'Owner', 'null inherits company default');
    assert.deepEqual(p.phones, [], 'explicit empty array stays blank, never falls back');
    assert.equal(p.notes, '', 'explicit blank string stays blank');
    assert.deepEqual(p.extra, { capacity_per_day: 250, machines: 2 }, 'extra overlays company defaults');
    assert.equal(p.shippingAddress, 'HO ship', 'un-overridden address inherits');
    assert.equal(p.state, 'Telangana', 'unit geography is never inherited from company');
    assert.equal(p.region, 'R4', 'unit owns its region');
  });

  it('unit CRUD is audited, cache-invalidated and refuses deleting referenced units', () => {
    assert.match(UNIT_SERVICE, /action: 'unit-create'/);
    assert.match(UNIT_SERVICE, /action: 'unit-edit'/);
    assert.match(UNIT_SERVICE, /action: 'unit-delete'/);
    assert.match(UNIT_SERVICE, /invalidateMasterDataCache\(\)/);
    assert.match(UNIT_SERVICE, /unitReferenceCounts/);
    assert.match(UNITS, /ClientLink WHERE unitId/);
    assert.match(UNITS, /core_quote WHERE customerUnitId/);
    assert.match(UNITS, /CrmSalesOrder.*customerUnitId/);
    assert.match(UNITS, /FieldVisitSession.*unitId/);
    assert.match(UNIT_SERVICE, /only the sales-head can change unit country/);
  });

  it('create/import/export handle units cleanly', () => {
    assert.match(CREATE, /prepareUnitInsert/);
    assert.match(CREATE, /input\.units/);
    assert.match(SERVICE, /importCustomerUnits/);
    assert.match(EXPORT_ROUTE, /listUnitsForCustomers/);
    assert.match(EXPORT_ROUTE, /needs\.units/);
    assert.match(IMPORT_SCHEMA, /Units \/ locations/);
    assert.match(IMPORT_SCHEMA, /null clears it back to inherit/);
    const unit = {
      id: 'u1', customerId: 'c1', name: 'Hyderabad Plant', country: 'India', state: 'Telangana',
      district: 'Hyderabad', pincode: '500001', latitude: '17.38', longitude: '78.48',
      region: 'R4', zone: 'West & South',
      overrides: {
        contactPerson: 'Asha', designation: null, phones: ['+919876543210'], emails: null,
        secondaryContacts: null, gstin: null, notes: '', shippingAddress: 'Hyd ship',
        billingAddress: null, officeAddress: null, factoryAddress: null,
        extra: { capacity_per_day: 250 },
      },
      createdAt: '', updatedAt: '',
    };
    const field = fieldsModule.EXPORT_FIELDS.find((f) => f.key === 'units');
    const exported = field.value({ units: [unit] });
    assert.deepEqual(exported[0].Overrides, {
      contactPerson: 'Asha', phones: ['+919876543210'], notes: '', shippingAddress: 'Hyd ship',
      extra: { capacity_per_day: 250 },
    }, 'export emits only overridden keys so inherited defaults never become overrides');
    const parsed = parser.parseImportPayload([{
      'Customer ID (Zoho)': 'C1', 'Company Name': 'Acme', Units: exported,
    }]).customers[0];
    assert.ok(Array.isArray(parsed.units));
    assert.equal(parsed.units[0].id, 'u1');
    assert.equal(parsed.units[0].name, 'Hyderabad Plant');
    assert.equal(parsed.units[0].state, 'Telangana');
    assert.equal(parsed.units[0].contactPerson, 'Asha');
    assert.equal(parsed.units[0].designation, undefined, 'absent override key stays absent');
    assert.equal(parsed.units[0].notes, '', 'explicit blank override round-trips');
  });
});

describe('units flow into enquiry → quote → order → dispatch → field visit', () => {
  it('enquiry link requires a unit when the client has units (no company fallback)', () => {
    assert.match(CLIENT_TYPES, /unitId: string/);
    assert.match(CLIENT_STORE, /unitId/);
    assert.match(CLIENT_SVC, /resolveCustomerUnit/);
    assert.match(CLIENT_SVC, /Choose which unit \/ location this enquiry is for/);
    assert.match(CLIENT_SVC, /unitId: plan\.unitId/);
  });

  it('quote/order carry unit snapshots and unit-aware region/address defaults', () => {
    assert.match(QUOTE_SERVICE, /customerUnitId, customerUnitName/);
    assert.match(QUOTE_SERVICE, /resolveQuoteUnitChoice/);
    assert.match(QUOTE_SERVICE, /Choose which unit \/ location this quotation is for/);
    assert.match(QUOTE_ACCEPT, /q\.customerUnitId/);
    assert.match(QUOTE_ROWS, /customerUnitId: q\.customerUnitId \|\| ''/);
    assert.match(QUOTE_ROWS, /customerUnitName: q\.customerUnitName \|\| ''/);
    assert.match(FIELD_SESSIONS, /unitId/);
    assert.match(FIELD_SESSIONS, /does not belong to this client/);
  });

  it('region propagation follows each unit and recomputes unit regions', () => {
    assert.match(REGION_UNITS, /unitRegionsForCustomer/);
    assert.match(REGION_UNITS, /regionForUnit/);
    assert.match(REGION_UNITS, /customerUnitId/);
    assert.match(REGION_UNITS, /UPDATE "CustomerUnit" SET region/);
    assert.match(REGION_ALL, /unitRegion/);
    assert.match(REGION_ALL, /customerUnitId/);
    assert.match(REGION_ALL, /quoteNoUnit/);
    assert.match(REGION_ALL, /unitRegion\.get/);
    assert.match(LIST_QUERY, /EXISTS \(SELECT 1 FROM "CustomerUnit" cu/);
  });
});

describe('hybrid New client popup + district/search fixes', () => {
  it('approved users create directly; everyone else stores full-payload request', () => {
    assert.match(CLIENT_SVC, /if \(canEditMaster\(me\)\)/);
    assert.match(CLIENT_SVC, /createCustomer\(accountToCreateInput\(plan\.account\), actor\)/);
    assert.match(CLIENT_SVC, /insertRequest\(db, \{/);
    assert.match(CLIENT_SVC, /payloadJson|insertRequest/);
    assert.match(CLIENT_STORE, /payloadJson/);
    assert.match(CLIENT_TYPES, /payload: AccountPayload \| null/);
    assert.match(PICKER, /CreateCustomerModal/);
    assert.match(PICKER, /onSubmitPayload/);
    assert.match(PICKER, /fetchClientLinkCapabilities/);
    assert.match(MODAL, /UnitDraftRow/);
    assert.match(MODAL, /onSubmitPayload/);
    assert.match(DRAWER_UNITS, /UnitsSection/);
  });

  it('district options and resolver share one canonical vocabulary', () => {
    assert.match(LOC_RESOLVE, /export function canonicalDistrictForState/);
    assert.match(LOC_RESOLVE, /export function districtRequiredForState/);
    assert.match(LOCATIONS, /canonicalDistrictForState/);
    assert.match(LOCATIONS, /districtRequiredForState/);
    assert.match(LOCATIONS, /resolveRegion\(/);
    assert.match(LOCATIONS, /districtRequired/);
    assert.match(fe('master-data', 'locations.ts'), /districtRequired: boolean/);
  });

  it('search uses one maintained haystack + capped, normalized input', () => {
    const text = searchText.composeCustomerSearchText({
      displayName: 'Acme Mills', contactPerson: 'Asha', phones: ['+919876543210'],
      emails: ['asha@acme.in'], district: 'Hyderabad', extra: { capacity_per_day: 120 },
    });
    assert.match(text, /acme mills/);
    assert.match(text, /asha@acme\.in/);
    assert.match(text, /9876543210/);
    assert.match(text, /120/);
    assert.match(LIST_QUERY, /const SEARCH_COLUMNS = \['searchText'\]/);
    assert.match(SEARCH_PANEL, /normalizeSearchInput/);
    assert.match(SEARCH_PANEL, /maxLength=\{200\}/);
    assert.match(PAGED, /q\.trim\(\)\.slice\(0, 200\)/);
    assert.match(be('migrations', '0294_customer_search_text.sql'), /ADD COLUMN searchText/);
  });
});
