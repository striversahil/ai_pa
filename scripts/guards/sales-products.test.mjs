// sales-products.test.mjs — Guard: Sales → Products encyclopedia.
//
// The tab reuses Product Line's live catalogue + resolved spec-conditions
// math + shared attachment library. It is read-only, never exposes rates or
// the management condition formula, and is visible to Sales workspace users on
// both Sales surfaces.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const be = (...p) => read(BACKEND_DIR, ...p);
const fe = (...p) => read(FRONTEND_SRC, ...p);

const pure = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'sales-encyclopedia-pure.ts'))).href);
const capability = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'capability.ts'))).href);

const product = (over = {}) => ({
  id: 'p1', key: 'test_product', label: 'Test Product', category: 'misc',
  aliases: [], ask: [], active: true, concluded: false, concludedBy: '', concludedAt: null,
  typeSpecKey: '', props: {}, required: [], rules: [], conditions: [],
  ...over,
});

describe('sales-products pure resolution', () => {
  it('resolves required specs per type and never returns conditions/rules', () => {
    const p = product({
      label: 'Conveyor Belt', typeSpecKey: 'belt_type',
      props: {
        belt_type: { type: 'array', label: 'Belt Type', enum: ['plain', 'chevron_belt'] },
        width_mm: { type: 'number', label: 'Width (mm)' },
        cheveron_type: { type: 'array', label: 'Cheveron Type', enum: ['v_type'] },
      },
      required: ['belt_type', 'width_mm'],
      conditions: [{ key: 'cheveron_type', whenKey: 'belt_type', op: 'has', whenValue: 'chevron_belt', effect: 'required' }],
    });
    const out = pure.buildSalesEncyclopediaProduct(p, 3);
    assert.deepEqual(out.alwaysRequired, ['Width (mm)'], 'type spec never appears as a required spec');
    assert.equal(out.requiredByType.length, 1);
    assert.equal(out.requiredByType[0].specKey, 'belt_type');
    assert.equal(out.requiredByType[0].specLabel, 'Belt Type');
    const plain = out.requiredByType[0].choices.find((c) => c.value === 'plain');
    const chevron = out.requiredByType[0].choices.find((c) => c.value === 'chevron_belt');
    assert.deepEqual(plain.required, ['Width (mm)']);
    assert.equal(plain.required.includes('Belt Type'), false, 'type spec excluded from every row');
    assert.deepEqual(chevron.required, ['Width (mm)', 'Cheveron Type']);
    assert.deepEqual(chevron.requiredKeys, ['width_mm', 'cheveron_type']);
    assert.equal(out.orderSheetEnabled, false);
    assert.ok(out.conditionallyRequired.includes('Cheveron Type'));
    assert.equal(out.attachmentCount, 3);
    assert.equal(out.specs.every((s) => !('conditions' in s) && !('rules' in s)), true);
    assert.equal(JSON.stringify(out).includes('whenKey'), false, 'formula never leaves the object');
    assert.equal(JSON.stringify(out).includes('effect'), false, 'formula effect never leaves the object');
  });

  it('handles inactive/optional effects and non-enum triggers without exposing the formula', () => {
    const p = product({
      label: 'Perforated Sheet',
      props: {
        pattern: { type: 'array', label: 'Hole Pattern', enum: ['round', 'long_hole'] },
        hole_size: { type: 'number', label: 'Hole Size (mm)' },
        slot_len: { type: 'number', label: 'Slot Length (mm)' },
        note: { type: 'string', label: 'Note' },
      },
      required: ['pattern'],
      conditions: [
        { key: 'hole_size', whenKey: 'pattern', op: 'has', whenValue: 'round', effect: 'inactive' },
        { key: 'slot_len', whenKey: 'pattern', op: 'has', whenValue: 'long_hole', effect: 'required' },
        { key: 'note', whenKey: 'hole_size', op: 'notempty', effect: 'required' },
      ],
    });
    const out = pure.buildSalesEncyclopediaProduct(p, 0);
    const long = out.requiredByType[0].choices.find((c) => c.value === 'long_hole');
    assert.ok(long.required.includes('Slot Length (mm)'));
    assert.ok(out.unresolvedConditional.includes('Note'), 'non-enum trigger stays visible as a plain label');
    assert.equal(JSON.stringify(out).includes('whenKey'), false);
  });
});

describe('sales-products backend surface', () => {
  it('reads the live catalogue + attachment counts without rates or pricing', () => {
    const mod = be('src', 'automations', 'product-line', 'sales-encyclopedia.ts');
    assert.match(mod, /getLiveCatalog/);
    assert.match(mod, /attachmentCountsByProduct/);
    assert.match(mod, /buildSalesEncyclopediaProduct/);
    assert.doesNotMatch(mod, /VendorRate|SellingRate|pricePerUnit|bestPrice/);
    const dm = be('src', 'automations', 'digital-marketing', 'product-database.ts');
    assert.match(dm, /attachmentCountsByProduct/);
  });

  it('registers a Worker-only sales-gated route', () => {
    const route = be('src', 'worker', 'routes', 'sales-products.ts');
    assert.match(route, /registerSalesProductRoutes/);
    assert.match(route, /app\.get\('\/api\/sales\/products'/);
    const access = be('src', 'worker', 'routes', 'sales-read-access.ts');
    assert.match(route, /requireSalesRead/);
    assert.match(access, /ScopeKeys\.Telecalling/);
    assert.match(access, /ScopeKeys\.SalesHead/);
    assert.match(access, /ScopeKeys\.Sales/);
    assert.equal(existsSync(join(BACKEND_DIR, 'src', 'routes', 'sales-products.ts')), false, 'Worker-only; Express stays frozen');
    assert.match(be('src', 'worker.ts'), /registerSalesProductRoutes\(app\)/);
  });

  it('allows Sales to read attachment previews/downloads but never write them', () => {
    for (const scope of ['telecalling', 'sales-head', 'sales']) {
      assert.equal(capability.canReadProductAttachments({ scopes: [scope] }), true, `${scope} can read`);
      assert.equal(capability.canWriteProductAttachments({ scopes: [scope] }), false, `${scope} cannot write`);
    }
    assert.equal(capability.canReadProductAttachments({ scopes: [] }), false);
    assert.equal(capability.canWriteProductAttachments({ scopes: ['digital-marketing'] }), true);
  });
});

describe('sales-products frontend surface', () => {
  it('mounts Products inside the shared Sales LMS tab on both Sales surfaces', () => {
    const tabs = fe('sales', 'tabs.ts');
    assert.match(tabs, /"lms"/);
    assert.match(tabs, /label: "LMS"/);
    assert.match(tabs, /canView\(me, "telecalling"\)\) out\.push\(\{ key: "lms"/);
    assert.match(tabs, /products: "lms"/);
    const sales = fe('components', 'SalesWorkspace.tsx');
    assert.match(sales, /<LmsShell onClose={closeLms} \/>/);
    assert.match(sales, /lmsOpen/);
    const head = fe('views', 'workspace', 'SalesHeadDashboard.tsx');
    assert.match(head, /<LmsShell onClose={closeLms} \/>/);
    assert.match(head, /lmsOpen/);
    const products = fe('components', 'lms', 'LmsProductsTab.tsx');
    assert.match(products, /SalesProductsTab/);
  });

  it('reuses the read-only shared attachment gallery and live hook', () => {
    const tab = fe('components', 'sales-products', 'SalesProductsTab.tsx');
    const detail = fe('components', 'sales-products', 'SalesProductDetail.tsx');
    assert.match(tab, /useSalesEncyclopedia/);
    assert.match(tab, /<SalesProductDetail/);
    assert.match(detail, /AttachmentViewer/);
    assert.match(detail, /useProductAttachments/);
    assert.match(detail, /OrderSheetViewer/);
    assert.doesNotMatch(detail, /\bfetch\(/);
    assert.doesNotMatch(detail, /uploadAttachment|addAttachmentLink|onDelete=/);
    assert.match(detail, /Required specs/);
    assert.match(detail, /<span>Optional specs<\/span>/);
    assert.match(detail, /OptionalSpecItem/);
    assert.doesNotMatch(detail, /border-dashed opacity-75/, 'optional specs are not dashed chips');
    assert.doesNotMatch(detail, /required=\{false\}/, 'optional specs are not chips');
    assert.match(detail, /specRange/);
    assert.match(detail, /Choices:/);
    assert.match(detail, /Range:/);
    assert.match(detail, /Free text/);
    assert.match(detail, /Spec type legend/);
    assert.match(detail, /TYPE_TONE/);
    assert.match(detail, /lg:grid-cols-\[minmax\(0,170px\)_minmax\(0,1fr\)_minmax\(0,0\.85fr\)_minmax\(0,200px\)\]/);
    assert.doesNotMatch(detail, /<span>Choices \/ range<\/span>/, 'separate Choices/range column removed');
    assert.doesNotMatch(detail, /SpecConditionBuilder|conditions|whenKey|rules/);
    const lib = fe('components', 'attachments', 'AttachmentLibrary.tsx');
    assert.match(lib, /onUpload\?:/);
    assert.match(lib, /onAddLink\?:/);
    assert.match(lib, /onDelete\?:/);
    const api = fe('sales-products', 'api.ts');
    assert.match(api, /\/sales\/products/);
    assert.match(api, /api\.get/);
    const hooks = fe('sales-products', 'hooks.ts');
    assert.match(hooks, /useLiveQuery/);
    assert.match(hooks, /"product-line"/);
  });
});
