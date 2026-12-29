// dm-product-database.test.mjs — Guard: Digital Marketing › Product Database.
//
// The tab reuses Product Line's catalogue + ProductAttachment media (no rates
// leak, no second attachment gallery). Digital Marketing scope can read the
// product database and manage media through the shared attachment guards.
// Sales → Products reads the same media read-only (guard sales-products.test.mjs).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const be = (...p) => read(BACKEND_DIR, ...p);
const fe = (...p) => read(FRONTEND_SRC, ...p);

const capability = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'capability.ts'))).href);

describe('Digital Marketing Product Database tab', () => {
  it('adds a horizontal Product Database tab and renders the tab component', () => {
    const dash = fe('components', 'DigitalMarketingDashboard.tsx');
    assert.match(dash, /label: "Product Database"/);
    assert.match(dash, /key: "database"/);
    assert.match(dash, /<ProductDatabaseTab/);
    assert.match(dash, /import \{ ProductDatabaseTab \}/);
    const tab = fe('components', 'digital-marketing', 'ProductDatabaseTab.tsx');
    assert.match(tab, /useDmProductDatabase/);
    assert.match(tab, /Search product, key, category or alias/);
    assert.match(tab, /<ProductDatabaseDetail/);
  });

  it('reuses the shared attachment library instead of forking the gallery', () => {
    const detail = fe('components', 'digital-marketing', 'ProductDatabaseDetail.tsx');
    assert.match(detail, /AttachmentLibrary/);
    assert.match(detail, /useProductAttachments/);
    assert.match(detail, /productLineApi\.uploadAttachment/);
    assert.match(detail, /productLineApi\.addAttachmentLink/);
    assert.match(detail, /onDelete=/);
    assert.match(detail, /orderSheetEnabled/);
    assert.match(detail, /setDmProductOrderSheet/);
    assert.match(detail, /Approve order sheet/);
    assert.doesNotMatch(detail, /\bfetch\(/);
    assert.equal(existsSync(join(FRONTEND_SRC, 'components', 'digital-marketing', 'AttachmentCard.tsx')), false);
    assert.equal(existsSync(join(FRONTEND_SRC, 'components', 'digital-marketing', 'AttachmentViewer.tsx')), false);
    assert.equal(existsSync(join(FRONTEND_SRC, 'components', 'attachments', 'AttachmentLibrary.tsx')), true);
  });

  it('reads the catalogue without rates or pricing data', () => {
    const mod = be('src', 'automations', 'digital-marketing', 'product-database.ts');
    assert.match(mod, /getLiveCatalog/);
    assert.match(mod, /ProductAttachment/);
    assert.match(mod, /orderSheetEnabled/);
    assert.doesNotMatch(mod, /VendorRate|SellingRate|pricePerUnit|bestPrice/);
    const route = be('src', 'worker', 'routes', 'digital-marketing-product-database.ts');
    assert.match(route, /registerDigitalMarketingProductDatabaseRoutes/);
    assert.match(route, /requireDigitalMarketing/);
    assert.match(route, /app\.get\('\/api\/digital-marketing\/product-database'/);
    assert.match(route, /products\/:id\/order-sheet/);
    assert.match(be('src', 'worker', 'routes', 'digital-marketing.ts'), /registerDigitalMarketingProductDatabaseRoutes\(app\)/);
  });

  it('allows digital-marketing to manage attachments without opening Product Line rates', () => {
    assert.equal(capability.canReadProductAttachments({ scopes: ['digital-marketing'] }), true);
    assert.equal(capability.canWriteProductAttachments({ scopes: ['digital-marketing'] }), true);
    assert.equal(capability.canReadCatalogue({ scopes: ['digital-marketing'] }), false);
    assert.equal(capability.canWriteCatalogue({ scopes: ['digital-marketing'] }), false);
    assert.equal(capability.canReadProductAttachments({ scopes: ['telecalling'] }), true);
    assert.equal(capability.canWriteProductAttachments({ scopes: ['telecalling'] }), false);
    assert.equal(capability.canWriteProductAttachments({ scopes: [] }), false);
    assert.equal(capability.canWriteProductAttachments({ isAdmin: true, scopes: [] }), true);

    const guards = be('src', 'worker', 'routes', 'product-line-guards.ts');
    assert.match(guards, /requireAttachmentRead/);
    assert.match(guards, /requireAttachmentWrite/);
    const attachmentRoutes = be('src', 'worker', 'routes', 'product-line-attachments.ts');
    assert.match(attachmentRoutes, /requireAttachmentRead/);
    assert.match(attachmentRoutes, /requireAttachmentWrite/);
    const dmGuard = be('src', 'worker', 'routes', 'digital-marketing-guards.ts');
    assert.match(dmGuard, /ScopeKeys\.DigitalMarketing/);
    assert.match(dmGuard, /requireDigitalMarketing/);
  });
});
