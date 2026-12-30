// master-locations.test.mjs — Guard the location pickers.
//
// Founder rule (updated 2026-12-18): state and district are SELECTION fields
// backed by the India geography catalog + live book; at account creation the
// 6-digit pincode is editable and confirms/defaults the city, region and
// coordinates. Existing Customer Master records keep pincode/coordinates
// read-only from the extract.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const be = (...parts) => readFileSync(join(BACKEND_DIR, ...parts), 'utf8');
const fe = (...parts) => readFileSync(join(FRONTEND_SRC, ...parts), 'utf8');

const LOCATIONS = be('src', 'modules', 'master-data', 'locations.ts');
const LIST = be('src', 'modules', 'master-data', 'list-query.ts');
const ROUTE = be('src', 'worker', 'routes', 'master-data-locations.ts');
const FE_LOCATIONS = fe('master-data', 'locations.ts');
const HOOK = fe('master-data', 'useLocationOptions.ts');
const API = fe('master-data', 'api.ts');
const MODAL = fe('components', 'master-data', 'CreateCustomerModal.tsx');
const DRAWER = fe('components', 'master-data', 'customer-drawer', 'ProfileSections.tsx');
const PICKER = fe('components', 'enquiry-modal', 'ClientAccountPicker.tsx');

describe('location vocabulary — one cached read over the live book', () => {
  it('states come from a country, districts from a state, and only live rows count', () => {
    assert.match(LOCATIONS, /LIVE_WHERE/);
    assert.match(LOCATIONS, /TRIM\("state"\) <> ''/);
    assert.match(LOCATIONS, /TRIM\("country"\) = \?/);
    assert.match(LOCATIONS, /TRIM\("state"\) = \?/);
    assert.match(LOCATIONS, /DISTRICT_SQL = `TRIM\("district"\)`/, 'district expression reads the route-synced district');
    assert.ok(!/cityZoho|cityVerified/.test(LOCATIONS), 'no Zoho city reads in the vocabulary');
    assert.match(LOCATIONS, /cached\(/, 'one cached read per country/state pair');
    assert.match(LOCATIONS, /LOCATIONS_PREFIX/);
    assert.match(LOCATIONS, /loadGeoIndex/, 'India catalog drives the picker vocabulary');
    assert.match(LOCATIONS, /geoCitiesForState/, 'city hubs come from the geography map');
    assert.match(LOCATIONS, /cities: LocationCity\[\]/);
    assert.match(ROUTE, /app\.get\('\/api\/master-data\/locations\/pincode'/);
    const pinRoute = ROUTE.slice(ROUTE.indexOf("app.get('/api/master-data/locations/pincode'"));
    assert.match(pinRoute.slice(0, 600), /requireViewer/);
    assert.match(pinRoute.slice(0, 600), /lookupPincodeLocation/);
  });

  it('a master-data write busts the picker vocabulary with the summaries', () => {
    assert.match(LIST, /invalidateMasterSummaries/);
    assert.match(LIST, /cacheDelPrefix\(LOCATIONS_PREFIX\)/);
  });

  it('any signed-in viewer may read it (the enquiry form has no master grant)', () => {
    assert.match(ROUTE, /app\.get\('\/api\/master-data\/locations'/);
    const route = ROUTE.slice(ROUTE.indexOf("app.get('/api/master-data/locations'"));
    assert.match(route.slice(0, 600), /requireViewer/);
    assert.match(route.slice(0, 600), /getLocationOptions/);
  });
});

describe('the three forms select state/district; creation pincode confirms city + defaults', () => {
  it('shares the hook + merge helpers, never a local fetch', () => {
    assert.match(HOOK, /getLocationOptions/);
    assert.match(HOOK, /usePincodeLookup/);
    assert.match(API, /export async function getLocationOptions/);
    assert.match(API, /export async function lookupPincode/);
    assert.match(FE_LOCATIONS, /mergeStateOptions/);
    assert.match(FE_LOCATIONS, /mergeDistrictOptions/);
    assert.match(FE_LOCATIONS, /stateOptionsForCountry/);
    for (const [name, src] of [['modal', MODAL], ['drawer', DRAWER]]) {
      assert.match(src, /useLocationOptions/, `${name} reads the shared vocabulary`);
      assert.match(src, /mergeStateOptions/, `${name} merges live + curated states`);
      assert.ok(!src.includes('fetch('), `${name} never fetches directly`);
    }
    const unitDraft = fe('components', 'master-data', 'UnitDraftRow.tsx');
    assert.match(unitDraft, /useLocationOptions/);
    assert.match(unitDraft, /mergeStateOptions/);
    assert.ok(!unitDraft.includes('fetch('), 'unit row never fetches directly');
    assert.match(PICKER, /CreateCustomerModal/);
    assert.ok(!PICKER.includes('fetch('), 'picker never fetches directly');
  });

  it('New client: state/district selects, editable pincode, locked default coordinates', () => {
    assert.match(MODAL, /<select[^>]*value=\{form\.state\}/);
    assert.match(MODAL, /<select[^>]*value=\{form\.district\}/);
    assert.match(MODAL, /disabled=\{!form\.country\}/);
    assert.match(MODAL, /disabled=\{!form\.state\}/);
    assert.match(MODAL, /usePincodeLookup\(form\.pincode\)/);
    assert.match(MODAL, /value=\{form\.pincode\}/);
    assert.ok(!/FIELD_LOCKED[^\n]*value=\{form\.pincode\}/.test(MODAL), 'pincode is editable at creation');
    const lockedLines = MODAL.split("\n").filter((line) => line.includes("FIELD_LOCKED") && line.includes("disabled readOnly"));
    assert.ok(lockedLines.length >= 2, "latitude and longitude keep their auto-filled defaults");
    for (const label of ["Latitude", "Longitude"]) assert.ok(lockedLines.some((line) => line.includes(label)), `${label} is read-only`);
  });

  it('record drawer: state/district selects, pincode + coordinates read-only', () => {
    assert.match(DRAWER, /const LOCKED =/);
    assert.match(DRAWER, /<select[^>]*value=\{draft\.state\}/);
    assert.match(DRAWER, /<select[^>]*value=\{draft\.district\}/);
    assert.match(DRAWER, /value=\{draft\.pincode\} disabled readOnly/);
    assert.match(DRAWER, /value=\{draft\.latitude\} disabled readOnly/);
    assert.match(DRAWER, /value=\{draft\.longitude\} disabled readOnly/);
  });

  it('new-enquiry client creation opens the complete New client popup', () => {
    assert.match(PICKER, /newAccount/);
    assert.match(PICKER, /CreateCustomerModal/);
    assert.match(PICKER, /fetchCustomerUnits/);
    assert.match(MODAL, /COUNTRY_CHOICES/);
    assert.match(MODAL, /<select[^>]*value=\{form\.state\}/);
    assert.match(MODAL, /<select[^>]*value=\{form\.district\}[^>]*disabled=\{!form\.state\}/);
    assert.match(MODAL, /usePincodeLookup\(form\.pincode\)/);
    assert.match(MODAL, /value=\{form\.pincode\}/);
    assert.match(MODAL, /changeCountry/);
    assert.match(MODAL, /changeState/);
    assert.match(MODAL, /changeDistrict/);
  });
});
