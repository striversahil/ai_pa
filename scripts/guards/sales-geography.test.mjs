// sales-geography.test.mjs — India state/city/pincode/region catalog (mig 0260).
//
// Locks:
//   • parser computes is_unique_among_region (never trusts the pasted flag),
//     validates pincodes/coordinates/regions and reports shared states;
//   • unique states resolve region from state alone; shared states need a city
//     hub or pincode; aliases and inactive regions keep the existing rules;
//   • Sales Controller textarea + guarded geography endpoints + audit key;
//   • location vocabulary and both account-creation forms use the catalog and
//     the pincode confirmation endpoint.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = (...p) => readFileSync(join(BACKEND_DIR, ...p), 'utf8');
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const parseGeo = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'sales-regions', 'geography-parse.ts'))).href);
const geoIndex = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'sales-regions', 'geography-index.ts'))).href);
const policy = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'sales-regions', 'region-policy.ts'))).href);

const FIXTURE = [
  { state: 'Delhi', is_unique_among_region: false, payload: [
    { city_hub: { name: 'Central Delhi', latitude: 28.64, longitude: 77.24 }, pincode_range: ['110001', '110002'], region: 'North' },
  ] },
  { state: 'Maharashtra', is_unique_among_region: true, payload: [
    { city_hub: { name: 'Mumbai', latitude: 19.07, longitude: 72.87 }, pincode_range: ['400001'], region: 'West & South' },
    { city_hub: { name: 'Nagpur', latitude: 21.14, longitude: 79.08 }, pincode_range: ['440001'], region: 'Central' },
  ] },
  { state: 'Karnataka', is_unique_among_region: true, payload: [
    { city_hub: { name: 'Bengaluru Urban', latitude: 12.97, longitude: 77.59 }, pincode_range: ['560001'], region: 'West & South' },
  ] },
];

const CATALOG = [
  { code: 'R1', states: ['Delhi'], districts: [], active: true },
  { code: 'R2', states: ['Uttar Pradesh'], districts: [], active: true },
  { code: 'R3', states: ['Gujarat'], districts: [], active: true },
  { code: 'R4', states: ['Karnataka'], districts: [], active: true },
];

describe('geography parser — uniqueness is computed, input flag ignored', () => {
  const parsed = parseGeo.parseGeography(FIXTURE);
  it('parses states/cities/pincodes and computes shared states', () => {
    assert.equal(parsed.ok, true);
    assert.equal(parsed.report.stateCount, 3);
    assert.equal(parsed.report.cityCount, 4);
    assert.equal(parsed.report.pincodeCount, 5);
    assert.equal(parsed.report.uniqueStates, 2);
    assert.equal(parsed.report.sharedStates.length, 1);
    assert.equal(parsed.report.sharedStates[0].state, 'Maharashtra');
    assert.deepEqual(parsed.report.sharedStates[0].regions, ['R2', 'R4']);
    assert.equal(parsed.report.flagMismatches.length, 2);
    const delhi = parsed.states.find((s) => s.state === 'Delhi');
    assert.equal(delhi.isUniqueAmongRegion, true, 'pasted false is ignored');
    const mh = parsed.states.find((s) => s.state === 'Maharashtra');
    assert.equal(mh.isUniqueAmongRegion, false, 'pasted true is ignored');
  });
  it('rejects duplicate pincodes, bad regions and bad pincode formats', () => {
    const dup = parseGeo.parseGeography([
      { state: 'A', payload: [{ city_hub: { name: 'X', latitude: 1, longitude: 1 }, pincode_range: ['400001'], region: 'North' }] },
      { state: 'B', payload: [{ city_hub: { name: 'Y', latitude: 2, longitude: 2 }, pincode_range: ['400001'], region: 'East' }] },
    ]);
    assert.equal(dup.ok, false);
    assert.match(dup.errors.join(' '), /appears in both/);
    const badRegion = parseGeo.parseGeography([
      { state: 'A', payload: [{ city_hub: { name: 'X', latitude: 1, longitude: 1 }, pincode_range: ['123456'], region: 'Nowhere' }] },
    ]);
    assert.equal(badRegion.ok, false);
    assert.match(badRegion.errors.join(' '), /region must be/);
    const badPin = parseGeo.parseGeography([
      { state: 'A', payload: [{ city_hub: { name: 'X', latitude: 1, longitude: 1 }, pincode_range: ['123'], region: 'North' }] },
    ]);
    assert.equal(badPin.ok, false);
    assert.match(badPin.errors.join(' '), /6 digits/);
  });
  it('handles underscore state names and 6-digit validation', () => {
    const parsed2 = parseGeo.parseGeography([
      { state: 'Andaman_and_Nicobar_Islands', payload: [{ city_hub: { name: 'Nicobar', latitude: 9.15, longitude: 92.82 }, pincode_range: ['744301'], region: 'East' }] },
    ]);
    assert.equal(parsed2.ok, true);
    assert.equal(parsed2.states[0].state, 'Andaman and Nicobar Islands');
    const emptyPins = parseGeo.parseGeography([
      { state: 'Arunachal_Pradesh', payload: [{ city_hub: { name: 'Bichom', latitude: 27.5, longitude: 92.5 }, pincode_range: [], region: 'East' }] },
    ]);
    assert.equal(emptyPins.ok, true, 'a newly formed district may have an empty pincode list');
  });
});

describe('geography region resolution', () => {
  const parsed = parseGeo.parseGeography(FIXTURE);
  const index = geoIndex.buildGeoIndex(parsed.states);
  it('unique states resolve from state alone; shared states need city or pincode', () => {
    assert.equal(geoIndex.resolveGeoRegion(index, { state: 'Delhi' }).region, 'R1');
    assert.equal(geoIndex.resolveGeoRegion(index, { state: 'Karnataka', district: '' }).region, 'R4');
    assert.equal(geoIndex.resolveGeoRegion(index, { state: 'Maharashtra' }).region, '');
    assert.equal(geoIndex.resolveGeoRegion(index, { state: 'Maharashtra', district: 'Mumbai' }).region, 'R4');
    assert.equal(geoIndex.resolveGeoRegion(index, { state: 'Maharashtra', district: 'Nagpur' }).region, 'R2');
    assert.equal(geoIndex.resolveGeoRegion(index, { state: 'Maharashtra', pincode: '440001' }).region, 'R2');
    assert.equal(geoIndex.resolveGeoRegion(index, { state: 'Maharashtra', district: 'Pune' }).region, '');
  });
  it('city aliases resolve against the catalog hub spelling', () => {
    assert.equal(geoIndex.resolveGeoRegion(index, { state: 'Karnataka', district: 'Bangalore' }).region, 'R4');
  });
  it('region policy uses the geography map after the district sequence', () => {
    assert.equal(policy.regionForCustomer({ country: 'India', state: 'Delhi', district: '' }, CATALOG, index), 'R1');
    assert.equal(policy.regionForCustomer({ country: 'India', state: 'Maharashtra', district: '' }, CATALOG, index), '');
    assert.equal(policy.regionForCustomer({ country: 'India', state: 'Maharashtra', district: 'Nagpur' }, CATALOG, index), 'R2');
    assert.equal(policy.regionForCustomer({ country: 'India', state: 'Maharashtra', district: 'Nagpur' }, [{ ...CATALOG[1], active: false }, ...CATALOG.filter((r) => r.code !== 'R2')], index), '', 'inactive region stays unmapped');
    assert.equal(policy.regionForCustomer({ country: 'United Arab Emirates', state: 'Karnataka', district: '' }, CATALOG, index), 'R4', 'non-domestic keeps state fallback');
    assert.equal(policy.regionForCustomer({ country: 'India', state: 'Delhi', district: '' }, CATALOG), '', 'old behavior without geography is unchanged');
  });
});

describe('Sales Controller geography UI + endpoints', () => {
  it('0260 creates the catalog table + request location columns', () => {
    const mig = be('migrations', '0260_sales_geography.sql');
    assert.match(mig, /CREATE TABLE IF NOT EXISTS "SalesGeoState"/);
    assert.match(mig, /isUniqueAmongRegion INTEGER/);
    assert.match(mig, /ALTER TABLE ClientAccountRequest ADD COLUMN pincode/);
    assert.match(mig, /ALTER TABLE ClientAccountRequest ADD COLUMN latitude/);
  });
  it('geography routes are sales-manager guarded and audited', () => {
    const route = be('src', 'worker', 'routes', 'sales-regions.ts');
    assert.match(route, /app\.get\("\/api\/sales\/regions\/geography"/);
    assert.match(route, /app\.put\("\/api\/sales\/regions\/geography"/);
    const putSlice = route.slice(route.indexOf('app.put("/api/sales/regions/geography"'));
    assert.match(putSlice.slice(0, 900), /requireSalesManager/);
    assert.match(putSlice.slice(0, 1200), /saveGeography/);
    assert.match(putSlice.slice(0, 1200), /recomputeAllRegions/);
    const store = be('src', 'modules', 'sales-regions', 'geography-store.ts');
    assert.match(store, /body\?\.confirmed !== true/);
    assert.match(store, /sales\.region_geography_updated/);
    assert.match(store, /logInBatch/);
    assert.match(be('src', 'shared', 'audit-catalog.ts'), /'sales\.region_geography_updated'/);
  });
  it('textarea lives in the Sales Controller and previews the pasted JSON', () => {
    const section = fe('components', 'sales-controller-panel', 'IndiaGeoSection.tsx');
    assert.match(section, /<textarea/);
    assert.match(section, /previewGeographyJson/);
    assert.match(section, /saveSalesGeography\(text, true\)/);
    assert.match(section, /ConfirmDialog/);
    assert.match(fe('components', 'SalesControllerPanel.tsx'), /<IndiaGeoSection \/>/);
    assert.match(fe('sales', 'geography-preview.ts'), /mirror: founder-os_backend\/src\/modules\/sales-regions\/geography-parse\.ts/);
  });
});

describe('autopopulation + pincode confirmation wiring', () => {
  it('locations endpoint + pincode endpoint feed the shared hook', () => {
    const loc = be('src', 'modules', 'master-data', 'locations.ts');
    assert.match(loc, /loadGeoIndex/);
    assert.match(loc, /geoCitiesForState/);
    assert.match(loc, /cities: LocationCity\[\]/);
    assert.match(loc, /lookupPincodeLocation/);
    const route = be('src', 'worker', 'routes', 'master-data-locations.ts');
    assert.match(route, /app\.get\('\/api\/master-data\/locations\/pincode'/);
    assert.match(route, /lookupPincodeLocation/);
    const hook = fe('master-data', 'useLocationOptions.ts');
    assert.match(hook, /usePincodeLookup/);
    assert.match(hook, /lookupPincode/);
  });
  it('New client + new-account request capture pincode + persisted coordinates', () => {
    assert.match(fe('components', 'master-data', 'CreateCustomerModal.tsx'), /usePincodeLookup\(form\.pincode\)/);
    assert.match(fe('components', 'master-data', 'CreateCustomerModal.tsx'), /latitude: form\.latitude/);
    assert.match(fe('components', 'enquiry-modal', 'ClientAccountPicker.tsx'), /usePincodeLookup\(account\?\.pincode/);
    assert.match(be('src', 'modules', 'master-data', 'create.ts'), /latitude: input\.latitude/);
    assert.match(be('src', 'modules', 'master-data', 'location-resolve.ts'), /isUniqueAmongRegion/);
    assert.match(be('src', 'modules', 'client-link', 'service.ts'), /pincode: req\.pincode/);
  });
});
