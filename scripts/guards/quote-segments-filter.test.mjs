// Guard: Consumer / Reseller / Unclassified chips on every quote card, coloured
// with the leaderboard palette, server-side segment filter + facets, saved
// views, and the compact shared FilterPopover.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');
const query = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/core-quote/query.ts'))).href);

describe('backend quote segments', () => {
  it('resolves segments with the same leaderboard classifier and exposes facets/filter', () => {
    const store = be('modules', 'core-quote', 'store.ts');
    const facets = be('modules', 'core-quote', 'facets.ts');
    const segments = be('modules', 'core-quote', 'segments.ts');
    assert.match(segments, /getEstimateSegments/);
    assert.match(segments, /applySegmentKind/);
    assert.match(segments, /classifyClients/);
    assert.match(store, /resolveQuoteSegments/);
    assert.match(facets, /segmentCounts/);
    assert.match(facets, /segmentFilterValues/);
    assert.match(be('modules', 'core-quote', 'types.ts'), /segment\?: QuoteSegment/);
    assert.match(be('worker', 'routes', 'core-quotes.ts'), /segment: String\(c\.req\.query\('segment'\)/);
    assert.deepEqual(query.segmentFilterValues('consumer, Reseller,bogus,unclassified'), ['consumer', 'reseller', 'unclassified']);
    assert.deepEqual(query.segmentFilterValues(''), []);
  });
});

describe('frontend quote segment chips + filter', () => {
  it('uses the shared leaderboard palette (emerald/violet/amber)', () => {
    const pill = fe('telecalling', 'segment-pill.ts');
    assert.match(pill, /consumer'\) return 'border-emerald-500\/30 bg-emerald-500\/10 text-emerald-700/);
    assert.match(pill, /reseller'\) return 'border-violet-500\/30 bg-violet-500\/10 text-violet-700/);
    assert.match(pill, /border-amber-500\/30 bg-amber-500\/10 text-amber-700/);
    const chip = fe('components', 'SegmentChip.tsx');
    assert.match(chip, /segment-pill/);
    assert.match(chip, /Consumer/);
    assert.match(chip, /Reseller/);
    assert.match(chip, /Unclassified/);
  });

  it('every quote card all statuses + drawer header carry the chip', () => {
    const card = fe('components', 'core-quote', 'QuotationCard.tsx');
    assert.match(card, /<SegmentChip segment=\{q\.segment\}/);
    const drawer = fe('components', 'core-quote', 'QuotationDrawer.tsx');
    assert.match(drawer, /<SegmentChip segment=\{quote\.segment\}/);
  });

  it('customer-type filter is in groups, server param, active chips and saved views', () => {
    const board = fe('components', 'core-quote', 'QuotationBoard.tsx');
    assert.match(board, /key: "segments", label: "Customer type"/);
    assert.match(board, /key: "consumer", label: "Consumer"/);
    assert.match(board, /key: "reseller", label: "Reseller"/);
    assert.match(board, /key: "unclassified", label: "Unclassified"/);
    assert.match(board, /const segment = segments\.join\(","\)/);
    assert.match(board, /status: statusParam, region, org, segment, from, to/);
    assert.match(board, /groups: \{ segments, regions, orgs, so: hasSo/);
    assert.match(board, /setSegments\(Array\.isArray\(v\.groups\?\.segments\)/);
    assert.match(board, /pillClass: segmentPillClass/);
    const api = fe('core-quote', 'api.ts');
    assert.match(api, /segmentCounts/);
    assert.match(api, /opts\.segment/);
  });

  it('FilterPopover is compact and supports coloured option chips', () => {
    const fp = fe('components', 'ui', 'FilterPopover.tsx');
    assert.match(fp, /w-\[380px\]/);
    assert.match(fp, /max-h-\[58vh\]/);
    assert.match(fp, /pillClass/);
    assert.match(fp, /function OptionChip/);
    assert.match(fp, /flex flex-wrap gap-1/);
    assert.doesNotMatch(fp, /w-\[560px\]/);
    const pill = fe('components', 'ui', 'FilterPopover.tsx');
    assert.match(pill, /ActiveFilterChips[\s\S]*pillClass/);
  });
});
