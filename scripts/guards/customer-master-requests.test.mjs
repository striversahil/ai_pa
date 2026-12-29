// Guard: Customer Master Requests tab, new-enquiry New client popup (immediate
// account creation), unique-state district optional, and resolver-owned region.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');
const sanitize = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'master-data', 'sanitize.ts'))).href);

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

describe('new-enquiry client creation opens the complete New client popup', () => {
  const picker = fe('components', 'enquiry-modal', 'ClientAccountPicker.tsx');
  const modal = fe('components', 'master-data', 'CreateCustomerModal.tsx');
  const route = be('worker', 'routes', 'master-data.ts');
  const editors = be('modules', 'master-data', 'editors.ts');

  it('picker reuses CreateCustomerModal and selects the immediately created account', () => {
    assert.match(picker, /import CreateCustomerModal from "@\/components\/master-data\/CreateCustomerModal"/);
    assert.match(picker, /clientHitFromCustomer/);
    assert.match(picker, /const created = \(customer: MasterCustomerDetail\)/);
    assert.match(picker, /onChange\(\{ customerId: hit\.id \}\)/);
    assert.match(picker, /onCreated=\{created\}/);
    assert.match(picker, /initialCompanyName=\{initialCompanyName\}/);
    assert.doesNotMatch(picker, /EMPTY_ACCOUNT|NewAccountInput|newAccount/);
    assert.doesNotMatch(picker, /New account request/);
  });

  it('modal creates through the existing create endpoint and keeps form submit isolated', () => {
    assert.match(modal, /createMasterCustomer\(input\)/);
    assert.match(modal, /event\.stopPropagation\(\)/);
    assert.match(modal, /initialCompanyName/);
    assert.match(modal, /districtOptional/);
  });

  it('sales desk can create clients + read type bases; Customer Master UI stays capability-gated', () => {
    assert.match(editors, /export function canCreateCustomerFromEnquiry/);
    assert.match(editors, /held\.has\('telecalling'\)/);
    assert.match(route, /const me = await requireClientCreator\(c\);/);
    assert.match(route, /canCreateCustomerFromEnquiry\(me\)/);
    const typeBases = route.slice(route.indexOf("app.get('/api/master-data/type-bases'"), route.indexOf("app.get('/api/master-data/customer-schema'"));
    assert.match(typeBases, /canCreateCustomerFromEnquiry\(me\)/);
    assert.match(route, /canCreate: isMasterManager\(me\)/);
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
    assert.match(create, /const \{ state, district, pincode, latitude, longitude, region \} = location;/);
    assert.doesNotMatch(create, /input\.region/);
  });
});
