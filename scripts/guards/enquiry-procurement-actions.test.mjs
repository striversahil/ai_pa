// enquiry-procurement-actions.test.mjs — Guard: procurement dashboard actions.
//
// 1. "Management rate": procurement can escalate an unquoted item to
//    Management for a final-price-only decision (`internalRates: true`).
//    Procurement can set it but never clear it; stale echoes cannot clear it;
//    sales cannot set it; Management enters only the final price and the item
//    lands in Pending from Management.
// 2. AI spec flags can be withdrawn from the procurement dashboard (AI flags
//    are server-opened as Management) without allowing sales to withdraw them.
// 3. Procurement can delete one vendor quote via the explicit removedRates
//    key without touching other quotes.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/enquiry-procurement-actions.test.mjs`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const writes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')));
const loops = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'loops-parts', 'pure.ts')));
const queues = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'queues.ts')));
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

const AT = '2026-12-22T09:00:00.000Z';
const AI_FLAG = {
  id: 'lp_ai_width', kind: 'spec', text: 'Width (mm)', openedBy: 'management',
  openedAt: AT, holder: 'sales', status: 'open', origin: 'ai', specProductId: 'prod_belt',
};
const HUMAN_FLAG = {
  id: 'lp_human_size', kind: 'spec', text: 'Size?', openedBy: 'management',
  openedAt: AT, holder: 'sales', status: 'open',
};
const ctx = (surface, storedItems, opts = {}) => ({
  storedItems,
  privileged: surface === 'management',
  restricted: false,
  actingProcurement: surface === 'procurement',
  surface,
  ...opts,
});

describe('procurement can withdraw AI spec flags, sales cannot', () => {
  it('procurement-surface withdraw closes the open AI flag and clears its completeness hold', () => {
    const stored = { name: 'Belt', qty: '10', spec: '', rates: [], loops: [AI_FLAG] };
    const out = writes.normalizeItemWrites(
      [{ ...stored, loopWithdraw: { id: AI_FLAG.id } }],
      ctx('procurement', [stored]),
    )[0];
    assert.equal(out.loops.find((l) => l.id === AI_FLAG.id).status, 'withdrawn');
    assert.deepEqual(out.kypMissing, []);
    assert.equal(out.kypComplete, true);
  });

  it('sales cannot withdraw an AI spec flag', () => {
    const stored = { name: 'Belt', qty: '10', spec: '', rates: [], loops: [AI_FLAG] };
    const out = writes.normalizeItemWrites(
      [{ ...stored, loopWithdraw: { id: AI_FLAG.id } }],
      ctx('sales', [stored]),
    )[0];
    assert.equal(out.loops.find((l) => l.id === AI_FLAG.id).status, 'open');
    assert.equal(out.kypComplete, false);
  });

  it('procurement still cannot withdraw a manual management flag', () => {
    const stored = { name: 'Belt', qty: '10', spec: '', rates: [], loops: [HUMAN_FLAG] };
    const out = writes.normalizeItemWrites(
      [{ ...stored, loopWithdraw: { id: HUMAN_FLAG.id } }],
      ctx('procurement', [stored]),
    )[0];
    assert.equal(out.loops.find((l) => l.id === HUMAN_FLAG.id).status, 'open');
  });

  it('applyLoopOps enforces the same withdraw matrix directly', () => {
    const w = (desk) => ({ privileged: desk === 'management', restricted: false, actingProcurement: desk === 'procurement', desk });
    const proc = loops.applyLoopOps({ loops: [AI_FLAG] }, { loopWithdraw: { id: AI_FLAG.id } }, w('procurement'), AT);
    assert.equal(proc.find((l) => l.id === AI_FLAG.id)?.status, 'withdrawn');
    const sales = loops.applyLoopOps({ loops: [AI_FLAG] }, { loopWithdraw: { id: AI_FLAG.id } }, w('sales'), AT);
    assert.equal(sales.find((l) => l.id === AI_FLAG.id)?.status, 'open');
  });
});

describe('Management rate escalation (internalRates) flow', () => {
  const item = { name: 'Pump', qty: '1', spec: 'SS body', rates: [], loops: [] };

  it('procurement can set internalRates; server stamps the audit trail and time', () => {
    const out = writes.normalizeItemWrites(
      [{ ...item, internalRates: true }],
      ctx('procurement', [item]),
    )[0];
    assert.equal(out.internalRates, true);
    assert.ok(out.internalRatesAt, 'timestamp stamped');
    assert.ok((out.loops ?? []).some((l) => l.text === 'Escalated to Management for final price'), 'audit note recorded');
    // Escalating the only item must NOT auto-finalize the enquiry before
    // Management enters the final price.
    const updates = { items: [out] };
    writes.applyRateLifecycles(updates, {
      storedForItems: { rateStatus: 'rates_received', items: [item] },
      storedItems: [item],
      privileged: false,
      restricted: false,
      canConclude: true,
    });
    assert.equal(updates.rateStatus, undefined);
    assert.equal(updates.items[0].finalRate, undefined);
  });

  it('stale procurement echo cannot clear escalation; sales cannot set it', () => {
    const escalated = { ...item, internalRates: true, internalRatesAt: AT };
    const echo = writes.normalizeItemWrites(
      [{ ...item, internalRates: false }],
      ctx('procurement', [escalated]),
    )[0];
    assert.equal(echo.internalRates, true);
    assert.equal(echo.internalRatesAt, AT);
    const forged = writes.normalizeItemWrites(
      [{ ...item, internalRates: true }],
      ctx('sales', [item]),
    )[0];
    assert.notEqual(forged.internalRates, true);
  });

  it('Management final price decides the escalated item; status leaves pending', () => {
    const escalated = { ...item, internalRates: true, internalRatesAt: AT };
    const priced = writes.normalizeItemWrites(
      [{ ...escalated, finalRate: 1250, markup: 1250 }],
      ctx('management', [escalated], { privileged: true }),
    )[0];
    assert.equal(priced.finalRate, 1250);
    assert.equal(priced.internalRates, true);
    assert.equal(queues.itemNeedsRates({ rates: [], internalRates: true }), false, 'procurement no longer owes rates');
    assert.equal(queues.itemNeedsDecision({ rates: [], internalRates: true }), true, 'pending from management before price');
    assert.equal(queues.itemNeedsDecision({ rates: [], internalRates: true, finalRate: 1250 }), false, 'decided after price');
    assert.equal(queues.isManagementPendingEnquiry({ items: [escalated] }), true, 'escalated item is Pending from Management');
    assert.equal(queues.isManagementPendingEnquiry({ items: [priced] }), false, 'priced item leaves Pending from Management');
    assert.equal(queues.isManagementHistoryEnquiry({ items: [priced] }), true, 'priced item counts as decided');
    assert.equal(queues.isProcurementPendingEnquiry({ items: [escalated] }), true, 'stays Active until Enquiry Concluded');
  });

  it('management panel renders a final-price-only card and procurement card carries the button', () => {
    const panel = readFe('components/ManagementRatesPanel.tsx');
    assert.ok(panel.includes('Escalated by Procurement — final price only'));
    assert.ok(panel.includes('placeholder="Final price ₹"'));
    assert.ok(!panel.includes('Add internal rate'), 'legacy internal vendor-rate form is gone');
    const card = readFe('components/ProcurementItemCard.tsx');
    assert.ok(card.includes('Management rate'), 'procurement item button exists');
    assert.ok(card.includes('Completed — sent to Management'));
    assert.ok(card.includes('Completed — Management priced'));
  });
});

describe('procurement can delete one vendor quote explicitly', () => {
  it('removedRates deletes only the named quote and keeps the other', () => {
    const stored = {
      name: 'Belt', qty: '10', spec: '', rates: [
        { vendor: 'Alpha', rate: 100 }, { vendor: 'Beta', rate: 200 },
      ],
    };
    const out = writes.normalizeItemWrites(
      [{
        ...stored,
        rates: [{ vendor: 'Beta', rate: 200 }],
        removedRates: ['Alpha|100'],
      }],
      ctx('procurement', [stored], { actingProcurement: true }),
    )[0];
    assert.deepEqual(out.rates.map((r) => r.vendor), ['Beta']);
    assert.equal(out.removedRates, undefined);
    assert.ok((out.loops ?? []).some((l) => /quote.* removed/i.test(l.text)), 'deletion audited');
  });

  it('procurement card and queue wire the delete control to removedRates', () => {
    const card = readFe('components/ProcurementItemCard.tsx');
    const queue = readFe('components/ProcurementQueue.tsx');
    assert.ok(card.includes('onRemoveRate'), 'card accepts delete callback');
    assert.ok(card.includes('Delete this vendor rate'), 'delete control labelled');
    assert.ok(queue.includes('removedRates:'), 'queue sends explicit removal key');
    assert.ok(queue.includes('handleRemoveRate'), 'queue handles rate removal');
    const loop = readFe('components/LoopCards.tsx');
    assert.ok(loop.includes('Withdraw AI flag'), 'procurement AI flag withdraw button');
  });
});
