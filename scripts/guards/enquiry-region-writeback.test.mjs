// enquiry-region-writeback.test.mjs — region write-back stays strict.
//
// When an estimate's creator has no roster region (sales-head/manager rows),
// the heals resolve the home region through the Customer Master. This locks
// the write rule (pickWritebackRegion — stricter than the ledger on purpose):
// manual overrides and single-region exact matches write; fuzzy, ambiguous,
// region-less and invalid-region resolutions never write (row stays Unmapped
// for a human re-home). Mirror: client-segments-parts/pure.ts.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/enquiry-region-writeback.test.mjs`
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const {
  pickWritebackRegion, normalizeClientKey, buildMasterIndex, resolveExactMasterHits,
} = await import(
  bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'telecalling', 'client-segments-parts', 'pure.ts'))
);
const { readFileSync } = await import('node:fs');
const be = (...p) => readFileSync(join(BACKEND_DIR, ...p), 'utf8');

describe('region write-back rule', () => {
  it('exact match in a single region writes', () => {
    assert.strictEqual(
      pickWritebackRegion({ matchKind: 'exact', masterRegion: 'R2' }, ['R2']),
      'R2',
    );
  });

  it('manual override writes even without exact hits', () => {
    assert.strictEqual(
      pickWritebackRegion({ matchKind: 'manual', masterRegion: 'R3' }, []),
      'R3',
    );
  });

  it('exact key hitting two regions never writes', () => {
    assert.strictEqual(
      pickWritebackRegion({ matchKind: 'exact', masterRegion: 'R2' }, ['R2', 'R4']),
      '',
    );
  });

  it('fuzzy matches never write (ledger-only)', () => {
    for (const kind of ['fuzzy-unique', 'fuzzy-best']) {
      assert.strictEqual(pickWritebackRegion({ matchKind: kind, masterRegion: 'R1' }, ['R1']), '');
    }
  });

  it('ambiguous / none / region-less resolutions never write', () => {
    assert.strictEqual(pickWritebackRegion({ matchKind: 'ambiguous', masterRegion: '' }, []), '');
    assert.strictEqual(pickWritebackRegion({ matchKind: 'none', masterRegion: '' }, []), '');
    assert.strictEqual(pickWritebackRegion({ matchKind: 'exact', masterRegion: '' }, []), '');
    assert.strictEqual(pickWritebackRegion(null, ['R1']), '');
  });

  it('invalid regions never write', () => {
    assert.strictEqual(pickWritebackRegion({ matchKind: 'exact', masterRegion: 'R5' }, ['R5']), '');
    assert.strictEqual(pickWritebackRegion({ matchKind: 'manual', masterRegion: '' }, []), '');
  });

  it('keys normalize the same way the ledger joins on', () => {
    assert.strictEqual(normalizeClientKey('Sakambari Flour Mills WB'), 'SAKAMBARI FLOUR MILLS WB');
    assert.strictEqual(normalizeClientKey('Amar Jyoti Industries (UP)'), normalizeClientKey('amar jyoti industries'));
  });
});

describe('legal-suffix collisions stay ambiguous', () => {
  const master = [
    {
      id: 'r4-id', displayName: 'GANESH CONSUMER PRODUCTS LIMITED', companyName: 'GANESH CONSUMER PRODUCTS LIMITED',
      typeBase: 'Flour Mill', types: ['Flour Mill'], region: 'R4', state: 'Telangana',
    },
    {
      id: 'r2-id', displayName: 'GANESH CONSUMER PRODUCTS LTD', companyName: 'GANESH CONSUMER PRODUCTS LTD',
      typeBase: 'Flour Mill', types: ['Flour Mill'], region: 'R2', state: 'Uttar Pradesh',
    },
  ];
  const rules = new Map([['Flour Mill', 'consumer']]);

  it('two master rows in different regions resolve ambiguous, never the first row', () => {
    const idx = buildMasterIndex(master);
    const key = normalizeClientKey('GANESH CONSUMER PRODUCTS LTD');
    assert.equal(key, 'GANESH CONSUMER PRODUCTS');
    const out = resolveExactMasterHits(master, idx.exact.get(key) ?? [], rules);
    assert.equal(out.matchKind, 'ambiguous');
    assert.equal(out.master, null);
    assert.equal(out.regions.length, 2);
    assert.equal(out.segment, 'consumer');
  });

  it('one exact row still resolves exact with its region', () => {
    const one = [master[1]];
    const idx = buildMasterIndex(one);
    const out = resolveExactMasterHits(one, idx.exact.get('GANESH CONSUMER PRODUCTS') ?? [], rules);
    assert.equal(out.matchKind, 'exact');
    assert.equal(out.master?.id, 'r2-id');
    assert.deepEqual(out.regions, ['R2']);
  });
});

describe('region propagation reaches quote mirror Estimate rows', () => {
  it('syncEnquiryLinkRegion updates cq:/zq- mirrors and resolver has safe fallback', () => {
    const sync = be('src', 'modules', 'sales-regions', 'region-sync.ts');
    assert.match(sync, /cq:\$\{str\(\(r as any\)\.id\)\}/);
    assert.match(sync, /UPDATE "Estimate" SET region = \? WHERE estimateId IN/);
    assert.match(sync, /matchCustomerId\(d, \{/);
  });

  it('direct re-home applies only to creators with no roster region', () => {
    const io = be('src', 'automations', 'telecalling', 'service-parts', 'io.ts');
    assert.match(io, /isRehomedDirect[\s\S]{0,500}creatorIndex\.regionById\.get\(creator\)/);
  });

  it('migration 0292 repairs all quote→Estimate mirror drift', () => {
    const sql = readFileSync(join(BACKEND_DIR, 'migrations', '0292_repair_quote_estimate_region_mirrors.sql'), 'utf8');
    assert.match(sql, /UPDATE Estimate/);
    assert.match(sql, /cq:/);
    assert.match(sql, /q\.region <> ''/);
  });
});
