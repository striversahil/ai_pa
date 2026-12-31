// Guard: Quotes sort + rich combinable filters + KPI tiles + drawer
// Previous/Next navigation + Draft tab + one-click reverse.
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleWorkerToFile, bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const m = await import(pathToFileURL(await bundleWorkerToFile([
  ['listQuotes', 'modules/core-quote/store.ts'],
  ['quoteNeighbors', 'modules/core-quote/neighbors.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
])).href);
const beFacets = await import(pathToFileURL(await bundleToFile(join(BACKEND_DIR, 'src/modules/core-quote/facets.ts'))).href);
const feFilters = await import(pathToFileURL(await bundleToFile(join(FRONTEND_SRC, 'core-quote/filters.ts'), { alias: { '@': FRONTEND_SRC } })).href);
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');

// Fixture dates are relative to run time: stale/follow-up thresholds are real
// clock windows (3 days), so hardcoded dates made this guard fail after 10:00 UTC.
const NOW = Date.now();
const ago = (days) => new Date(NOW - days * 86_400_000).toISOString();
const istDay = (iso) => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 10);
const Q1_AT = ago(20);
const Q2_AT = ago(8);
const Q3_AT = ago(2);
const Q4_AT = ago(5);

let sql, db;
const TABLES = ['core_quote', 'core_quote_item', 'core_quote_comment', 'core_quote_so_link', 'Enquiry',
  'Estimate', 'EstimateDetail', 'core_customer', 'ClientTypeRule', 'ClientSegment', 'Setting', 'ClientLink', 'SalesRegion',
  'SalesOrganization', 'CrmSalesOrder', 'core_quote_attachment'];

beforeEach(() => {
  ({ sql, db } = sqliteD1(TABLES));
  m.initD1({ DB: db });
  insertRow(sql, 'core_customer', { id: 'c1', zohoCustomerId: 'z1', displayName: 'Mill A', companyName: 'Mill A', customerTypeBase: 'Flour Mill', customerTypesJson: '["Flour Mill"]' });
  insertRow(sql, 'core_customer', { id: 'c2', zohoCustomerId: 'z2', displayName: 'Trader B', companyName: 'Trader B', customerTypeBase: 'Trader', customerTypesJson: '["Trader"]' });
  insertRow(sql, 'ClientTypeRule', { typeBase: 'Trader', segment: 'reseller' });
  for (const [id, name] of [['q1', 'Mill A'], ['q2', 'Trader B'], ['q3', 'Unknown C'], ['q4', 'Mill A']]) {
    insertRow(sql, 'Estimate', { estimateId: `cq:${id}`, estimateNumber: `EST-${id}`, customerName: name, status: 'sent' });
  }
  const row = (id, clientName, status, total, createdAt, extra = {}) => insertRow(sql, 'core_quote', {
    id, quoteNo: `EST-${id}`, clientName, status, total, region: 'R1', org: 'BUI', enquiryId: '',
    createdAt, updatedAt: createdAt, ...extra,
  });
  row('q1', 'Mill A', 'sent', 100, Q1_AT, { customerId: 'c1' });
  row('q2', 'Trader B', 'sent', 500, Q2_AT, { customerId: 'c2', region: 'R2', soId: 'so1' });
  row('q3', 'Unknown C', 'draft', 50, Q3_AT);
  row('q4', 'Mill A', 'accepted', 300, Q4_AT, { customerId: 'c1' });
});

const base = { status: [], region: '', org: '', segment: '' };
const ids = (res) => res.rows.map((r) => r.id);

describe('sort + rich filters + KPI facets (runtime)', () => {
  it('sorts by value both ways, activity and newest/oldest', async () => {
    const desc = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, sort: 'value_desc' });
    assert.deepEqual(ids(desc), ['q2', 'q4', 'q1', 'q3']);
    const asc = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, sort: 'value_asc' });
    assert.deepEqual(ids(asc), ['q3', 'q1', 'q4', 'q2']);
    const newest = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, sort: 'newest' });
    assert.deepEqual(ids(newest), ['q3', 'q4', 'q2', 'q1']);
    const oldest = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, sort: 'oldest' });
    assert.deepEqual(ids(oldest), ['q1', 'q2', 'q4', 'q3']);
  });

  it('filters by value above/below/between and keeps KPIs on the filtered set', async () => {
    const above = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, valueMin: 200, sort: 'value_desc' });
    assert.deepEqual(ids(above), ['q2', 'q4']);
    assert.equal(above.facets.kpis.open, 1);
    assert.equal(above.facets.kpis.accepted, 1);
    assert.equal(above.facets.kpis.openValue, 500);
    const below = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, valueMax: 100, sort: 'value_asc' });
    assert.deepEqual(ids(below), ['q3', 'q1']);
    assert.equal(below.facets.kpis.open, 2);
    const between = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, valueMin: 100, valueMax: 300, sort: 'value_desc' });
    assert.deepEqual(ids(between), ['q4', 'q1']);
  });

  it('combines customer type + region + value + follow-up due + SO link', async () => {
    const combo = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, segment: 'consumer', region: 'R1', valueMin: 50 });
    assert.deepEqual(ids(combo), ['q4', 'q1']);
    assert.equal(combo.facets.kpis.accepted, 1);
    const due = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, status: ['draft', 'issued', 'sent'], followUpDue: true, sort: 'newest' });
    assert.deepEqual(ids(due), ['q3', 'q2', 'q1'], 'open quotes needing a follow-up (no schedule/note)');
    assert.equal(due.facets.kpis.stale, 2);
    const so = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, hasSo: 'yes' });
    assert.deepEqual(ids(so), ['q2']);
    const noSo = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, hasSo: 'no' });
    assert.deepEqual(ids(noSo).sort(), ['q1', 'q3', 'q4']);
  });

  it('date window + search narrow rows and KPI tiles', async () => {
    const window = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, from: istDay(Q2_AT), to: istDay(Q3_AT), sort: 'value_desc' });
    assert.deepEqual(ids(window), ['q2', 'q4', 'q3']);
    assert.equal(window.facets.kpis.open, 2);
    const search = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: 'Trader' }, { ...base });
    assert.deepEqual(ids(search), ['q2']);
    assert.equal(search.facets.kpis.openValue, 500);
  });

  it('neighbour lookup follows the same filtered + sorted list across pages', async () => {
    const f = { ...base, status: ['draft', 'issued', 'sent'], sort: 'value_desc' };
    const first = await m.quoteNeighbors(db, f, '', 'q2');
    assert.deepEqual(first, { prevId: '', nextId: 'q1', index: 1, total: 3 });
    const mid = await m.quoteNeighbors(db, f, '', 'q1');
    assert.deepEqual(mid, { prevId: 'q2', nextId: 'q3', index: 2, total: 3 });
    const last = await m.quoteNeighbors(db, f, '', 'q3');
    assert.deepEqual(last, { prevId: 'q1', nextId: '', index: 3, total: 3 });
    const filtered = await m.quoteNeighbors(db, { ...base, segment: 'consumer', sort: 'value_desc' }, '', 'q1');
    assert.deepEqual(filtered, { prevId: 'q4', nextId: '', index: 2, total: 2 });
  });

  it('backend route parses the shared filters + neighbour endpoint is wired', () => {
    const route = be('worker', 'routes', 'core-quotes.ts');
    assert.match(route, /valueMin: num\(c\.req\.query\('valueMin'\)\)/);
    assert.match(route, /valueMax: num\(c\.req\.query\('valueMax'\)\)/);
    assert.match(route, /followUpDue: flag\(c\.req\.query\('followUpDue'\)\)/);
    assert.match(route, /hasSo: hasSoRaw/);
    assert.match(route, /app\.get\('\/api\/core-quotes\/:id\/neighbors'/);
    assert.match(be('modules', 'core-quote', 'query.ts'), /cq\.total >= \?/);
    assert.match(be('modules', 'core-quote', 'query.ts'), /cq\.total <= \?/);
  });
});

describe('sort/filter frontend + mirror', () => {
  it('sort keys and one-click reverse match the backend mirror', () => {
    assert.deepEqual([...feFilters.QUOTE_SORT_OPTIONS].map((o) => o.key), [...beFacets.QUOTE_SORT_KEYS]);
    for (const key of beFacets.QUOTE_SORT_KEYS) {
      assert.equal(feFilters.reverseQuoteSort(key), beFacets.reverseSort(key), key);
    }
    assert.equal(feFilters.reverseQuoteSort('value_desc'), 'value_asc');
    assert.equal(feFilters.reverseQuoteSort('value_asc'), 'value_desc');
  });

  it('value above/below/between maps to inclusive bounds and labels', () => {
    assert.deepEqual(feFilters.quoteValueBounds('above', '80000', ''), { valueMin: 80000 });
    assert.deepEqual(feFilters.quoteValueBounds('below', '80000', ''), { valueMax: 80000 });
    assert.deepEqual(feFilters.quoteValueBounds('between', '90000', '80000'), { valueMin: 80000, valueMax: 90000 });
    assert.deepEqual(feFilters.quoteValueBounds('above', '', ''), {});
    assert.equal(feFilters.quoteValueLabel('above', '80000', ''), 'Value above ₹80,000');
  });

  it('Sort is OUTSIDE FilterPopover (standalone control); QuoteFilterExtras has value + date controls', () => {
    const fp = fe('components', 'ui', 'FilterPopover.tsx');
    assert.doesNotMatch(fp, /FilterSortControl|Reverse sort direction|Sort quotes/);
    assert.match(fp, /extra\?: React\.ReactNode/);
    const sort = fe('components', 'core-quote', 'QuoteSortControl.tsx');
    assert.match(sort, /QUOTE_SORT_OPTIONS/);
    assert.match(sort, /Reverse sort direction/);
    assert.match(sort, /Reverse/);
    const extras = fe('components', 'core-quote', 'QuoteFilterExtras.tsx');
    assert.match(extras, /Quote value \(₹\)/);
    assert.match(extras, /Reverse above \/ below/);
    assert.match(extras, /Created date/);
    assert.match(extras, /Above/);
    assert.match(extras, /Below/);
    assert.match(extras, /Between/);
  });

  it('board wires combinable filters, sort/reverse, saved views, KPI tiles and Draft tab', () => {
    const board = fe('components', 'core-quote', 'QuotationBoard.tsx');
    assert.match(board, /key: "draft", label: "Draft"/);
    assert.match(board, /<QuoteSortControl/);
    assert.match(board, /reverseQuoteSort/);
    assert.match(board, /QuoteFilterExtras/);
    assert.match(board, /valueMin: valueBounds\.valueMin \?\? ""/);
    assert.match(board, /aria-pressed=\{followUpDue\}/);
    assert.doesNotMatch(board, /hasSo/);
    assert.doesNotMatch(board, /label: "Sales order"/);
    assert.doesNotMatch(board, /label: "Follow-up"/);
    assert.match(board, /groups: \{ segments, regions, orgs \}/);
    assert.doesNotMatch(board, /All open/);
    assert.match(board, /useState<BoardTab>\("sent"\)/);
    assert.match(board, /aria-label="Quote status"[\s\S]*<QuoteAnalysisStrip/);
    assert.match(board, /updating=\{kpiUpdating\}/);
    const strip = fe('components', 'core-quote', 'QuoteAnalysisStrip.tsx');
    assert.match(strip, /aria-busy=\{!!updating\}/);
    assert.match(board, /meta: \{ valueFilter, from, to, sort, analysis: analysisParam, followUpDue \}/);
    assert.match(board, /onCloned=\{\(newId\) => \{ setOpenQuote\(\{ id: newId, initialPane: "items" \}\); setTab\("draft"\); list\.refresh\(\); \}\}/);
    const queue = fe('core-quote', 'queue.ts');
    assert.match(queue, /"draft" \| "sent" \| "accepted" \| "declined"/);
  });

  it('drawer has Previous/Next navigation wired to the filtered neighbour lookup', () => {
    const drawer = fe('components', 'core-quote', 'QuotationDrawer.tsx');
    assert.match(drawer, />Previous</);
    assert.match(drawer, />Next</);
    assert.match(drawer, /q\.neighbors\?\.prevId/);
    assert.match(drawer, /q\.neighbors\?\.nextId/);
    assert.match(drawer, /q\.neighbors\.index/);
    assert.match(drawer, /navFilters\?: QuoteQueryParams/);
    const hook = fe('core-quote', 'useQuote.ts');
    assert.match(hook, /fetchQuoteNeighbors/);
    assert.match(hook, /neighbors: nav\.data/);
    const api = fe('core-quote', 'api.ts');
    assert.match(api, /export function fetchQuoteNeighbors/);
    assert.match(api, /export interface QuoteNeighbors/);
  });
});
