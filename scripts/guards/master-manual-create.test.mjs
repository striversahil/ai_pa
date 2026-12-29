// master-manual-create.test.mjs — Guard the manual New client path and the
// 2026-12-06 Customer Master landing search/list redesign.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const be = (...parts) => readFileSync(join(BACKEND_DIR, ...parts), 'utf8');
const fe = (...parts) => readFileSync(join(FRONTEND_SRC, ...parts), 'utf8');

const ROUTE = be('src', 'worker', 'routes', 'master-data.ts');
const CREATE = be('src', 'modules', 'master-data', 'create.ts');
const TYPES = be('src', 'modules', 'master-data', 'types.ts');
const VIEW = fe('components', 'master-data', 'MasterDataView.tsx');
const MODAL = fe('components', 'master-data', 'CreateCustomerModal.tsx');
const SEARCH = fe('components', 'master-data', 'master-data-view', 'SearchPanel.tsx');
const CARDS = fe('components', 'master-data', 'CustomersTab.tsx');
const API = fe('master-data', 'api.ts');
const HERO = fe('components', 'master-data', 'customer-drawer', 'RecordHero.tsx');
const DRAWER = fe('components', 'master-data', 'CustomerDrawer.tsx');

describe('manual customer creation — manager-only and audited', () => {
  it('posts to one customer route behind the manager gate', () => {
    assert.match(ROUTE, /app\.post\('\/api\/master-data\/customers'/);
    assert.match(ROUTE, /app\.post\('\/api\/master-data\/customers'[\s\S]{0,200}const me = await requireManager\(c\);/);
    assert.match(ROUTE, /await createCustomer\(/);
    assert.match(ROUTE, /canCreate: isMasterManager\(me\)/);
    assert.match(ROUTE, /created: true/);
  });

  it('assigns a synthetic id and goes through the import write path', () => {
    assert.match(CREATE, /MANUAL-/);
    assert.match(CREATE, /randomUUID/);
    assert.match(CREATE, /prepareUpsert\(db, row\)/);
    assert.match(CREATE, /validateAccountMandatory/);
    assert.match(be('src', 'modules', 'master-data', 'account-fields.ts'), /Company name is required/);
    assert.match(CREATE, /LOWER\(TRIM\("companyName"\)\)/);
    assert.match(CREATE, /getAllowedTypeBases\(\)/);
    assert.match(CREATE, /Unknown client type/);
    assert.match(CREATE, /action: 'customer-create'/);
    assert.match(CREATE, /invalidateMasterDataCache\(\)/);
    assert.match(CREATE, /telecalling:dashboard/);
    assert.match(TYPES, /'customer-create'/);
    assert.match(TYPES, /export interface CreateCustomerInput/);
  });
});

describe('the New client action and form', () => {
  it('sits beside Import JSON and respects server capabilities', () => {
    assert.match(API, /export async function createMasterCustomer/);
    assert.match(API, /method: "POST"/);
    assert.match(VIEW, /canCreate/);
    assert.match(VIEW, /canImport/);
    assert.ok(VIEW.indexOf("Import JSON") < VIEW.indexOf("New client"), 'New client follows Import JSON');
    assert.match(VIEW, /<CreateCustomerModal/);
    assert.match(VIEW, /setDrawerId\(customer\.id\)/);
    assert.match(fe('master-data', 'permissions.ts'), /canCreate: isManager/);
    assert.match(fe('master-data', 'types.ts'), /canCreate: boolean/);
  });

  it('uses the API layer, validates required facts and handles Escape', () => {
    assert.match(MODAL, /createMasterCustomer/);
    assert.ok(!MODAL.includes('fetch('), 'components never fetch');
    assert.match(MODAL, /Company name is required/);
    assert.match(MODAL, /Contact person is required/);
    assert.match(MODAL, /Designation is required/);
    assert.match(MODAL, /State is required/);
    assert.match(MODAL, /Choose at least one client type/);
    assert.match(MODAL, /aria-pressed={on}/);
    assert.match(MODAL, /event.key === "Escape"/);
    assert.match(MODAL, /MANUAL- id/);
  });

  it('labels manual rows as customer ids, never Zoho ids', () => {
    assert.match(HERO, /startsWith\("MANUAL-"\).*Customer ID/);
    assert.match(DRAWER, /Manually created customer record/);
  });
});

describe('landing page — search and list', () => {
  it('the landing keeps server paging and hands search to one component', () => {
    assert.match(VIEW, /usePagedQuery/);
    assert.ok(!VIEW.includes('getMasterData'), 'the whole book is never loaded');
    assert.match(VIEW, /<SearchPanel/);
    assert.match(VIEW, /<CustomersTab/);
    assert.match(SEARCH, /list\.setQ/);
    assert.match(SEARCH, /<FilterPanel/);
    assert.match(SEARCH, /Clear all/);
    assert.match(SEARCH, /Search the customer book/);
    assert.match(SEARCH, /event\.key === "\/"/);
    assert.match(SEARCH, /Remove .* filter/);
  });

  it('renders a compact vertical list with an accessible open target', () => {
    assert.match(CARDS, /<ul className="divide-y/);
    assert.match(CARDS, /md:grid-cols-\[minmax/);
    assert.match(CARDS, /aria-label=\{"Open " \+ r\.name/);
    assert.match(CARDS, /pointer-events-none/);
    assert.match(CARDS, /href=\{"tel:"/);
    assert.match(CARDS, /No customers match this search/);
    assert.ok(!CARDS.includes('md:grid-cols-2'), 'rows, not a card grid');
    assert.ok(!CARDS.includes('matchesFilter'), 'filtering stays server-side');
  });
});
