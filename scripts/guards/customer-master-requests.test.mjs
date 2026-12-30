// Guard: Customer Master Requests tab, enquiry account-opening request (agents
// request; team lead / sales head approves), mandatory account fields,
// auto-derived read-only zone, unique-state district optional, and
// resolver-owned region.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');
const sanitize = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'master-data', 'sanitize.ts'))).href);
const fields = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'master-data', 'account-fields.ts'))).href);

describe('Customer Master requests live inside a shared TabBar tab', () => {
  const view = fe('components', 'master-data', 'MasterDataView.tsx');
  const requestsTab = fe('components', 'master-data', 'master-data-view', 'RequestsTab.tsx');
  const hook = fe('master-data', 'useMasterRequests.ts');

  it('uses the Lead Engine TabBar with a danger pending count and hides the old top block', () => {
    assert.match(view, /import \{ TabBar \} from "@\/components\/ui"/);
    assert.match(view, /variant="segmented"/);
    assert.match(view, /key: "requests",[\s\S]*?label: "Requests",[\s\S]*?count: requests\.pendingCount,[\s\S]*?tone: "danger"/);
    assert.doesNotMatch(view, /<AccountRequestsPanel/);
    assert.doesNotMatch(view, /<ChangeRequestsPanel/);
    assert.match(view, /<RequestsTab/);
    assert.match(view, /useMasterRequests\(\)/);
  });

  it('one shared live query drives the badge and both panels', () => {
    assert.match(hook, /useAccountRequests/);
    assert.match(hook, /fetchChangeQueue/);
    assert.match(hook, /pendingCount = accountRequests\.length \+ changeRequests\.length/);
    assert.match(requestsTab, /<AccountRequestsPanel/);
    assert.match(requestsTab, /<ChangeRequestsPanel/);
    assert.doesNotMatch(fe('components', 'master-data', 'AccountRequestsPanel.tsx'), /useAccountRequests|useCampaignAccess/);
    assert.doesNotMatch(fe('components', 'master-data', 'ChangeRequestsPanel.tsx'), /useLiveQuery|fetchChangeQueue/);
  });
});

describe('new enquiry raises an account-opening request (never creates directly)', () => {
  const picker = fe('components', 'enquiry-modal', 'ClientAccountPicker.tsx');
  const modal = fe('components', 'master-data', 'CreateCustomerModal.tsx');
  const route = be('worker', 'routes', 'master-data.ts');
  const editors = be('modules', 'master-data', 'editors.ts');
  const svc = be('modules', 'client-link', 'service.ts');

  it('picker opens the complete New client popup for direct create or full-payload request', () => {
    assert.match(picker, /CreateCustomerModal/);
    assert.match(picker, /onSubmitPayload/);
    assert.match(picker, /newAccount/);
    assert.match(picker, /fetchCustomerUnits/);
    assert.match(picker, /fetchClientLinkCapabilities/);
    assert.match(modal, /CustomerUnitInput/);
    assert.match(modal, /onSubmitPayload/);
    assert.match(fe('client-link', 'api.ts'), /designation: string/);
    assert.match(fe('client-link', 'api.ts'), /New account: enter the primary contact person/);
    assert.match(fe('client-link', 'api.ts'), /New account: enter the contact designation/);
    assert.match(fe('client-link', 'api.ts'), /New account: select the state/);
  });

  it('direct Customer Master create is manager-gated; agents only request', () => {
    assert.doesNotMatch(editors, /canCreateCustomerFromEnquiry/);
    assert.doesNotMatch(route, /requireClientCreator|canCreateCustomerFromEnquiry/);
    assert.match(route, /app\.post\('\/api\/master-data\/customers'[\s\S]{0,200}requireManager\(c\)/);
    assert.match(route, /canCreate: isMasterManager\(me\)/);
    const typeBases = route.slice(route.indexOf("app.get('/api/master-data/type-bases'"), route.indexOf("app.get('/api/master-data/customer-schema'"));
    assert.match(typeBases, /hasSalesDashboardAccess\(me\)/);
  });

  it('request and approval enforce mandatory fields; team lead can review not raise', () => {
    assert.match(svc, /validateAccountMandatory/);
    assert.match(svc, /designation = clean\(n\.designation/);
    assert.match(svc, /=== 'team_lead'/);
    assert.match(svc, /canEditMaster\(me\)/);
    assert.match(svc, /updateRequestFieldsStatement/);
    const r = be('modules', 'client-link', 'store.ts');
    assert.match(r, /updateRequestFieldsStatement/);
    assert.match(r, /designation/);
    const m = readFileSync(join(BACKEND_DIR, 'migrations', '0293_client_account_request_designation.sql'), 'utf8');
    assert.match(m, /ALTER TABLE ClientAccountRequest ADD COLUMN designation/);
    assert.match(m, /fos_capture_ClientAccountRequest_updated/);
  });

  it('mandatory validator requires company, contact, designation, phone and state', () => {
    assert.equal(fields.validateAccountMandatory({ companyName: 'A', contactPerson: 'Ravi', designation: 'Buyer', phone: '9876543210', state: 'Delhi' }).ok, true);
    for (const missing of [
      { contactPerson: 'Ravi', designation: 'Buyer', phone: '9876543210', state: 'Delhi' },
      { companyName: 'A', designation: 'Buyer', phone: '9876543210', state: 'Delhi' },
      { companyName: 'A', contactPerson: 'Ravi', phone: '9876543210', state: 'Delhi' },
      { companyName: 'A', contactPerson: 'Ravi', designation: 'Buyer', state: 'Delhi' },
      { companyName: 'A', contactPerson: 'Ravi', designation: 'Buyer', phone: '9876543210' },
    ]) {
      assert.equal(fields.validateAccountMandatory(missing).ok, false);
    }
    assert.match(modal, /Contact person is required/);
    assert.match(modal, /Designation is required/);
    assert.match(modal, /State is required/);
    assert.match(modal, /District \/ city is required for this state/);
    assert.match(be('modules', 'master-data', 'create.ts'), /validateAccountMandatory/);
  });
});

describe('zone is derived from state / district, never selectable', () => {
  const modal = fe('components', 'master-data', 'CreateCustomerModal.tsx');
  const profile = fe('components', 'master-data', 'customer-drawer', 'ProfileSections.tsx');
  const helpers = fe('components', 'master-data', 'customer-drawer', 'helpers.ts');
  const view = fe('components', 'master-data', 'MasterDataView.tsx');

  it('no create/edit control edits zone', () => {
    assert.doesNotMatch(modal, /form\.zone|set\("zone"|name="zone"|zoneOptions|Select zone/);
    assert.doesNotMatch(profile, /set\("zone"|draft\.zone.*onChange/);
    assert.doesNotMatch(helpers, /"zone",/);
    assert.doesNotMatch(view, /zoneOptions/);
    assert.match(modal, /Zone \(auto\)/);
    assert.match(modal, /autoZone/);
    assert.match(profile, /Zone[\s\S]{0,200}Auto from state \/ district/);
  });

  it('backend ignores zone input and derives it from the resolved region', () => {
    const out = sanitize.sanitizePatch({ zone: 'North', companyName: 'X' });
    assert.deepEqual(out.clean, { companyName: 'X' });
    const create = be('modules', 'master-data', 'create.ts');
    assert.doesNotMatch(create, /input\.zone/);
    assert.match(create, /const \{ state, district, pincode, latitude, longitude, region, zone \} = location/);
    const svc = be('modules', 'master-data', 'service.ts');
    assert.match(svc, /const derivedZone = zoneForRegion\(derivedRegion\)/);
    assert.match(svc, /clean\.zone = derivedZone/);
    assert.match(be('modules', 'master-data', 'location-resolve.ts'), /zone: zoneForRegion\(region\)/);
  });
});

describe('customer region remains resolver-owned and uneditable', () => {
  it('region is never accepted from a master patch', () => {
    const out = sanitize.sanitizePatch({ region: 'R1', companyName: 'X' });
    assert.deepEqual(out.clean, { companyName: 'X' });
    assert.deepEqual(out.changed, ['companyName']);
    const svc = be('modules', 'master-data', 'service.ts');
    assert.match(svc, /delete clean\.region/);
    assert.match(svc, /const derivedRegion = await regionForCustomer/);
    assert.match(svc, /clean\.region = derivedRegion/);
  });

  it('no Customer Master create/edit control exposes a region field', () => {
    const modal = fe('components', 'master-data', 'CreateCustomerModal.tsx');
    const helpers = fe('components', 'master-data', 'customer-drawer', 'helpers.ts');
    const profile = fe('components', 'master-data', 'customer-drawer', 'ProfileSections.tsx');
    const drawer = fe('components', 'master-data', 'CustomerDrawer.tsx');
    assert.doesNotMatch(modal, /form\.region|set\("region"|name="region"/);
    assert.doesNotMatch(helpers, /"region"/);
    assert.doesNotMatch(profile, /draft\.region|set\("region"/);
    assert.doesNotMatch(drawer, /draft\.region/);
    const create = be('modules', 'master-data', 'create.ts');
    assert.match(create, /const \{ state, district, pincode, latitude, longitude, region, zone \} = location/);
    assert.doesNotMatch(create, /input\.region/);
  });
});
