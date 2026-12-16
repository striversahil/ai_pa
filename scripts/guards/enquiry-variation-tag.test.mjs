// Guard: the amendment marker that lets the management panel say WHY a quoted
// enquiry came back (founder ask 2026-12-16). Three things must hold:
//   1. a line appended to a sent enquiry is tagged 'new_line' (a fresh rate
//      must be SOURCED),
//   2. a spec change on an already-quoted line is tagged 'spec_revised' (the
//      existing rate must be REVISED),
//   3. the tag clears when the work is done, so the strip shows only
//      OUTSTANDING amendments.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const pure = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts'), { alias: { '@': join(BACKEND_DIR, 'src') } }));

const item = (name, extra = {}) => ({ name, qty: '1', spec: 'spec-' + name, media: [], ...extra });
const sent = (items) => ({ rateStatus: 'sent', items, estNumber: 'EST-1' });

describe('amendment markers', () => {
  it('appending a line to a sent enquiry tags it new_line', () => {
    const updates = { items: [item('a', { finalRate: 10 }), item('b', { finalRate: 11 }), item('c')] };
    const reopened = pure.applyImplicitSentRevision(updates, { stored: sent([item('a'), item('b')]) });
    assert.equal(reopened, true);
    assert.equal(updates.items[0].variation, undefined, 'the original lines keep no tag');
    assert.equal(updates.items[1].variation, undefined);
    assert.equal(updates.items[2].variation, 'new_line', 'the appended line is the amendment');
  });

  it('an edit or reorder is not an amendment', () => {
    const updates = { items: [item('a', { spec: 'changed' }), item('b')] };
    const reopened = pure.applyImplicitSentRevision(updates, { stored: sent([item('a'), item('b')]) });
    assert.equal(reopened, false);
  });

  it('a spec change on an already-quoted line tags spec_revised', () => {
    const stored = [item('a', { rates: [{ vendor: 'V', rate: 5 }] })];
    const incoming = [{ ...item('a', { spec: 'the NEW spec' }), rates: [{ vendor: 'V', rate: 5 }] }];
    const out = pure.normalizeItemWrites(incoming, { storedItems: stored, privileged: true, restricted: false, actingProcurement: true });
    assert.equal(out[0].variation, 'spec_revised');
  });

  it('a spec change on an UNQUOTED line is not a revision', () => {
    const stored = [item('a')];
    const incoming = [{ ...item('a', { spec: 'first spec' }) }];
    const out = pure.normalizeItemWrites(incoming, { storedItems: stored, privileged: true, restricted: false, actingProcurement: true });
    assert.equal(out[0].variation, undefined, 'nothing was quoted, so no rate needs revising');
  });

  it('deciding an item clears its amendment tag', () => {
    const stored = [item('a', { rates: [{ vendor: 'V', rate: 5 }], variation: 'spec_revised' })];
    const incoming = [{ ...item('a'), rates: [{ vendor: 'V', rate: 5 }], finalRate: 9, selectedVendor: 'V', markup: 80 }];
    const out = pure.normalizeItemWrites(incoming, { storedItems: stored, privileged: true, restricted: false, actingProcurement: false });
    assert.equal(out[0].variation, undefined);
  });

  it('an outstanding tag survives an unrelated save', () => {
    const stored = [item('a', { variation: 'new_line' })];
    const incoming = [{ ...item('a', { qty: '2' }) }];
    const out = pure.normalizeItemWrites(incoming, { storedItems: stored, privileged: true, restricted: false, actingProcurement: true });
    assert.equal(out[0].variation, 'new_line', 'still owed until it is priced or decided');
  });
});