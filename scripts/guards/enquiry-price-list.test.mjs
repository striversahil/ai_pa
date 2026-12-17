// Guard: Procurement's "Refer to price list" bypass (founder ask 2026-12-17).
//
// An item priced from the shared price list is marked `rateAvailable` with a
// `rateAvailableNote` ("Refer to price list"), which skips the entire
// procurement → management loop and reads to Sales as rate available. The
// note + timestamp live only while the bypass is on and must never reach a
// vendor/markup payload. Pure + source checks, no DB.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const parse = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'parse.ts')));
const writes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')));
const scopes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'scopes.ts')));
const queues = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'queues.ts')));
const desk = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'item-desk.ts'), { alias: { '@': FRONTEND_SRC } }));
const read = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const readRoot = (...p) => readFileSync(join(...p), 'utf8');

const at = '2026-12-17T05:00:00.000Z';
const writeCtx = (storedItems) => ({ storedItems, privileged: false, restricted: false, actingProcurement: false, surface: 'procurement' });
const storedItem = { name: 'Belt', qty: '10 m', spec: 'conveyor', rateAvailable: true, rateAvailableNote: 'Refer to price list', rateAvailableAt: at };

describe('refer to price list', () => {
  it('parse round-trips the note + timestamp', () => {
    const parsed = parse.parseItems(JSON.stringify([{
      name: 'Belt', qty: '10 m', spec: 'conveyor',
      rateAvailable: true, rateAvailableNote: 'Refer to price list', rateAvailableAt: at,
    }]));
    assert.equal(parsed[0].rateAvailableNote, 'Refer to price list');
    assert.equal(parsed[0].rateAvailableAt, at);
  });

  it('pickEnquiryFields accepts the referral fields from a write', () => {
    const picked = parse.pickEnquiryFields({ items: [{ name: 'Belt', qty: '10 m', spec: 'conveyor', rateAvailable: true, rateAvailableNote: 'Refer to price list' }] });
    assert.equal(picked.items[0].rateAvailable, true);
    assert.equal(picked.items[0].rateAvailableNote, 'Refer to price list');
  });

  it('setting the referral stamps the note + time; clearing removes both', () => {
    const set = writes.normalizeItemWrites(
      [{ name: 'Belt', qty: '10 m', spec: 'conveyor', rateAvailable: true, rateAvailableNote: 'Refer to price list' }],
      writeCtx([{ name: 'Belt', qty: '10 m', spec: 'conveyor' }]),
    );
    assert.equal(set[0].rateAvailable, true);
    assert.equal(set[0].rateAvailableNote, 'Refer to price list');
    assert.ok(set[0].rateAvailableAt, 'server stamps when the bypass turns on');

    const clear = writes.normalizeItemWrites(
      [{ name: 'Belt', qty: '10 m', spec: 'conveyor', rateAvailable: false, rateAvailableNote: undefined }],
      writeCtx([storedItem]),
    );
    assert.equal(clear[0].rateAvailable, false);
    assert.equal(clear[0].rateAvailableNote, undefined);
    assert.equal(clear[0].rateAvailableAt, undefined);
  });

  it('a save that merely echoes the row back never loses the note', () => {
    const echo = writes.normalizeItemWrites(
      [{ name: 'Belt', qty: '10 m', spec: 'conveyor', rateAvailable: true }],
      { ...writeCtx([storedItem]), privileged: true, surface: 'management' },
    );
    assert.equal(echo[0].rateAvailableNote, 'Refer to price list');
    assert.equal(echo[0].rateAvailableAt, at);
  });

  it('the sales payload keeps the note but still strips vendor + margin', () => {
    const row = scopes.stripMarginFields(
      { items: [{ name: 'Belt', rateAvailable: true, rateAvailableNote: 'Refer to price list', selectedVendor: 'V', markup: 10 }] },
      { hideRequests: true },
    );
    assert.equal(row.items[0].rateAvailableNote, 'Refer to price list');
    assert.equal(row.items[0].selectedVendor, undefined);
    assert.equal(row.items[0].markup, undefined);
  });

  it('a referred item owes no desk and skips the management loop', () => {
    const item = { name: 'Belt', rateAvailable: true, rateAvailableNote: 'Refer to price list', rates: [{ vendor: 'V', rate: 10 }] };
    assert.equal(queues.itemNeedsDecision(item), false, 'backend: no decision owed');
    assert.equal(queues.itemNeedsRates({ ...item, rates: [] }), false, 'backend: no rate owed');
    const b = desk.itemBuckets({ id: 'e', items: [item] });
    assert.deepEqual([b.sales, b.procurement, b.management, b.query], [[], [], [], []]);
    assert.deepEqual(b.closed, [0], 'counts as decided / closed');
  });

  it('the procurement card and queue wire the referral action', () => {
    const card = read('components', 'ProcurementItemCard.tsx');
    assert.match(card, /Refer to price list/);
    assert.match(card, /onReferPriceList\?\.\(refer: boolean\)|onReferPriceList/);
    assert.match(read('components', 'ProcurementQueue.tsx'), /handleReferPriceList/);
    assert.match(read('components', 'SpecificationsSection.tsx'), /rateAvailableNote/);
    assert.match(readRoot('founder-os_backend', 'src', 'modules', 'enquiries', 'redaction.ts'), /rateAvailableNote/);
  });
});
