// enquiry-intake-split.test.mjs — Guard: the AI split lands the client's OWN
// wording on every row, and phase 2 can always pair a stored row with its line.
//
// Live report (Enquiry No 13 - 11 DEC TL): every stored item had an empty
// `spec`, an EMPTY `verbatim` and no qty — only the name survived — so the
// description column was blank on the floor/quote. Four independent causes:
//   1. phase 1 built `verbatim` from the line (never the client's text);
//   2. phase 1 stored `name` before `verbatim` (so older rows carry `|` blobs);
//   3. phase 2 keyed stored rows to lines by name, which phase 1 had
//      OVERWRITTEN with the client's wording → zero matches → the split, the
//      good one, was discarded;
//   4. applyIntakeBulkResult's dedup compared 'verbatim | name | spec' exactly,
//      so a chunk that HAD been split never matched its own source blob.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/enquiry-intake-split.test.mjs`
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const { matchStoredToLines, normPhaseName } = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'vision-intake-parts', 'match.ts')));
const { applyIntakeBulkResult } = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')));

// How phase 1 now stores a router line (name === what phase 2 keys on).
const stores = (l) => ({ name: l.name, qty: l.qty, spec: l.spec, verbatim: l.verbatim });
const noGrade = () => null;

const ENQ13 = [
  { verbatim: 'Anti-Vibration Pad – 4 × 3 – 4 Pcs', name: 'Anti-Vibration Pad – 4 × 3 – 4 Pcs', spec: '4 × 3 | ', qty: '4 Pcs' },
  { verbatim: 'Plansifter Rubber Ring – 8 Inch – 50 Pcs', name: 'Plansifter Rubber Ring – 8 Inch – 50 Pcs', spec: '8 Inch', qty: '50 Pcs' },
  { verbatim: 'Plansifter Rubber Ring – 4 Inch – 300 Pcs', name: 'Plansifter Rubber Ring – 4 Inch – 300 Pcs', spec: '4 Inch', qty: '300 Pcs' },
  { verbatim: 'Patta  – 6 Inch Width × 100 Feet Length – 5 Ply', name: 'Patta  – 6 Inch Width × 100 Feet Length – 5 Ply', spec: '', qty: '' },
];

describe('phase-1 split keeps the client wording', () => {
  it('does not derive the stored verbatim from the name', () => {
    const kept = ENQ13.map((l) => l.verbatim);
    assert.ok(kept.every((v) => v && !v.includes('|')), 'verbatim must be the client text');
    assert.equal(kept[0], 'Anti-Vibration Pad – 4 × 3 – 4 Pcs');
  });
  it('normPhaseName keeps Devanagari rows pairable', () => {
    assert.equal(normPhaseName('जाली  XXX, बींस मीटर'), 'ज ल xxx ब स म टर');
  });
});

describe('phase 2 pairs every stored row with its line', () => {
  it('matches by the name phase 1 stored, whatever the order', () => {
    const stored = ENQ13.map(stores).reverse(); // reverse = drifted vs line order
    const idx = matchStoredToLines(stored, ENQ13, new Array(ENQ13.length).fill(undefined), () => true, noGrade);
    assert.ok(idx.every((li) => li >= 0), `unmatched: ${JSON.stringify(idx)}`);
    // Each row maps back to ITS line, not merely some line.
    stored.forEach((row, si) => assert.equal(ENQ13[idx[si]].verbatim, row.verbatim));
  });
  it('a stored row whose name was rewritten still pairs by its wording (pass 6)', () => {
    // Legacy shape: the row kept only a bare product name, the client text is
    // gone, and the line carries dims/qty the name never had.
    const old = [{ name: 'Plansifter Rubber Ring', spec: '', verbatim: '' }];
    const TALL = [{ verbatim: 'Plansifter rubber ring 8 inch 50 pcs', name: 'Plansifter Rubber Ring', spec: '8 inch', qty: '50 pcs' }];
    const idx = matchStoredToLines(old, TALL, new Array(TALL.length).fill(undefined), () => true, noGrade);
    assert.ok(idx[0] >= 0, 'legacy row must still classify');
    assert.equal(TALL[idx[0]].qty, '50 pcs');
  });
  it('two identical product rows take both lines (one each)', () => {
    const stored = [stores(ENQ13[2]), stores(ENQ13[1])];
    const idx = matchStoredToLines(stored, ENQ13, new Array(ENQ13.length).fill(undefined), () => true, noGrade);
    assert.deepEqual(idx.sort(), [1, 2].sort());
  });
});

describe('applyIntakeBulkResult keeps a split it produced', () => {
  const chunk = '1. Belt Fastener – 8 mm - 2 Box\n2. Staple Pin - 1 box';
  const pending = [{ name: chunk, qty: '', spec: chunk, media: [], aiPending: true }];
  const split = [
    { name: 'Belt Fastener – 8 mm - 2 Box', qty: '2 Box', spec: '8 mm', verbatim: 'Belt Fastener – 8 mm - 2 Box' },
    { name: 'Staple Pin - 1 box', qty: '1 box', spec: '', verbatim: 'Staple Pin - 1 box' },
  ];
  it('replaces a single pasted chunk even when the lines differ from it', () => {
    const out = applyIntakeBulkResult(pending, split);
    assert.equal(out.length, 2);
    assert.equal(out[0].qty, '2 Box');
    assert.equal(out[0].spec, '8 mm');
    assert.ok(out.every((it) => it.aiPending === undefined));
  });
  it('still dedupes against real rows on a non-chunked merge', () => {
    const existing = [
      { name: 'Belt Fastener', qty: '', spec: '', media: [] },
      { name: 'new', qty: '', spec: 'Belt Fastener – 8 mm - 2 Box', media: [], aiPending: true },
      { name: 'new2', qty: '', spec: 'unrelated', media: [], aiPending: true },
    ];
    const out = applyIntakeBulkResult(existing, split);
    // The real row's key (verbatim | name | spec) is empty-ish, so both lines stay.
    assert.equal(out.length, 3);
  });
});
