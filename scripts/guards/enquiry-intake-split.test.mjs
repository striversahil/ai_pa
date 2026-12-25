// enquiry-intake-split.test.mjs — Guard: engine-2 intake pairing is stable.
//
// Live report (Enquiry No 13 - 11 DEC TL) exposed name-based phase-2 pairing
// breaking when phase 1 stored the client's wording. The matcher is now
// replaced by a stable `lineId` carried by every phase-1 row + a snapshot
// signature captured before the AI calls and checked on a fresh read before
// merging (mid-flight user edits are never clobbered). No name-based
// matching exists any more.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/enquiry-intake-split.test.mjs`
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const { applyIntakeBulkResult } = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')));
const pureMod = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'vision-intake-parts', 'pure.ts')));
const { itemSnapshot, MAX_INTAKE_ITEMS } = pureMod;

describe('phase-1 split carries a stable lineId into stored rows', () => {
  const chunk = '1. Belt Fastener – 8 mm - 2 Box\n2. Staple Pin - 1 box';
  const pending = [{ name: chunk, qty: '', spec: chunk, media: [], aiPending: true }];
  const split = [
    { name: 'Belt Fastener – 8 mm - 2 Box', qty: '2 Box', spec: '8 mm', verbatim: 'Belt Fastener – 8 mm - 2 Box', lineId: 'li_aaa' },
    { name: 'Staple Pin - 1 box', qty: '1 box', spec: '', verbatim: 'Staple Pin - 1 box', lineId: 'li_bbb' },
  ];

  it('replaces a single pasted chunk and preserves every lineId', () => {
    const out = applyIntakeBulkResult(pending, split);
    assert.equal(out.length, 2);
    assert.equal(out[0].qty, '2 Box');
    assert.equal(out[0].spec, '8 mm');
    assert.deepEqual(out.map((it) => it.lineId), ['li_aaa', 'li_bbb']);
    assert.ok(out.every((it) => it.aiPending === undefined));
  });

  it('duplicate product wording keeps both rows and their own lineId', () => {
    const two = [split[0], { ...split[0], lineId: 'li_ccc' }];
    const out = applyIntakeBulkResult(pending, two);
    assert.equal(out.length, 2);
    assert.deepEqual(out.map((it) => it.lineId), ['li_aaa', 'li_ccc']);
  });

  it('still dedupes against real rows on a non-chunked merge and keeps lineId on fresh rows', () => {
    const existing = [
      { name: 'Belt Fastener', qty: '', spec: '', media: [] },
      { name: 'new', qty: '', spec: 'Belt Fastener – 8 mm - 2 Box', media: [], aiPending: true },
      { name: 'new2', qty: '', spec: 'unrelated', media: [], aiPending: true },
    ];
    const out = applyIntakeBulkResult(existing, split);
    assert.equal(out.length, 3);
    assert.equal(out[1].lineId, 'li_aaa');
  });

  it('preserves productId when an intake line already carries one', () => {
    const line = [{ ...split[0], productId: 'pi_belt_fastener' }];
    const out = applyIntakeBulkResult(pending, line);
    assert.equal(out[0].productId, 'pi_belt_fastener');
    assert.equal(out[0].lineId, 'li_aaa');
  });
});

describe('snapshot signature guards mid-flight edits', () => {
  const base = {
    lineId: 'li_aaa', name: 'Belt Fastener', qty: '2 Box', spec: '8 mm',
    verbatim: 'Belt Fastener – 8 mm - 2 Box', productId: 'pi_belt_fastener',
  };
  it('is stable for identical rows', () => {
    assert.equal(itemSnapshot({ ...base }), itemSnapshot({ ...base }));
  });
  it('changes when any editable identity field changes', () => {
    for (const patch of [
      { name: 'Staple Pin' }, { qty: '1 box' }, { spec: '10 mm' },
      { verbatim: 'changed wording' }, { productId: 'pi_other' }, { lineId: 'li_other' },
    ]) {
      assert.notEqual(itemSnapshot({ ...base, ...patch }), itemSnapshot(base), JSON.stringify(patch));
    }
  });
});

describe('intake keeps every line of a long enquiry', () => {
  it('caps at the shared 100-item storage ceiling, not 30/50', () => {
    assert.equal(MAX_INTAKE_ITEMS, 100);
    const io = readFileSync(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'vision-intake-parts', 'io.ts'), 'utf8');
    assert.ok(!io.includes('.slice(0, 30)'), '30-line router cap must stay removed');
    assert.ok(!io.includes('splitItems.slice(0, 50)'), '50-item persist cap must stay removed');
    assert.match(io, /\.slice\(0, MAX_INTAKE_ITEMS\)/);
    assert.match(io, /splitItems\.slice\(0, MAX_INTAKE_ITEMS\)/);
  });
});
