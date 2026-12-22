// crm-filters.test.mjs — Guard: multi-select region/BU filters + the shared
// FilterPopover on both dispatch views (2026-12-21).
//
// Master filters stay horizontal tabs; sub filters (regions + business units)
// live in the shared FilterPopover as comma-separated any-of filters.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const region = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/crm/region-filter.ts'))).href);
const org = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/sales-organizations/pure.ts'))).href);

const floor = readFileSync(join(FRONTEND_SRC, 'components/CrmDashboard.tsx'), 'utf8');
const sales = readFileSync(join(FRONTEND_SRC, 'components/SalesDispatchPanel.tsx'), 'utf8');

describe('multi-select region filter', () => {
  it('canonicalizes a comma list and treats all/empty as everything', () => {
    assert.equal(region.normalizeRegionFilter('R3, R1,R3'), 'R1,R3');
    assert.equal(region.normalizeRegionFilter(''), 'all');
    assert.equal(region.normalizeRegionFilter('all,R1'), 'all');
    assert.equal(region.normalizeRegionFilter('unmapped,r2'), 'R2,unmapped');
  });

  it('matches any selected region, including unmapped', () => {
    assert.equal(region.regionMatches('R3', 'R1,R3'), true);
    assert.equal(region.regionMatches('R2', 'R1,R3'), false);
    assert.equal(region.regionMatches('', 'unmapped,R1'), true);
    assert.equal(region.regionMatches('R4', 'all'), true);
  });
});

describe('multi-select business-unit filter', () => {
  it('canonicalizes a comma list and matches any selected unit', () => {
    assert.equal(org.normalizeOrgFilter('DPG, BUI,DPG'), 'BUI,DPG');
    assert.equal(org.normalizeOrgFilter(''), 'all');
    assert.equal(org.normalizeOrgFilter('all,BUI'), 'all');
    assert.equal(org.orgMatches('DPG', 'BUI,DPG'), true);
    assert.equal(org.orgMatches('BUI', 'DPG'), false);
    assert.equal(org.orgMatches('', 'unmapped'), true);
  });
});

describe('master filters horizontal, sub filters in the shared FilterPopover', () => {
  it('the CRM floor keeps status tabs horizontal; popover holds regions + BUs only', () => {
    assert.match(floor, /aria-label="Dispatch status"/);
    assert.match(floor, /TABS\.map/);
    assert.match(floor, /<FilterPopover/);
    assert.doesNotMatch(floor, /statusOptions=\{statusOptions\}/);
    assert.match(floor, /label: "Regions"/);
    assert.match(floor, /label: "Business units"/);
    assert.match(floor, /ActiveFilterChips/);
    assert.doesNotMatch(floor, /<FilterChips/);
  });

  it('the sales dispatch view shows Incomplete/Completed AND CRM status tabs; popover holds regions + BUs', () => {
    assert.match(sales, /aria-label="Dispatch bucket"/);
    assert.match(sales, /Incomplete\/Completed|"incomplete", "completed"/);
    assert.match(sales, /aria-label="Dispatch status"/);
    assert.match(sales, /STATUS_TABS\.map/);
    assert.match(sales, /<FilterPopover/);
    assert.doesNotMatch(sales, /statusOptions=\{statusOptions\}/);
    assert.match(sales, /label: "Regions"/);
    assert.match(sales, /label: "Business units"/);
    assert.match(sales, /ActiveFilterChips/);
    assert.doesNotMatch(sales, /<FilterChips/);
  });

  it('quotes use the same sub-filter popover + wide left search', () => {
    const quotes = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuotationBoard.tsx'), 'utf8');
    assert.match(quotes, /<FilterPopover/);
    assert.match(quotes, /label: "Regions"/);
    assert.match(quotes, /label: "Business units"/);
    assert.match(quotes, /ActiveFilterChips/);
    assert.doesNotMatch(quotes, /<FilterChips/);
    assert.match(quotes, /min-w-\[220px\] flex-1 max-w-xl/);
    assert.doesNotMatch(quotes, /statusOptions=\{statusOptions\}/);
  });
});