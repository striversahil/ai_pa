// debtors-region-labels.test.mjs — Guard: Debtors Tracker region labels + master authority.
//
// The Sales Controller's `SalesRegion` catalog owns the R1–R4 display names
// (live payload `regions`). Debtors Tracker must never import the stale
// hardcoded taxonomy, and region mapping must follow Customer Master's
// district-derived `region` only (never the legacy Zoho zone fallback).
// Summary receivables cards: Total debtors receivable (red) + Gross due; the
// old Not due / Advance received / Net due cards stay removed (no credit period).
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8');

describe('debtors region labels + master authority', () => {
  it('payload carries live region catalog names on both sides', () => {
    const be = read('founder-os_backend', 'src', 'automations', 'debtors-tracker', 'types-parts', 'types.ts');
    const fe = read('founder-os_frontend', 'src', 'debtors-tracker', 'types.ts');
    assert.match(be, /regions:\s*\{\s*code:\s*string;\s*name:\s*string\s*\}\[\]/, 'backend payload missing regions');
    assert.match(fe, /regions:\s*\{\s*code:\s*string;\s*name:\s*string\s*\}\[\]/, 'frontend payload missing regions');
    assert.match(read('founder-os_backend', 'src', 'automations', 'debtors-tracker', 'payload.ts'), /loadSalesRegions|loadLiveMasterRegions/);
  });

  it('debtors labels no longer use the stale hardcoded taxonomy', () => {
    const regions = read('founder-os_frontend', 'src', 'debtors-tracker', 'regions.ts');
    assert.doesNotMatch(regions, /@\/telecalling\/regions/, 'debtors regions.ts must not import stale taxonomy');
    assert.match(regions, /regions\?: readonly DebtorRegionOption\[\]/, 'label helpers must accept live catalog names');
  });

  it('region matching trusts Customer Master region only (no Zoho zone fallback)', () => {
    const pure = read('founder-os_backend', 'src', 'automations', 'debtors-tracker', 'region-map-parts', 'pure.ts');
    assert.doesNotMatch(pure, /regionForZone/, 'Zoho zone fallback must not be used');
  });

  it('master region updates write through to master-sourced debtors rows only', () => {
    const sync = read('founder-os_backend', 'src', 'modules', 'sales-regions', 'debtors-sync.ts');
    assert.match(sync, /regionSource" = 'master'/, 'sync must target master-sourced rows only');
    assert.match(sync, /DebtorInvoice/, 'sync must mirror invoices');
    assert.match(read('founder-os_backend', 'src', 'modules', 'sales-regions', 'region-units.ts'), /syncMasterDebtorsRegion/);
    assert.match(read('founder-os_backend', 'src', 'modules', 'sales-regions', 'region-all.ts'), /syncAllMasterDebtorsRegions/);
  });

  it('summary keeps only the Total debtors receivable (red) card', () => {
    const summary = read('founder-os_frontend', 'src', 'components', 'debtors-tracker', 'tabs', 'SummaryTab.tsx');
    assert.match(summary, /label="Total debtors receivable"[^\n]*accent="rose"/, 'Total card must be red');
    assert.doesNotMatch(summary, /label="Not due"/, 'Not due card must stay removed');
    assert.doesNotMatch(summary, /label="Gross due \/ overdue"/, 'Gross due card must stay removed');
    assert.doesNotMatch(summary, /label="Advance received"/, 'Advance received card must stay removed');
    assert.doesNotMatch(summary, /label="Net due"/, 'Net due card must stay removed');
  });

  it('customer ageing defaults to sorting by total receivable desc', () => {
    const ageing = read('founder-os_frontend', 'src', 'components', 'debtors-tracker', 'tabs', 'AgeingTab.tsx');
    assert.match(ageing, /useState<SortKey>\("totalReceivable"\)/, 'default sort must be total receivable');
    assert.match(ageing, /\["totalReceivable", "Total receivable"\],\s*\["grossDue", "Gross due"\]/, 'Total receivable chip must lead');
  });

  it('every summary KPI uses total receivable (strip, distribution, promises)', () => {
    const strip = read('founder-os_frontend', 'src', 'components', 'debtors-tracker', 'tabs', 'summary-tab', 'RegionStrip.tsx');
    assert.match(strip, /r\.totalReceivable/, 'region strip must show total receivable');
    assert.doesNotMatch(strip, /grossDue/, 'region strip must not use gross due');
    const promises = read('founder-os_frontend', 'src', 'debtors-tracker', 'promise-summary.ts');
    assert.match(promises, /row\.totalReceivable/, 'promise summary must use total receivable');
    assert.doesNotMatch(promises, /netDue/, 'promise summary must not use net due');
  });
});
