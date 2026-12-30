// customer-region.test.mjs — domestic region is the linked Customer Master
// client's district (via the Sales Head district sequence); non-domestic falls
// back to state. Route-synced district is the only district (2026-12-18).
//
// Locks:
//   • the pure state → R1–R4 resolver (catalog order, aliases, NE group,
//     inactive regions, blank/unmatched → '');
//   • no agent/roster region writers for quotes, estimates or CRM orders;
//   • quotes carry customerId and copy it to the accepted Sales Order;
//   • manual create + new-account request require a route-synced district, and
//     Zoho city columns are no longer the district source;
//   • customer edits / imports / region-catalog edits propagate regions;
//   • migration 0255 adds core_quote.customerId; backfill script exists.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = (...p) => readFileSync(join(BACKEND_DIR, ...p), 'utf8');
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const policy = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'sales-regions', 'region-policy.ts'))).href);

const CATALOG = [
  { code: 'R1', states: ['Delhi', 'Haryana', 'Punjab', 'Chandigarh', 'Uttarakhand'], districts: ['Delhi', 'Gurugram', 'Faridabad'], active: true },
  { code: 'R2', states: ['Uttar Pradesh', 'Himachal Pradesh', 'Jammu & Kashmir', 'Ladakh'], districts: ['Noida', 'Ghaziabad', 'Meerut'], active: true },
  { code: 'R3', states: ['Rajasthan', 'Gujarat', 'Madhya Pradesh', 'Maharashtra', 'Goa'], districts: ['Pune', 'Nagpur', 'Ahmedabad'], active: true },
  { code: 'R4', states: ['Tamil Nadu', 'Karnataka', 'Kerala', 'Northeast States'], districts: ['Chennai', 'Bengaluru Urban', 'Kochi'], active: true },
];

describe('state → region resolver', () => {
  it('matches the catalog states to R1–R4 (case/punctuation tolerant)', () => {
    assert.equal(policy.regionForCustomerState('Karnataka', CATALOG), 'R4');
    assert.equal(policy.regionForCustomerState('  maharashtra ', CATALOG), 'R3');
    assert.equal(policy.regionForCustomerState('Jammu and Kashmir', CATALOG), 'R2', '& normalizes to "and"');
    assert.equal(policy.regionForCustomerState('Odisha', CATALOG), '', 'a state not in the catalog stays unmapped');
  });
  it('aliases + Northeast group + inactive regions', () => {
    assert.equal(policy.regionForCustomerState('Orissa', [{ code: 'R4', states: ['Odisha'], active: true }]), 'R4');
    assert.equal(policy.regionForCustomerState('Meghalaya', CATALOG), 'R4');
    assert.equal(policy.regionForCustomerState('Kerala', [{ code: 'R4', states: ['Kerala'], active: false }]), '', 'inactive regions never match');
  });
  it('blank / unmatched / foreign resolves to Unmapped (never guessed)', () => {
    assert.equal(policy.regionForCustomerState('', CATALOG), '');
    assert.equal(policy.regionForCustomerState('Morocco', CATALOG), '');
    assert.equal(policy.regionForCustomerState('India (inferred)', CATALOG), '');
  });
});

describe('district → region rule (domestic) + state fallback (non-domestic)', () => {
  it('district wins over state for Indian clients', () => {
    assert.equal(policy.regionForCustomer({ country: 'India', state: 'Delhi', district: 'Gurugram' }, CATALOG), 'R1');
    assert.equal(policy.regionForCustomer({ country: 'India', state: 'Haryana', district: 'Meerut' }, CATALOG), 'R2', 'district decides, not the state');
    assert.equal(policy.regionForCustomer({ country: '', state: 'Delhi', district: 'Pune District' }, CATALOG), 'R3');
    assert.equal(policy.regionForCustomer({ country: 'India', state: 'Delhi', district: 'Nowhere' }, CATALOG), '', 'unassigned district stays unmapped');
    assert.equal(policy.regionForCustomer({ country: 'India', state: 'Delhi', district: '' }, CATALOG), '', 'blank district never falls back to state');
  });
  it('non-domestic clients keep the state fallback', () => {
    assert.equal(policy.regionForCustomer({ country: 'United Arab Emirates', state: 'Karnataka', district: 'Anywhere' }, CATALOG), 'R4');
    assert.equal(policy.regionForCustomer({ country: 'Morocco', state: 'Karnataka', district: 'Chennai' }, CATALOG), 'R4');
  });
  it('aliases and inactive regions apply to district matching too', () => {
    assert.equal(policy.regionForCustomer({ country: 'India', state: '', district: 'Bangalore' }, CATALOG), 'R4');
    assert.equal(policy.regionForCustomer({ country: 'India', state: '', district: 'Chennai' }, [{ ...CATALOG[3], active: false }]), '');
  });
});

describe('migrations + quote customer link', () => {
  it('0257 renames the region catalog table to SalesRegion (Sales-owned)', () => {
    const m = be('migrations', '0257_sales_region_catalog.sql');
    assert.match(m, /ALTER TABLE "HumanResourcesRegion" RENAME TO "SalesRegion"/);
    assert.match(m, /CREATE VIEW "Telecaller"/);
    const sync = be('src', 'modules', 'sales-regions', 'region-info.ts');
    assert.match(sync, /FROM "SalesRegion"/);
    assert.ok(!/HumanResourcesRegion|humanResourcesRegion/.test(sync), 'runtime never reads the HR-named table');
    assert.match(be('src', 'modules', 'sales-regions', 'region-sync.ts'), /from '\.\/region-info'/);
    const route = be('src', 'worker', 'routes', 'sales-regions.ts');
    assert.match(route, /prisma\.salesRegion\.update/);
  });
  it('0258 adds the ordered district list + double-confirmed sequence save', () => {
    const m = be('migrations', '0258_sales_region_districts.sql');
    assert.match(m, /ALTER TABLE "SalesRegion" ADD COLUMN "districts"/);
    const route = be('src', 'worker', 'routes', 'sales-regions.ts');
    assert.match(route, /app\.put\("\/api\/sales\/regions\/districts"/);
    assert.match(route, /saveDistrictSequence/);
    const seq = be('src', 'modules', 'sales-regions', 'district-sequence.ts');
    assert.match(seq, /input\?\.confirmed !== true/);
    assert.match(seq, /sales\.region_district_sequence_updated/);
    assert.match(seq, /logCustomerRegionMoves/);
    const editor = fe('components', 'sales-controller-panel', 'DistrictSequenceEditor.tsx');
    assert.ok((editor.match(/<ConfirmDialog/g) ?? []).length >= 2, 'two confirmations before saving');
    assert.match(editor, /draggable/);
    const panel = fe('components', 'sales-controller-panel', 'SalesRegionsSection.tsx');
    assert.match(panel, /DistrictSequenceEditor/);
    const fl = be('src', 'worker', 'routes', 'field-logger.ts');
    assert.match(fl, /hit\.districts/);
  });
  it('0255 adds core_quote.customerId and 0256 adds ClientAccountRequest.district', () => {
    const m1 = be('migrations', '0255_quote_customer_link.sql');
    assert.match(m1, /ALTER TABLE core_quote ADD COLUMN customerId TEXT NOT NULL DEFAULT ''/);
    assert.match(m1, /idx_core_quote_customer/);
    const m2 = be('migrations', '0256_client_account_district.sql');
    assert.match(m2, /ALTER TABLE ClientAccountRequest ADD COLUMN district/);
  });
  it('quote creation + accept carry the linked customer id (no agent region lookup)', () => {
    const q = be('src', 'modules', 'core-quote', 'service.ts');
    assert.ok(!/telecaller\.findUnique/.test(q), 'quote region must not read the agent roster');
    assert.match(q, /resolveRegionForEnquiry\(d1, s\(e\.id\)\)/);
    assert.match(q, /customerUnitId, customerUnitName, org,/);
    const accept = be('src', 'modules', 'core-quote', 'accept-rows.ts');
    assert.match(accept, /customerId: q\.customerId \|\| ''/);
    assert.match(accept, /customerUnitId: q\.customerUnitId \|\| ''/);
    assert.ok(!/customerId: ''/.test(accept), 'local SO carries the customer link');
  });
  it('Controller Unmapped estimates + Re-home estimates are deleted end to end', () => {
    const route = be('src', 'worker', 'routes', 'telecalling.ts');
    assert.ok(!route.includes('/api/telecalling/estimates'), 'estimate search route removed');
    assert.ok(!route.includes('/api/estimates/:id/region'), 'estimate region route removed');
    assert.ok(!route.includes('/api/telecalling/estimate-segments'), 'estimate segment route removed');
    assert.ok(!existsSync(join(BACKEND_DIR, 'src', 'modules', 'estimates', 'client-region.ts')), 'client-region service removed');
    assert.ok(!existsSync(join(FRONTEND_SRC, 'components', 'sales-controller-panel', 'UnmappedSection.tsx')), 'UnmappedSection removed');
    assert.ok(!existsSync(join(FRONTEND_SRC, 'components', 'telecalling', 'RehomeEstimateSection.tsx')), 'RehomeEstimateSection removed');
    const panel = fe('components', 'SalesControllerPanel.tsx');
    assert.ok(!panel.includes('UnmappedSection'), 'Controller no longer mounts Unmapped estimates');
    assert.ok(!panel.includes('RehomeEstimateSection'), 'Controller no longer mounts Re-home estimates');
    // The working moved to Customer Master edits, whose district propagation still reaches linked estimates.
    const sync = be('src', 'modules', 'sales-regions', 'region-sync.ts');
    const units = be('src', 'modules', 'sales-regions', 'region-units.ts');
    assert.match(sync, /syncLinkedRowsForCustomer/);
    assert.match(units, /kind = 'estimate'/);
    const catalog = be('src', 'shared', 'audit-catalog.ts');
    assert.match(catalog, /key: 'estimate\.client_linked'[\s\S]*?status: 'retired'/, 'historical audit key retired, not dropped');
  });
  it('estimate + CRM region writers use the customer link, not staff roster', () => {
    const est = be('src', 'modules', 'enquiries', 'estimate-link.ts');
    assert.ok(!/staffRegion/.test(est), 'estimate-link no longer derives region from staff');
    assert.match(est, /resolveEstimateRegion/);
    const links = be('src', 'automations', 'telecalling', 'enquiry-links.ts');
    assert.ok(!/staffRegion/.test(links), 'enquiry-links no longer derives region from staff');
    const io = be('src', 'modules', 'crm', 'store-parts', 'io.ts');
    assert.match(io, /orderRegionFor\(o\.customerId/);
    assert.match(io, /loadCustomerRegions/);
  });
  it('mirror follows the quote region (customer always wins)', () => {
    const mirror = be('src', 'modules', 'core-quote', 'estimate-mirror.ts');
    assert.match(mirror, /region: String\(q\.region \?\? ''\)/);
  });
});

describe('district is the route-synced column only', () => {
  it('Customer Master list + locations read district (no Zoho city expressions)', () => {
    const list = be('src', 'modules', 'master-data', 'list-query.ts');
    assert.match(list, /const DISTRICT = T\('district'\)/);
    assert.ok(!/cityVerified|cityZoho/.test(list), 'no Zoho city reads in the list SQL');
    const loc = be('src', 'modules', 'master-data', 'locations.ts');
    assert.match(loc, /DISTRICT_SQL = `TRIM\("district"\)`/);
    assert.ok(!/cityVerified|cityZoho/.test(loc), 'no Zoho city reads in the picker vocabulary');
    assert.match(loc, /districts: string\[\]/);
  });
  it('imports resolve route district and stop writing Zoho city', () => {
    const parse = be('src', 'modules', 'master-data', 'import-parse.ts');
    assert.match(parse, /resolveRouteDistrict\(zone, rawCity\)/);
    assert.ok(!/regionForZone/.test(parse), 'imports never derive region from the Zoho zone');
    assert.match(parse, /cityZoho: ''/);
    assert.match(parse, /cityVerified: ''/);
  });
  it('manual create + new-account request share the geography-aware location resolver', () => {
    const create = be('src', 'modules', 'master-data', 'create.ts');
    assert.match(create, /resolveClientLocation\(db, \{/);
    assert.match(create, /District \/ city is required for this state/);
    assert.match(create, /Choose a district from the Sales region district map/);
    const helper = be('src', 'modules', 'master-data', 'location-resolve.ts');
    assert.match(helper, /stateResolvesWithoutDistrict/);
    assert.match(be('src', 'modules', 'sales-regions', 'geography-index.ts'), /stateResolvesWithoutDistrict[\s\S]*?isUniqueAmongRegion/);
    assert.match(helper, /resolveGeoRegion|resolveRegion|regionForCustomer as resolveRegion/);
    assert.match(helper, /loadGeoIndex/);
    const sync = be('src', 'modules', 'sales-regions', 'region-info.ts');
    assert.match(sync, /regionForCustomer/);
    assert.match(sync, /loadGeoIndex/);
    assert.match(sync, /districts: parseStates\(r\.districts\)/);
    const cl = be('src', 'modules', 'client-link', 'service.ts');
    assert.match(cl, /resolveClientLocation\(db, \{/);
    assert.match(cl, /country, state: required\.value\.state/);
    assert.match(cl, /district \/ city is required for this state/);
    assert.match(fe('components', 'master-data', 'CreateCustomerModal.tsx'), /usePincodeLookup/);
    assert.match(fe('client-link', 'api.ts'), /6-digit pincode/);
  });
});

describe('propagation on customer / catalog change', () => {
  it('customer edit, import and region-catalog edit recompute linked regions', () => {
    const svc = be('src', 'modules', 'master-data', 'service.ts');
    assert.match(svc, /recomputeCustomerRegion\(masterDb\(\), key\)/);
    assert.match(svc, /recomputeAllRegions\(masterDb\(\)\)/);
    const routes = be('src', 'worker', 'routes', 'sales-regions.ts');
    assert.match(routes, /recomputeAllRegions\(c\.env\.DB\)/);
    const sync = be('src', 'modules', 'sales-regions', 'region-sync.ts');
    assert.match(sync, /syncLinkedRowsForCustomer/);
    assert.match(sync, /syncEnquiryLinkRegion/);
  });
  it('backfill script exists and reports unresolved active rows', () => {
    assert.ok(existsSync(join(BACKEND_DIR, '..', 'scripts', 'backfill-region-from-customer.mjs')));
    const script = readFileSync(join(BACKEND_DIR, '..', 'scripts', 'backfill-region-from-customer.mjs'), 'utf8');
    assert.match(script, /unresolvedActive/);
    assert.match(script, /core_quote SET/);
    assert.match(script, /CacheGen/);
  });
});


describe('client category mapper + audit coverage', () => {
  it('multi-type limit is 10 and classification reads every type', () => {
    const beExtra = be('src', 'modules', 'master-data', 'customer-schema.ts');
    assert.match(beExtra, /MAX_CUSTOMER_TYPES = 10/);
    assert.match(fe('master-data', 'extra.ts'), /MAX_CUSTOMER_TYPES = 10/);
    const io = be('src', 'automations', 'telecalling', 'client-segments-parts', 'io.ts');
    assert.match(io, /customerTypesJson/);
    assert.match(io, /segmentForTypes/);
    assert.match(io, /getAllowedTypeBases/);
    const pure = be('src', 'automations', 'telecalling', 'client-segments-parts', 'pure.ts');
    assert.match(pure, /export function segmentForTypes/);
  });
  it('mapper + segment + link + sequence changes are audited', () => {
    const io = be('src', 'automations', 'telecalling', 'client-segments-parts', 'io.ts');
    const segAudit = be('src', 'automations', 'telecalling', 'client-segments-parts', 'audit.ts');
    assert.match(io, /typeRuleEntry|manualSegmentEntry/);
    assert.match(segAudit, /customer\.type_category_changed/);
    assert.match(segAudit, /customer\.segment_changed/);
    const seg = be('src', 'modules', 'estimates', 'segment-override.ts');
    assert.ok(!/setEstimateSegment|customer\.segment_changed/.test(seg), 'retired per-estimate segment writer no longer audits');
    const catalog = be('src', 'shared', 'audit-catalog.ts');
    for (const key of ['customer.region_updated', 'customer.type_category_changed', 'customer.segment_changed', 'estimate.client_linked', 'sales.region_district_sequence_updated']) {
      assert.ok(catalog.includes(`'${key}'`), `catalog missing ${key}`);
    }
    const labels = fe('customer-records', 'log.ts');
    assert.match(labels, /estimate\.client_linked/);
    assert.match(labels, /customer\.region_updated/);
    const mapper = fe('components', 'sales-controller-panel', 'ClientCategoryMapperSection.tsx');
    assert.match(mapper, /End consumer/);
    assert.match(mapper, /Reseller/);
    assert.match(mapper, /getTypeBases/);
    assert.ok(!existsSync(join(FRONTEND_SRC, 'components', 'telecalling', 'ClientSegmentSection.tsx')), 'old individual-client classification block is removed');
    const panel = fe('components', 'SalesControllerPanel.tsx');
    assert.match(panel, /ClientCategoryMapperSection/);
    assert.ok(!/ClientSegmentSection/.test(panel), 'Controller no longer mounts the individual-client queue');
  });
});
