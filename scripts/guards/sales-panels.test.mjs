// sales-panels.test.mjs — Procurement + Management panel consolidation
// (founder decision 2026-12-16, migration 0245).
//
// Locks the shape of the merge:
//   1. the Procurement Panel is `procurement-panel` (hard rename), Product Line
//      is no longer a standalone dashboard (headless data provider only);
//   2. the Management Panel keeps the `enquiry-management` scope key;
//   3. Product Line writes are tiered (management full / procurement restricted)
//      and a concluded product freezes its definition to procurement;
//   4. Sales Rate + change requests are new tables, registered in the D1 shim;
//   5. History sorts + date-filters over the whole list.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const beRead = (...p) => read(BACKEND_DIR, ...p);
const feRead = (...p) => read(FRONTEND_SRC, ...p);

const catalog = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'workspaces', 'catalog.ts')));
const capability = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'capability.ts'))).href);
const sortMod = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'queue-sort.ts'))).href);

const migration = beRead('migrations', '0245_sales_panels_product_line.sql');
const schema = beRead('prisma', 'schema.prisma');
const shim = beRead('src', 'shared', 'd1-prisma.ts');

describe('workspace catalog after the merge', () => {
  it('renames procurement-panel and drops the standalone product-line dashboard', () => {
    const set = catalog.dashboardSlugSet();
    assert.ok(set.has('procurement-panel'));
    assert.ok(!set.has('enquiry-procurement'));
    assert.ok(!set.has('product-line'), 'product-line is a headless provider now');
    assert.ok(catalog.workspaceFor('product-line')?.headless);
  });

  it('keeps the management scope key so no grant migration is needed', () => {
    const perm = feRead('auth', 'permissions.ts');
    assert.match(perm, /"procurement-panel": "procurement"/);
    assert.match(perm, /"enquiry-management": "enquiry-management"/);
  });

  it('mounts the merged panels in the workspace registry', () => {
    const reg = feRead('workspaces', 'registry.tsx');
    assert.match(reg, /"procurement-panel": ProcurementPanel/);
    assert.match(reg, /"enquiry-management": ManagementPanel/);
    assert.doesNotMatch(reg, /ProductLineDashboard/);
  });
});

describe('product line capability tiers', () => {
  it('management is full; procurement is restricted; neither is a writer without a scope', () => {
    assert.equal(capability.catalogueCapability({ scopes: ['enquiry-management'] }), 'full');
    assert.equal(capability.catalogueCapability({ scopes: ['product-line'] }), 'full');
    assert.equal(capability.catalogueCapability({ isAdmin: true, scopes: [] }), 'full');
    assert.equal(capability.catalogueCapability({ scopes: ['procurement'] }), 'restricted');
    assert.equal(capability.canWriteCatalogue({ scopes: ['telecalling'] }), false);
  });

  it('a concluded product freezes its definition to restricted writers only', () => {
    assert.throws(() => capability.assertDefinitionEditable('restricted', { concluded: 1 }), /concluded/i);
    assert.doesNotThrow(() => capability.assertDefinitionEditable('restricted', { concluded: 0 }));
    assert.doesNotThrow(() => capability.assertDefinitionEditable('full', { concluded: 1 }));
  });

  it('the domain enforces the lock on every definition write path', () => {
    const update = beRead('src', 'automations', 'product-line', 'update.ts');
    for (const fn of ['updateProduct', 'createGuide', 'updateGuide', 'deleteGuide', 'reorderGuide']) {
      assert.match(update, new RegExp(`export async function ${fn}\\(`), `${fn} exists`);
    }
    assert.ok((update.match(/assertDefinitionEditable\(/g) ?? []).length >= 5, 'all definition writes assert the lock');
  });
});

describe('Sales Rate + change requests', () => {
  it('adds the tables and the conclusion fields, additively', () => {
    assert.match(migration, /CREATE TABLE IF NOT EXISTS "SellingRate"/);
    assert.match(migration, /CREATE TABLE IF NOT EXISTS "PriceRequest"/);
    assert.match(migration, /ALTER TABLE "ProductItem" ADD COLUMN "concluded"/);
    assert.match(migration, /ALTER TABLE "RateBatch" ADD COLUMN "kind"/);
    assert.doesNotMatch(migration, /DELETE FROM/i);
  });

  it('registers the new models in the Prisma schema and the D1 shim', () => {
    assert.match(schema, /model SellingRate \{/);
    assert.match(schema, /model PriceRequest \{/);
    assert.match(shim, /SellingRate: \['active'\]/);
    assert.match(shim, /PriceRequest: \['createdAt', 'updatedAt', 'decidedAt'\]/);
    assert.match(shim, /get sellingRate\(\)/);
    assert.match(shim, /get priceRequest\(\)/);
  });

  it('gates Sales Rate + request decisions to management and exposes price chat', () => {
    const routes = beRead('src', 'worker', 'routes', 'product-line-panels.ts');
    assert.match(routes, /app\.get\('\/api\/product-line\/selling-rates'/);
    assert.match(routes, /app\.post\('\/api\/product-line\/price-chat'/);
    const selling = routes.split("'/api/product-line/selling-rates'")[1] ?? '';
    assert.match(selling, /requireFullCatalogue/);
    const decide = routes.split("'/api/product-line/requests/:id'")[1] ?? '';
    assert.match(decide, /requireFullCatalogue/);
  });

  it('seeds a blank quote line from the Sales Rate without overriding a decided price', () => {
    const service = beRead('src', 'modules', 'core-quote', 'service.ts');
    assert.match(service, /resolveSellingPrice/);
    assert.match(service, /rateSource === 'rate-available'/);
  });

  it('gates Product Line reads and the headless workspace data to the panel scopes', () => {
    const guards = beRead('src', 'worker', 'routes', 'product-line-guards.ts');
    assert.match(guards, /export async function requireCatalogueRead/);
    const routes = beRead('src', 'worker', 'routes', 'product-line.ts');
    for (const route of ["'/api/product-line/rates'", "'/api/product-line/products/:id'", "'/api/product-line/catalog'", "'/api/product-line/rates/:id'"]) {
      const block = routes.slice(routes.indexOf(`app.get(${route}`), routes.indexOf(`app.get(${route}`) + 260);
      assert.match(block, /requireCatalogueRead/, `${route} is read-gated`);
    }
    const scoping = beRead('src', 'modules', 'workspaces', 'scoping.ts');
    assert.match(scoping, /'product-line': productLine/);
    assert.match(scoping, /canReadCatalogue\(me\)/);
    assert.equal(capability.canReadCatalogue({ scopes: ['procurement'] }), true);
    assert.equal(capability.canReadCatalogue({ scopes: ['stock'] }), false);
  });

  it('product delete refuses while stock variants reference it', () => {
    const update = beRead('src', 'automations', 'product-line', 'update.ts');
    const fn = update.slice(update.indexOf('export async function deleteProduct'));
    assert.match(fn, /StockItem/, 'checks StockItem before deleting');
    assert.match(fn, /stock variant/);
    assert.match(fn, /productKey = \?/);
  });

  it('only full capability sees category edit controls', () => {
    const productsTab = feRead('components', 'product-line', 'ProductsTab.tsx');
    assert.match(productsTab, /<CategoryManager[\s\S]*?canEdit=\{isFull\}/);
    const editor = feRead('components', 'product-line', 'ProductEditor.tsx');
    assert.match(editor, /title="Rename this category on every product"\s+disabled=\{!isFull\}/);
  });

  it('the Express mirror uses the same capability helpers (no old root-only guards)', () => {
    const express = beRead('src', 'routes', 'product-line.ts');
    assert.match(express, /from '\.\.\/automations\/product-line\/capability'/);
    assert.match(express, /requireCatalogue/);
    assert.ok(!/misGuard|quoteGuard|requireScope/.test(express));
    assert.match(express, /Worker-only by policy/);
  });

  it('the dead normalize module is gone and price-chat has no silent product cap', () => {
    let gone = false;
    try { readFileSync(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'normalize.ts')); } catch { gone = true; }
    assert.equal(gone, true, 'normalize.ts removed');
    const chat = beRead('src', 'automations', 'product-line', 'price-chat.ts');
    assert.ok(!/products\.slice\(/.test(chat), 'no silent product cap in catalogueContext');
    assert.ok(!/building-materials/.test(chat));
  });
});

describe('history sorting + date window', () => {
  const rows = [
    { id: 'a', updatedAt: '2026-12-01T00:00:00.000Z', createdAt: '2026-11-01T00:00:00.000Z', enquiryNumber: 'E-2' },
    { id: 'b', updatedAt: '2026-12-10T00:00:00.000Z', createdAt: '2026-11-05T00:00:00.000Z', enquiryNumber: 'E-1' },
    { id: 'c', updatedAt: '2026-11-20T00:00:00.000Z', createdAt: '2026-11-02T00:00:00.000Z', enquiryNumber: 'E-3' },
  ];

  it('sorts newest-updated first by default', () => {
    assert.deepEqual(sortMod.historyView(rows).map((r) => r.id), ['b', 'a', 'c']);
  });

  it('sorts by created asc and by label', () => {
    assert.deepEqual(sortMod.historyView(rows, { sort: 'created_asc' }).map((r) => r.id), ['a', 'c', 'b']);
    assert.deepEqual(sortMod.historyView(rows, { sort: 'label' }).map((r) => r.enquiryNumber), ['E-1', 'E-2', 'E-3']);
  });

  it('applies an inclusive date window over the whole list', () => {
    assert.deepEqual(sortMod.historyView(rows, { from: '2026-12-01', to: '2026-12-31' }).map((r) => r.id), ['b', 'a']);
  });
});