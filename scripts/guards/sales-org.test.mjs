// sales-org.test.mjs — the Sales business-unit (BU) catalog (migration 0244).
//
// Founder ask (2026-12-16): an organization becomes a first-class local concept
// — picked when an enquiry is logged, owning its own quotation template, and
// segmenting the Quotes board, the Analyzer and both dispatch views. Four
// invariants keep that honest:
//   1. the catalog is ADDITIVE and seeded with the two codes the data already
//      carries, so nothing re-keys and the existing rows segment immediately;
//   2. exactly ONE active default pre-selects the enquiry form;
//   3. a BU's template wins, an unset one falls back to the shared default;
//   4. the enquiry BU is agent-chosen (dated rule 2026-09-24 reversed) and the
//      estimate link only fills a BLANK one.
//
// Run: node --test "scripts/guards/*.test.mjs" or node scripts/guards/sales-org.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const migration = read(BACKEND_DIR, 'migrations', '0244_sales_organizations.sql');
const beAdmin = read(BACKEND_DIR, 'src', 'modules', 'sales-organizations', 'admin.ts');
const beStore = read(BACKEND_DIR, 'src', 'modules', 'sales-organizations', 'store.ts');
const route = read(BACKEND_DIR, 'src', 'worker', 'routes', 'sales-organizations.ts');
const worker = read(BACKEND_DIR, 'src', 'worker.ts');
const crmRoute = read(BACKEND_DIR, 'src', 'worker', 'routes', 'crm.ts');
const crmIo = read(BACKEND_DIR, 'src', 'modules', 'crm', 'store-parts', 'io.ts');
const quoteAdmin = read(BACKEND_DIR, 'src', 'modules', 'core-quote', 'admin.ts');
const quoteService = read(BACKEND_DIR, 'src', 'modules', 'core-quote', 'service.ts');
const enquiryIo = read(BACKEND_DIR, 'src', 'modules', 'enquiries', 'routes-parts', 'io.ts');
const board = read(FRONTEND_SRC, 'components', 'core-quote', 'QuotationBoard.tsx');
const analyzer = read(FRONTEND_SRC, 'components', 'QuoteAnalyzer.tsx');
const modal = read(FRONTEND_SRC, 'components', 'EnquiryModal.tsx');
const queueFile = read(FRONTEND_SRC, 'core-quote', 'queue.ts');
const schema = read(BACKEND_DIR, 'prisma', 'schema.prisma');
const shim = read(BACKEND_DIR, 'src', 'shared', 'd1-prisma.ts');

const pure = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'sales-organizations', 'pure.ts'))).href);
const queue = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'core-quote', 'queue.ts'), { alias: { '@': FRONTEND_SRC } })).href);

describe('the catalog is additive and seeded from the data', () => {
  it('creates one table (re-runnable) and touches no existing row', () => {
    assert.match(migration, /CREATE TABLE IF NOT EXISTS "SalesOrganization"/);
    assert.doesNotMatch(migration, /ALTER TABLE/i);
    assert.doesNotMatch(migration, /DELETE FROM/i);
    assert.doesNotMatch(migration, /UPDATE\s+"?(Enquiry|CrmSalesOrder|core_quote)"?/i);
  });

  it('seeds the two codes the rows already store, re-runnable', () => {
    assert.match(migration, /'676267428'/);
    assert.match(migration, /'744573214'/);
    assert.match(migration, /ON CONFLICT\("code"\) DO NOTHING/);
    assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS "SalesOrganization_code_key"/);
  });

  it('is registered in the schema and the D1 shim (bools + dates + unique)', () => {
    assert.match(schema, /model SalesOrganization \{/);
    assert.match(shim, /SalesOrganization: \['active', 'isDefault'\]/);
    assert.match(shim, /SalesOrganization: \['createdAt', 'updatedAt'\]/);
    assert.match(shim, /SalesOrganization: \['code'\]/);
    assert.match(shim, /get salesOrganization\(\)/);
  });
});

describe('one active default', () => {
  it('clears the flag before it is set again', () => {
    assert.match(beStore, /updateMany\(\{ where: \{ isDefault: true \}, data: \{ isDefault: false \} \}\)/);
    assert.match(beAdmin, /if \(makeDefault\) await clearDefault\(\)/);
    assert.match(beAdmin, /await clearDefault\(\);\s*\n\s*data\.isDefault = true/);
  });

  it('resolves the default to an ACTIVE unit, else the first active', () => {
    assert.match(beAdmin, /rows\.find\(\(o\) => o\.isDefault && o\.active\) \?\? rows\.find\(\(o\) => o\.active\)/);
  });

  it('refuses to orphan the default', () => {
    assert.match(beAdmin, /before deactivating this one/);
    assert.match(beAdmin, /instead of clearing this one/);
  });
});

describe('routes keep the catalog read-open and the writes head-only', () => {
  it('registers GET behind any login and the writes behind the sales-head gate', () => {
    assert.match(route, /app\.get\('\/api\/sales\/organizations'/);
    assert.match(route, /app\.post\('\/api\/sales\/organizations'/);
    assert.match(route, /app\.patch\('\/api\/sales\/organizations\/:code'/);
    const writes = route.split("app.get('/api/sales/organizations'")[1];
    assert.match(writes, /requireSalesManager/);
  });

  it('is mounted in worker.ts', () => {
    assert.match(worker, /registerSalesOrganizationRoutes\(app\)/);
  });

  it('never uses the HR org-chart prefix (/api/org/* is the chart)', () => {
    assert.doesNotMatch(route, /'\/api\/org\//);
  });
});

describe('a BU template wins, an unset one falls back', () => {
  it('keys templates per code over the existing default', () => {
    assert.match(quoteAdmin, /export const orgTemplateKey = \(code: string\) => `\$\{TEMPLATE_KEY\}:\$\{code\}`/);
    assert.match(quoteAdmin, /const own = await readTemplate\(orgTemplateKey\(code\)\)/);
    assert.match(quoteAdmin, /return \(await readTemplate\(TEMPLATE_KEY\)\) \?\? normalizeTemplate\(\{\}\)/);
  });

  it('resolves the quote document by the quote\'s own BU', () => {
    assert.match(quoteService, /getTemplate\(quote\.org\)/);
    assert.match(quoteService, /getTemplate\(q\.org\)/);
  });

  it('the floor SO PDF resolves by the order\'s BU', () => {
    assert.match(crmRoute, /getTemplate\(String\(c\.req\.query\('org'\) \?\? ''\)\)/);
  });
});

describe('the enquiry BU is agent-chosen, estimate link only fills a blank', () => {
  it('validates the posted code and defaults it', () => {
    assert.match(enquiryIo, /pickedOrg = await resolveOrgCode\(body\?\.organizationId\)/);
    assert.match(enquiryIo, /if \(!pickedOrg\) pickedOrg = await defaultOrgCode\(\)/);
    assert.match(enquiryIo, /organizationId: pickedOrg/);
  });

  it('never overwrites a chosen unit from the estimate', () => {
    assert.match(enquiryIo, /let createdOrg = String\(\(created as any\)\.organizationId \?\? ''\)/);
    assert.match(enquiryIo, /if \(!createdOrg && estNumber\)/);
  });

  it('lets the desk re-file the unit, validated', () => {
    assert.match(enquiryIo, /updates\.organizationId = await resolveOrgCode\(body\.organizationId\)/);
  });
});

describe('every Sales view segments by BU', () => {
  it('the dispatch floor filters + facets by org', () => {
    assert.match(crmRoute, /const org = scopedOrg\(c\)/);
    assert.match(crmRoute, /listOrdersPaged\(\{ view, region, org, bucket \}/);
    assert.match(crmRoute, /dispatchSummary\(undefined, region, org, view, bucket\)/);
    assert.match(crmIo, /if \(!orgMatches\(o\.org, org\)\) return false/);
    assert.match(crmIo, /counts\.orgs = orgs/);
  });

  it('the quotes board + analyzer render BU chips from the catalog', () => {
    assert.match(board, /fetchOrganizations/);
    assert.match(board, /facets\?\.orgCounts/);
    assert.match(analyzer, /fetchOrganizations/);
    assert.match(analyzer, /orgOf\(q\) === org/);
  });

  it('the enquiry form offers the unit and sends it', () => {
    assert.match(modal, /fetchOrganizations/);
    assert.match(modal, /organizationId: formOrg/);
  });

  it('the client list model carries orgCounts (mirror)', () => {
    assert.match(queueFile, /orgCounts: Record<string, number>/);
    assert.match(queueFile, /founder-os_backend\/src\/modules\/sales-organizations\/pure\.ts/);
  });
});

describe('pure BU filter contract (mirror of the client)', () => {
  it('normalizes the API token', () => {
    assert.equal(pure.normalizeOrgFilter(''), 'all');
    assert.equal(pure.normalizeOrgFilter(undefined), 'all');
    assert.equal(pure.normalizeOrgFilter('all'), 'all');
    assert.equal(pure.normalizeOrgFilter('unmapped'), 'unmapped');
    assert.equal(pure.normalizeOrgFilter('676267428'), '676267428');
  });

  it('matches a row BU against the filter', () => {
    assert.equal(pure.orgMatches('676267428', 'all'), true);
    assert.equal(pure.orgMatches('', 'all'), true);
    assert.equal(pure.orgMatches('676267428', '676267428'), true);
    assert.equal(pure.orgMatches('744573214', '676267428'), false);
    assert.equal(pure.orgMatches('', 'unmapped'), true);
    assert.equal(pure.orgMatches('676267428', 'unmapped'), false);
  });

  it('the client list model buckets unmapped + filters identically', () => {
    const quote = (id, org) => ({ id, org, status: 'sent', quoteNo: id, clientName: id, region: '', createdAt: '2026-12-16T00:00:00.000Z', updatedAt: '', total: 10, gstPctDefault: 18, itemsJson: '', currency: 'INR', source: 'app' });
    const quotes = [quote('a', '676267428'), quote('b', '744573214'), quote('c', '')];
    const all = queue.buildQuoteList(quotes, { tab: 'open', region: '' });
    assert.equal(all.orgCounts['676267428'], 1);
    assert.equal(all.orgCounts['744573214'], 1);
    assert.equal(all.orgCounts[queue.UNMAPPED_ORG], 1);
    const bui = queue.buildQuoteList(quotes, { tab: 'open', region: '', org: '676267428' });
    assert.equal(bui.rows.length, 1);
    assert.equal(bui.rows[0].quote.id, 'a');
    const unmapped = queue.buildQuoteList(quotes, { tab: 'open', region: '', org: queue.UNMAPPED_ORG });
    assert.equal(unmapped.rows.length, 1);
    assert.equal(unmapped.rows[0].quote.id, 'c');
  });
});
