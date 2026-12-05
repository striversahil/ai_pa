// crm-lifecycle.test.mjs — Guard: backend ↔ frontend dispatch-floor contract.
//
// The floor's rules exist twice on purpose (one copy per runtime):
//   backend  → src/modules/crm/scheduling.ts   + queues.ts
//   frontend → src/crm/lifecycle.ts           + queue.ts
// Both sides are bundled here and run over the same fixture corpus. Any
// disagreement — derived lifecycle, overdue verdict, tab membership, or the
// validation result of a schedule/reschedule/dispatch call — fails the guard.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'crm', 'scheduling.ts')));
const fe = await import(bundleToFile(join(FRONTEND_SRC, 'crm', 'lifecycle.ts'), { alias: { '@': FRONTEND_SRC } }));
const beTypes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'crm', 'types.ts')));
const feTypes = await import(bundleToFile(join(FRONTEND_SRC, 'crm', 'types.ts'), { alias: { '@': FRONTEND_SRC } }));
const beQ = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'crm', 'queues.ts')));
const feQ = await import(bundleToFile(join(FRONTEND_SRC, 'crm', 'queue.ts'), { alias: { '@': FRONTEND_SRC } }));

const TODAY = '2026-11-03';

// ── Fixtures: every branch of the state machine ────────────────────────────
const item = (over = {}) => ({
  id: 'i1',
  dispatchState: 'unscheduled',
  tentativeDispatchDate: null,
  delayReason: null,
  qty: 10,
  dispatchedQty: 0,
  ...over,
});

const ITEM_SETS = {
  empty: [],
  allUnscheduled: [item({ id: 'a' }), item({ id: 'b' })],
  allScheduled: [item({ id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: TODAY }), item({ id: 'b', dispatchState: 'scheduled', tentativeDispatchDate: '2026-11-05' })],
  partial: [item({ id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: TODAY }), item({ id: 'b', delayReason: 'vendor delayed the steel' })],
  scheduledWithoutDate: [item({ id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: null })],
  allDispatched: [item({ id: 'a', dispatchState: 'dispatched', tentativeDispatchDate: TODAY, dispatchedQty: 10 }), item({ id: 'b', dispatchState: 'dispatched', tentativeDispatchDate: '2026-11-01', dispatchedQty: 5 })],
  halfDispatched: [item({ id: 'a', dispatchState: 'dispatched', tentativeDispatchDate: TODAY, dispatchedQty: 10 }), item({ id: 'b', dispatchState: 'scheduled', tentativeDispatchDate: '2026-11-01' })],
  overdue: [item({ id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: '2026-10-30' })],
  overdueAndToday: [item({ id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: '2026-10-30' }), item({ id: 'b', dispatchState: 'scheduled', tentativeDispatchDate: TODAY })],
  cancelled: [item({ id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: TODAY })],
  // Quantity truth: 3 of 10 already out is a partial dispatch even while the
  // line itself still reads scheduled; cancelling the remainder keeps the
  // shipped qty and concludes the order as dispatched.
  partialShip: [item({ id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 10, dispatchedQty: 3 })],
  partialShipRemainderCancelled: [item({ id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 10, dispatchedQty: 3, removedAt: '2026-11-06T00:00:00.000Z' })],
};

const ORDERS = [
  null,
  {},
  { status: 'open' },
  { status: 'cancelled' },
  { status: 'void' },
  { status: 'OPEN' },
  { status: 'open', orderStatus: 'closed' },
];

const VIEWS = ['dispatch-floor', 'unscheduled', 'scheduled', 'dispatched', 'cancelled', 'source-deleted', 'all', 'incomplete', 'completed'];
const SOURCES = ['active', 'deleted_source'];

const parse = (fn) => {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
};

const lifecycleFixtures = () => {
  const out = [];
  for (const [name, items] of Object.entries(ITEM_SETS)) {
    for (const order of ORDERS) out.push({ name, items, order });
  }
  return out;
};

describe('crm lifecycle mirror', () => {
  it('deriveLifecycle agrees on every fixture', () => {
    for (const f of lifecycleFixtures()) {
      const a = be.deriveLifecycle(f.items, f.order);
      const b = fe.deriveLifecycle(f.items, f.order);
      assert.equal(b, a, `deriveLifecycle diverged for ${f.name} / ${JSON.stringify(f.order)}: ${a} vs ${b}`);
    }
  });

  it('deriveLifecycle settles by dispatched quantity', () => {
    const partial = [item({ id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 500, dispatchedQty: 300 })];
    for (const q of [be, fe]) assert.equal(q.deriveLifecycle(partial, null), 'partially_dispatched', '300 of 500 is partial, not scheduled');
    // Cancel the 200 pending qty: the line is removed from the queues but its
    // 300 shipped is final, so nothing is left to ship and the SO concludes.
    const concluded = [{ ...partial[0], removedAt: '2026-11-06T00:00:00.000Z' }];
    for (const q of [be, fe]) assert.equal(q.deriveLifecycle(concluded, null), 'dispatched', '300 out + 200 cancelled = dispatched');
    // No shipment + every line removed stays the empty order.
    for (const q of [be, fe]) assert.equal(q.deriveLifecycle([{ ...item({ id: 'x' }), removedAt: '2026-11-06T00:00:00.000Z' }], null), 'unscheduled', 'no shipment keeps unscheduled');
    // A dispatched SO is listed by the Dispatched tab even though the only
    // line that shipped left the open set behind its remainder-cancel.
    for (const q of [beQ, feQ]) {
      assert.equal(q.orderMatchesView({ lifecycle: 'dispatched', sourceState: 'active', items: concluded }, 'dispatched', TODAY), true, 'concluded SO is in Dispatched');
    }
  });

  it('isCancelledOrder agrees', () => {
    for (const order of ORDERS) {
      assert.equal(fe.isCancelledOrder(order), be.isCancelledOrder(order), `isCancelledOrder ${JSON.stringify(order)}`);
    }
  });

  it('overdue / due-today helpers agree', () => {
    for (const [name, items] of Object.entries(ITEM_SETS)) {
      assert.equal(fe.isOrderOverdue(items, TODAY), be.isOrderOverdue(items, TODAY), `isOrderOverdue ${name}`);
      assert.equal(fe.countDueToday(items, TODAY), be.countDueToday(items, TODAY), `countDueToday ${name}`);
      for (const it of items) {
        assert.equal(fe.isOverdueItem(it, TODAY), be.isOverdueItem(it, TODAY), `isOverdueItem ${name}`);
        assert.equal(fe.isDueTodayItem(it, TODAY), be.isDueTodayItem(it, TODAY), `isDueTodayItem ${name}`);
      }
    }
  });

  it('tab membership agrees for every view × source state', () => {
    for (const [name, items] of Object.entries(ITEM_SETS)) {
      for (const order of ORDERS) {
        const lifecycle = be.deriveLifecycle(items, order);
        for (const sourceState of SOURCES) {
          const shape = { lifecycle, sourceState, items };
          for (const view of VIEWS) {
            assert.equal(
              feQ.orderMatchesView(shape, view, TODAY),
              beQ.orderMatchesView(shape, view, TODAY),
              `orderMatchesView ${name}/${sourceState}/${view}`,
            );
          }
          const a = beQ.orderFlags(shape, TODAY);
          const b = feQ.orderFlags(shape, TODAY);
          assert.deepEqual(b, a, `orderFlags ${name}/${sourceState}`);
        }
        assert.equal(
          feQ.earliestCommittedDate(items),
          beQ.earliestCommittedDate(items),
          `earliestCommittedDate ${name}`,
        );
      }
    }
  });

  it('tabs are per ITEM, not per lifecycle bucket', () => {
    // One dispatched, one dated, one undated → open in all three tabs. This is
    // the case that used to hide work: the order's lifecycle reads
    // "partially_dispatched" while an undated item was still waiting.
    const mixed = {
      lifecycle: 'partially_dispatched',
      sourceState: 'active',
      items: [
        { id: 'a', dispatchState: 'dispatched', tentativeDispatchDate: '2026-11-01', dispatchedQty: 5, qty: 5, delayReason: null },
        { id: 'b', dispatchState: 'scheduled', tentativeDispatchDate: '2026-11-06', dispatchedQty: 0, qty: 5, delayReason: null },
        { id: 'c', dispatchState: 'unscheduled', tentativeDispatchDate: null, dispatchedQty: 0, qty: 5, delayReason: null },
      ],
    };
    for (const q of [beQ, feQ]) {
      assert.equal(q.orderMatchesView(mixed, 'unscheduled', TODAY), true, 'unscheduled');
      assert.equal(q.orderMatchesView(mixed, 'scheduled', TODAY), true, 'scheduled');
      assert.equal(q.orderMatchesView(mixed, 'dispatched', TODAY), true, 'dispatched');
    }
    // No items captured yet ⇒ unscheduled (nothing ships undated), and nothing
    // pretends to be scheduled or dispatched.
    const bare = { lifecycle: 'unscheduled', sourceState: 'active', items: [] };
    for (const q of [beQ, feQ]) {
      assert.equal(q.orderMatchesView(bare, 'unscheduled', TODAY), true, 'bare unscheduled');
      assert.equal(q.orderMatchesView(bare, 'scheduled', TODAY), false, 'bare scheduled');
      assert.equal(q.orderMatchesView(bare, 'dispatched', TODAY), false, 'bare dispatched');
    }
    // Cancelled is out of every working tab but IN the Cancelled tab — both
    // for a full floor cancel and for a partial line-cancel (one removed line
    // next to live work: still rendered by the open queues AND the Cancelled tab).
    const cancelled = { lifecycle: 'cancelled', sourceState: 'active', items: [item({ id: 'a' })] };
    for (const q of [beQ, feQ]) {
      for (const v of ['unscheduled', 'scheduled', 'dispatched', 'dispatch-floor']) {
        assert.equal(q.orderMatchesView(cancelled, v, TODAY), false, `cancelled/${v}`);
      }
      assert.equal(q.orderMatchesView(cancelled, 'cancelled', TODAY), true, 'cancelled/cancelled');
      assert.equal(q.isPartiallyCancelled(cancelled), false, 'full cancel is not partial');
    }
    const partialCancel = {
      lifecycle: 'unscheduled',
      sourceState: 'active',
      items: [item({ id: 'a' }), item({ id: 'b', removedAt: '2026-11-02T00:00:00.000Z' })],
    };
    for (const q of [beQ, feQ]) {
      assert.equal(q.isPartiallyCancelled(partialCancel), true, 'partial flag');
      assert.equal(q.orderMatchesView(partialCancel, 'cancelled', TODAY), true, 'partial/cancelled');
      assert.equal(q.orderMatchesView(partialCancel, 'unscheduled', TODAY), true, 'partial/unscheduled');
      assert.equal(q.orderMatchesView(partialCancel, 'all', TODAY), true, 'partial/all');
    }
  });

  it('validateSchedule agrees (including the mandatory-reason branches)', () => {
    const cases = [
      { items: ITEM_SETS.allUnscheduled, entries: [] },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'a', date: TODAY }, { itemId: 'b', date: TODAY }] },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'a', date: TODAY }] },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'a', date: TODAY }], soReason: 'vendor delayed the material' },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'a', date: '2026-10-01' }], soReason: 'vendor delayed the material' },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'a', date: 'nope' }] },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'zzz', date: TODAY }] },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'a' }], soReason: 'short' },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'a' }], soReason: 'waiting on the vendor delivery' },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'a', date: TODAY }, { itemId: 'b', reason: 'not enough stock' }] },
      { items: ITEM_SETS.allDispatched, entries: [{ itemId: 'a', date: TODAY }] },
      { items: ITEM_SETS.partial, entries: [{ itemId: 'b', date: TODAY }] },
    ];
    for (const c of cases) {
      const a = be.validateSchedule({ today: TODAY, ...c });
      const b = fe.validateSchedule({ today: TODAY, ...c });
      assert.deepEqual(b, a, `validateSchedule ${JSON.stringify(c)}`);
    }
  });

  it('validateReschedule agrees', () => {
    const cases = [
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a', date: '2026-11-06' }], reason: '' },
      { items: ITEM_SETS.allScheduled, entries: [], reason: 'vendor delayed the material' },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a', date: '2026-10-01' }], reason: 'vendor delayed the material' },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a', date: '2026-11-06' }], reason: 'vendor delayed the material' },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'a', date: '2026-11-06' }], reason: 'vendor delayed the material' },
      { items: ITEM_SETS.allDispatched, entries: [{ itemId: 'a', date: '2026-11-06' }], reason: 'vendor delayed the material' },
    ];
    for (const c of cases) {
      const a = be.validateReschedule({ today: TODAY, ...c });
      const b = fe.validateReschedule({ today: TODAY, ...c });
      assert.deepEqual(b, a, `validateReschedule ${JSON.stringify(c)}`);
    }
  });

  it('validateDispatch agrees', () => {
    const proof = {
      invoiceId: 'att-inv', beforeId: 'att-before', afterId: 'att-after',
      transportId: 'att-transport', courierId: 'att-courier', packingListId: 'att-list',
    };
    const cases = [
      { items: ITEM_SETS.allScheduled, entries: [] },
      { items: ITEM_SETS.allScheduled, entries: [], proof },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }] },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof },
      // Packing photos are optional — invoice alone dispatches.
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: { invoiceId: 'att-inv' } },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: { invoiceId: 'att-inv', beforeId: '', afterId: null } },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: { invoiceId: '  ', beforeId: 'att-before', afterId: 'att-after' } },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: null },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a', qty: 3 }], proof },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a', qty: 0 }], proof },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a', qty: 99 }], proof },
      { items: ITEM_SETS.halfDispatched, entries: [{ itemId: 'a' }], proof },
      { items: ITEM_SETS.allUnscheduled, entries: [{ itemId: 'a' }], proof },
      { items: ITEM_SETS.allScheduled, entries: [{ itemId: 'nope' }], proof },
    ];
    for (const c of cases) {
      const a = be.validateDispatch(c);
      const b = fe.validateDispatch(c);
      assert.deepEqual(b, a, `validateDispatch ${JSON.stringify(c)}`);
    }
    // The gate itself: invoice alone dispatches, anything without one is proof_required.
    assert.equal(be.validateDispatch({ items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: { invoiceId: 'att-inv' } }).ok, true);
    assert.equal(fe.validateDispatch({ items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: { invoiceId: 'att-inv' } }).ok, true);
    // The five extra documents are optional on both sides — invoice-only is fine
    // whether none, some or all of them are attached.
    for (const extra of [
      {},
      { transportId: 'att-transport' },
      { courierId: 'att-courier' },
      { packingListId: 'att-list' },
      { transportId: 'att-transport', courierId: 'att-courier', packingListId: 'att-list' },
    ]) {
      const a = be.validateDispatch({ items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: { invoiceId: 'att-inv', ...extra } });
      const b = fe.validateDispatch({ items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: { invoiceId: 'att-inv', ...extra } });
      assert.deepEqual(b, a, `optional proof ${JSON.stringify(extra)}`);
      assert.equal(a.ok, true);
    }
    for (const bad of [undefined, null, {}, { beforeId: 'x', afterId: 'y' }, { transportId: 'x', courierId: 'y', packingListId: 'z' }]) {
      const a = be.validateDispatch({ items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: bad });
      const b = fe.validateDispatch({ items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: bad });
      assert.deepEqual(b, a);
      assert.equal(a.ok, false);
      assert.equal(a.code, 'proof_required');
    }

    // Gate off (Setting `crm:invoice_gate` = 'off'): the invoice may be absent —
    // every other rule still applies and both mirrors must agree in both states.
    for (const proof of [null, undefined, {}, { invoiceId: '  ' }, { beforeId: 'att-before', afterId: 'att-after' }]) {
      const a = be.validateDispatch({ items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof, requireInvoice: false });
      const b = fe.validateDispatch({ items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof, requireInvoice: false });
      assert.deepEqual(b, a);
      assert.equal(a.ok, true);
    }
    // A supplied invoice still dispatches identically with the gate off.
    assert.equal(
      be.validateDispatch({ items: ITEM_SETS.allScheduled, entries: [{ itemId: 'a' }], proof: { invoiceId: 'att-inv' }, requireInvoice: false }).ok,
      true,
    );
    // The gate is not a bypass: selection + already-dispatched rules stand.
    assert.equal(be.validateDispatch({ items: ITEM_SETS.allScheduled, entries: [], proof: null, requireInvoice: false }).code, 'no_items');
    assert.equal(be.validateDispatch({ items: ITEM_SETS.allDispatched, entries: [{ itemId: 'a' }], proof: null, requireInvoice: false }).code, 'already_dispatched');
    // The gate-off marker (backend only — the FE reads `noInvoice` off the payload).
    assert.equal(be.isNoInvoiceId('no-invoice:abc'), true);
    assert.equal(be.isNoInvoiceId('att-inv'), false);
    assert.equal(be.isNoInvoiceId(null), false);
    assert.equal(be.isNoInvoiceId(''), false);
  });

  it('resolveDispatchQty agrees', () => {
    for (const [name, items] of Object.entries(ITEM_SETS)) {
      for (const entry of [undefined, { itemId: 'a' }, { itemId: 'a', qty: 0 }, { itemId: 'a', qty: 4 }, { itemId: 'a', qty: 500 }, { itemId: 'a', qty: -2 }]) {
        const it = items[0];
        assert.equal(
          fe.resolveDispatchQty(it, entry),
          be.resolveDispatchQty(it, entry),
          `resolveDispatchQty ${name} ${JSON.stringify(entry)}`,
        );
      }
    }
  });

  it('REASON_MIN matches on both sides', () => {
    assert.equal(fe.REASON_MIN, beTypes.REASON_MIN);
  });

  it('view contract matches (unified Sales buckets included)', () => {
    assert.deepEqual([...feTypes.VIEWS], [...beTypes.VIEWS]);
    assert.deepEqual([...feTypes.SALES_BUCKETS], [...beTypes.SALES_BUCKETS]);
  });

  it('sales buckets split on the payment boundary, identically', () => {
    // Zoho status combinations the floor actually receives. The split must be
    // "still owed" vs "paid in full": closed-with-nothing-outstanding counts
    // as completed, a partially-paid closed order does NOT.
    const payments = [
      { status: 'open', orderStatus: 'draft', paidStatus: '' },
      { status: 'open', orderStatus: 'open', paidStatus: '' },
      { status: 'open', orderStatus: 'invoiced', paidStatus: '' },
      { status: 'open', orderStatus: 'invoiced', paidStatus: 'partially_paid' },
      { status: 'open', orderStatus: 'closed', paidStatus: 'partially_paid' },
      { status: 'open', orderStatus: 'closed', paidStatus: '' },
      { status: 'open', orderStatus: 'closed', paidStatus: 'paid' },
      { status: 'open', orderStatus: 'draft', paidStatus: 'paid' },
      { status: 'cancelled', orderStatus: 'closed', paidStatus: 'paid' },
      { status: 'void', orderStatus: 'closed', paidStatus: 'paid' },
    ];
    for (const payment of payments) {
      for (const sourceState of SOURCES) {
        const shape = {
          lifecycle: payment.status === 'cancelled' ? 'cancelled' : 'dispatched',
          sourceState,
          items: ITEM_SETS.allDispatched,
          ...payment,
        };
        const label = `${JSON.stringify(payment)}/${sourceState}`;
        assert.equal(feQ.isPaymentComplete(shape), beQ.isPaymentComplete(shape), `isPaymentComplete ${label}`);
        assert.equal(feQ.salesBucket(shape), beQ.salesBucket(shape), `salesBucket ${label}`);
        for (const view of ['incomplete', 'completed']) {
          assert.equal(
            feQ.orderMatchesView(shape, view, TODAY),
            beQ.orderMatchesView(shape, view, TODAY),
            `orderMatchesView ${view} ${label}`,
          );
        }
      }
    }
    // Cancelled/void/source-deleted belong to NEITHER bucket.
    const gone = { lifecycle: 'cancelled', sourceState: 'active', items: ITEM_SETS.allUnscheduled, status: 'cancelled', orderStatus: '', paidStatus: '' };
    const deleted = { lifecycle: 'dispatched', sourceState: 'deleted_source', items: ITEM_SETS.allDispatched, status: 'open', orderStatus: '', paidStatus: '' };
    for (const shape of [gone, deleted]) {
      for (const q of [beQ, feQ]) {
        assert.equal(q.salesBucket(shape), null);
        assert.equal(q.orderMatchesView(shape, 'incomplete', TODAY), false);
        assert.equal(q.orderMatchesView(shape, 'completed', TODAY), false);
      }
    }
  });

  it('empty input is rejected identically, never thrown', () => {
    const cases = [
      ['validateSchedule', { today: TODAY, items: [], entries: [], soReason: null }],
      ['validateDispatch', { items: [], entries: [] }],
      ['validateReschedule', { today: TODAY, items: [], entries: [], reason: 'vendor delayed the material' }],
    ];
    for (const [fn, args] of cases) {
      const a = parse(() => be[fn](args));
      const b = parse(() => fe[fn](args));
      assert.deepEqual(b, a, `${fn} empty-input behaviour diverged`);
      assert.ok(!a.ok || a.value.ok === false, `${fn} should reject empty input`);
    }
    // deriveLifecycle must survive an empty/garbage item list on both sides.
    for (const input of [[], null, undefined]) {
      assert.equal(fe.deriveLifecycle(input), be.deriveLifecycle(input), `deriveLifecycle(${String(input)})`);
    }
  });

  it('removed lines leave every queue and lifecycle on both sides', () => {
    const gone = { id: 'x', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 10, dispatchedQty: 0, removedAt: '2026-11-06T00:00:00.000Z' };
    const live = { id: 'y', dispatchState: 'unscheduled', tentativeDispatchDate: null, qty: 5, dispatchedQty: 0 };
    for (const q of [be, fe]) {
      assert.equal(q.isRemovedItem(gone), true);
      assert.equal(q.isRemovedItem(live), false);
      assert.equal(q.isOrderOverdue([gone], TODAY), false, 'removed overdue must not flag');
      assert.equal(q.countDueToday([gone], TODAY), 0, 'removed due-today must not count');
      assert.equal(q.deriveLifecycle([gone], null), 'unscheduled', 'only-removed reads empty');
    }
    assert.equal(fe.deriveLifecycle([gone, live], null), be.deriveLifecycle([gone, live], null));
    for (const qq of [beQ, feQ]) {
      // Only removed lines ⇒ reads like a bare order: unscheduled, but with
      // nothing left to schedule or dispatch.
      const shape = { lifecycle: 'unscheduled', sourceState: 'active', items: [gone] };
      assert.equal(qq.orderMatchesView(shape, 'unscheduled', TODAY), true, 'removed/unscheduled');
      assert.equal(qq.orderMatchesView(shape, 'scheduled', TODAY), false, 'removed/scheduled');
      assert.equal(qq.orderFlags(shape, TODAY).canSchedule, false, 'removed/canSchedule');
    }
  });

  it('effectiveName prefers the amended label on both sides', () => {
    const line = { id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 10, name: 'Belt 8mm' };
    for (const q of [be, fe]) {
      assert.equal(q.effectiveName(line), 'Belt 8mm');
      assert.equal(q.effectiveName({ ...line, amendedName: 'Belt 8mm SS' }), 'Belt 8mm SS');
      // NULL / blank follow Zoho again — the overlay is cleared, not stored empty.
      assert.equal(q.effectiveName({ ...line, amendedName: null }), 'Belt 8mm');
      assert.equal(q.effectiveName({ ...line, amendedName: '   ' }), 'Belt 8mm');
      assert.equal(q.effectiveName(null), '');
    }
  });

  it('effectiveQty prefers the amended override on both sides', () => {
    const amended = { id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 10, dispatchedQty: 2, amendedQty: 7 };
    for (const q of [be, fe]) {
      assert.equal(q.effectiveQty(amended), 7);
      assert.equal(q.effectiveQty({ qty: 10 }), 10);
      assert.equal(q.resolveDispatchQty(amended, { itemId: 'a' }), 5);
    }
    // Dispatch beyond the amended remainder fails identically.
    for (const q of [be, fe]) {
      const r = q.validateDispatch({ items: [amended], entries: [{ itemId: 'a', qty: 6 }], proof: { invoiceId: 'att-inv' } });
      assert.equal(r.ok, false);
      assert.equal(r.code, 'bad_qty');
    }
    // Removed lines cannot schedule/reschedule/dispatch on either side.
    const removed = { id: 'r', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 5, dispatchedQty: 0, removedAt: '2026-11-06T00:00:00.000Z' };
    const gate = { invoiceId: 'att-inv' };
    assert.deepEqual(
      fe.validateSchedule({ today: TODAY, items: [removed], entries: [{ itemId: 'r', date: TODAY }] }),
      be.validateSchedule({ today: TODAY, items: [removed], entries: [{ itemId: 'r', date: TODAY }] }),
    );
    assert.deepEqual(
      fe.validateReschedule({ today: TODAY, items: [removed], entries: [{ itemId: 'r', date: '2026-11-08' }], reason: 'vendor delayed the material' }),
      be.validateReschedule({ today: TODAY, items: [removed], entries: [{ itemId: 'r', date: '2026-11-08' }], reason: 'vendor delayed the material' }),
    );
    assert.deepEqual(
      fe.validateDispatch({ items: [removed], entries: [{ itemId: 'r' }], proof: gate }),
      be.validateDispatch({ items: [removed], entries: [{ itemId: 'r' }], proof: gate }),
    );
    assert.equal(be.validateDispatch({ items: [removed], entries: [{ itemId: 'r' }], proof: gate }).code, 'removed_item');
  });

  it('validateAmend + validateLocalCancel agree on every branch', () => {
    const open = [
      { id: 'a', dispatchState: 'unscheduled', tentativeDispatchDate: null, qty: 10, dispatchedQty: 0 },
      { id: 'b', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 5, dispatchedQty: 2 },
      { id: 'c', dispatchState: 'dispatched', tentativeDispatchDate: TODAY, qty: 5, dispatchedQty: 5 },
    ];
    const amendCases = [
      {},
      { items: open, reason: 'short' },
      { items: open, reason: 'client confirmed fewer pieces' },
      { items: open, qtyChanges: [{ itemId: 'a', qty: 8 }], reason: 'client confirmed fewer pieces' },
      { items: open, qtyChanges: [{ itemId: 'b', qty: 1 }], reason: 'client confirmed fewer pieces' },
 // Below what already shipped: the pending remainder is a LINE cancel, never a
 // qty amendment - the refusal names the cancel path (founder report 2026-12-03:
 // SO-11633 read 'unable to dispatch' after a 300-of-500 line was amended to 200).
 { items: open, qtyChanges: [{ itemId: 'b', qty: 1 }], reason: 'client confirmed fewer pieces' },
      { items: open, qtyChanges: [{ itemId: 'zzz', qty: 8 }], reason: 'client confirmed fewer pieces' },
      { items: open, qtyChanges: [{ itemId: 'a', qty: 0 }], reason: 'client confirmed fewer pieces' },
      { items: open, qtyChanges: [{ itemId: 'a', qty: 8 }, { itemId: 'a', qty: 9 }], reason: 'client confirmed fewer pieces' },
      { items: open, removals: [{ itemId: 'a' }], reason: 'client dropped this line item' },
      { items: open, removals: [{ itemId: 'c' }], reason: 'client dropped this line item' },
      { items: open, additions: [{ name: 'Extra belt', qty: 2 }], reason: 'client added an extra line' },
      { items: open, additions: [{ name: '', qty: 2 }], reason: 'client added an extra line' },
      { items: open, additions: [{ name: 'Extra belt', qty: 0 }], reason: 'client added an extra line' },
      // Name corrections: a blank name, an unknown line, a repeat, a rename
      // plus removal, and a rename plus qty on the same line (legal).
      { items: open, nameChanges: [{ itemId: 'a', name: 'Belt 8mm SS' }], reason: 'client confirmed the item name' },
      { items: open, nameChanges: [{ itemId: 'a', name: '   ' }], reason: 'client confirmed the item name' },
      { items: open, nameChanges: [{ itemId: 'zzz', name: 'Belt 8mm SS' }], reason: 'client confirmed the item name' },
      { items: open, nameChanges: [{ itemId: 'c', name: 'Belt 8mm SS' }], reason: 'client confirmed the item name' },
      { items: open, nameChanges: [{ itemId: 'a', name: 'Belt 8mm' }, { itemId: 'a', name: 'Belt 9mm' }], reason: 'client confirmed the item name' },
      { items: open, nameChanges: [{ itemId: 'a', name: 'Belt 8mm SS' }], removals: [{ itemId: 'a' }], reason: 'client confirmed the item name' },
      { items: open, nameChanges: [{ itemId: 'a', name: 'Belt 8mm SS' }], qtyChanges: [{ itemId: 'a', qty: 8 }], reason: 'client confirmed the item name and count' },
      { items: open, nameChanges: [{ itemId: 'a', name: 'Belt 8mm SS' }], additions: [{ name: 'Extra belt', qty: 2 }], reason: 'client confirmed the item name' },
    ];
    for (const c of amendCases) {
      assert.deepEqual(fe.validateAmend(c), be.validateAmend(c), `validateAmend ${JSON.stringify(c)}`);
    }
 // A qty below the shipped amount is a distinct refusal (qty_below_dispatched),
 // never a generic bad_qty: the message names the cancel path the floor has to take.
 for (const q of [be, fe]) {
 const r = q.validateAmend({ items: open, qtyChanges: [{ itemId: 'b', qty: 1 }], reason: 'client confirmed fewer pieces' });
 assert.equal(r.ok, false);
 assert.equal(r.code, 'qty_below_dispatched');
 assert.match(r.message, /Cancel the rest of the line/);
 }
    const cancelCases = [
      {},
      { reason: 'short' },
      { reason: 'client cancelled the full order', order: { status: 'open' } },
      { reason: 'client cancelled the full order', order: { status: 'cancelled' } },
      { reason: 'client cancelled the full order', localCancelledAt: '2026-11-06T00:00:00.000Z' },
    ];
    for (const c of cancelCases) {
      assert.deepEqual(fe.validateLocalCancel(c), be.validateLocalCancel(c), `validateLocalCancel ${JSON.stringify(c)}`);
    }
    const cancelItemsCases = [
      {},
      { items: open, itemIds: [], reason: 'client cancelled these lines as unavailable' },
      { items: open, itemIds: ['a'], reason: 'short' },
      { items: open, itemIds: ['a'], reason: 'client cancelled these lines as unavailable' },
      // Fully dispatched line (nothing left) is never cancellable.
      { items: open, itemIds: ['c'], reason: 'client cancelled these lines as unavailable' },
      // Partially-dispatched line cancels up to its remaining balance (5-2=3).
      { items: open, itemIds: ['b'], reason: 'client cancelled these lines as unavailable' },
      { items: open, entries: [{ itemId: 'b', qty: 1 }], reason: 'client cancelled these lines as unavailable' },
      { items: open, entries: [{ itemId: 'b', qty: 3 }], reason: 'client cancelled these lines as unavailable' },
      // Over-cancel, zero and non-numeric qty are rejected.
      { items: open, entries: [{ itemId: 'b', qty: 4 }], reason: 'client cancelled these lines as unavailable' },
      { items: open, entries: [{ itemId: 'a', qty: 0 }], reason: 'client cancelled these lines as unavailable' },
      { items: open, entries: [{ itemId: 'a', qty: 11 }], reason: 'client cancelled these lines as unavailable' },
      // Cancelling every open line in full must go through the whole-SO cancel;
      // partial qty that leaves live work is allowed on the last line.
      { items: [{ id: 'a', dispatchState: 'unscheduled', tentativeDispatchDate: null, qty: 10, dispatchedQty: 0 }], itemIds: ['a'], reason: 'client cancelled these lines as unavailable' },
      { items: [{ id: 'a', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 10, dispatchedQty: 6 }], entries: [{ itemId: 'a', qty: 2 }], reason: 'client cancelled these lines as unavailable' },
      // After anything has shipped the full remainder of the LAST open line is
      // a legit item-level cancel (the shipped qty stands; the SO concludes as
      // dispatched) - before any shipment it stays a whole-SO cancel.
      { items: [{ id: 'p', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 500, dispatchedQty: 300 }], itemIds: ['p'], reason: 'client cancelled the unavailable balance' },
      { items: [{ id: 'p', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 500, dispatchedQty: 300 }], entries: [{ itemId: 'p', qty: 200 }], reason: 'client cancelled the unavailable balance' },
      { items: [{ id: 'p', dispatchState: 'scheduled', tentativeDispatchDate: TODAY, qty: 500, dispatchedQty: 300 }], entries: [{ itemId: 'p', qty: 201 }], reason: 'client cancelled the unavailable balance' },
      // Unknown + duplicate ids.
      { items: open, itemIds: ['zzz'], reason: 'client cancelled these lines as unavailable' },
      { items: open, itemIds: ['a', 'a'], reason: 'client cancelled these lines as unavailable' },
      { items: open, entries: [{ itemId: 'a' }, { itemId: 'a', qty: 1 }], reason: 'client cancelled these lines as unavailable' },
    ];
    for (const c of cancelItemsCases) {
      assert.deepEqual(fe.validateCancelItems(c), be.validateCancelItems(c), `validateCancelItems ${JSON.stringify(c)}`);
    }
    // One happy path must actually pass on both sides.
    assert.equal(
      be.validateCancelItems({ items: open, itemIds: ['a'], reason: 'client cancelled these lines as unavailable' }).ok,
      true,
    );
    assert.equal(
      fe.validateCancelItems({ items: open, itemIds: ['a'], reason: 'client cancelled these lines as unavailable' }).ok,
      true,
    );
    // Partial qty on the partially-dispatched line must pass on both sides.
    assert.equal(
      be.validateCancelItems({ items: open, entries: [{ itemId: 'b', qty: 1 }], reason: 'client cancelled these lines as unavailable' }).ok,
      true,
    );
    assert.equal(
      fe.validateCancelItems({ items: open, entries: [{ itemId: 'b', qty: 1 }], reason: 'client cancelled these lines as unavailable' }).ok,
      true,
    );
    // Over-cancel must fail with bad_qty on both sides.
    assert.equal(
      be.validateCancelItems({ items: open, entries: [{ itemId: 'b', qty: 4 }], reason: 'client cancelled these lines as unavailable' }).code,
      'bad_qty',
    );
    assert.equal(
      fe.validateCancelItems({ items: open, entries: [{ itemId: 'b', qty: 4 }], reason: 'client cancelled these lines as unavailable' }).code,
      'bad_qty',
    );
  });

  it('nextItemStateOnAmend settles by quantity (like deriveLifecycle)', () => {
    const base = { tentativeDispatchDate: TODAY, dispatchedQty: 0, qty: 10 };
    // Nothing shipped: an amend never concludes a line.
    assert.equal(be.nextItemStateOnAmend({ ...base, dispatchState: 'unscheduled' }), 'unscheduled');
    assert.equal(be.nextItemStateOnAmend({ ...base, dispatchState: 'scheduled' }), 'scheduled');
    // Amend down to exactly what shipped: the line concludes as dispatched.
    assert.equal(be.nextItemStateOnAmend({ ...base, dispatchState: 'scheduled', dispatchedQty: 4, qty: 4 }), 'dispatched');
    // Amend up above what shipped: the settled line reopens so the rest can go out,
    // keeping the committed date when it has one.
    assert.equal(be.nextItemStateOnAmend({ ...base, dispatchState: 'dispatched', dispatchedQty: 4, qty: 6 }), 'scheduled');
    assert.equal(
      be.nextItemStateOnAmend({ ...base, dispatchState: 'dispatched', dispatchedQty: 4, qty: 6, tentativeDispatchDate: null }),
      'unscheduled',
    );
    // An amend that leaves room to ship keeps the state it had.
    assert.equal(be.nextItemStateOnAmend({ ...base, dispatchState: 'scheduled', dispatchedQty: 4, qty: 8 }), 'scheduled');
    // The order derive reads the same truth: a 4-of-4 line settles the order.
    const line = { id: 'a', dispatchState: 'dispatched', tentativeDispatchDate: TODAY, qty: 4, dispatchedQty: 4 };
    assert.equal(be.deriveLifecycle([line]), 'dispatched');
    const partial = { ...line, dispatchState: 'scheduled', qty: 8 };
    assert.equal(be.deriveLifecycle([partial]), 'partially_dispatched');
  });
});

// ── Floor counters: `floorRowFlags` feeds BOTH the KPI cards and the tab
// badge, so the badge (a union) can never disagree with the rendered list.
describe('crm floor counters (floorRowFlags)', () => {
  const base = { lifecycle: 'scheduled', sourceState: 'active' };
  const cases = [
    { name: 'no items', items: ITEM_SETS.empty },
    { name: 'due today only', items: ITEM_SETS.allScheduled },
    { name: 'overdue only', items: ITEM_SETS.overdue },
    { name: 'overdue and due today', items: ITEM_SETS.overdueAndToday },
    { name: 'dispatched only', items: ITEM_SETS.allDispatched },
    { name: 'today line already removed', items: [item({ id: 'a', removedAt: '2026-11-01', dispatchState: 'scheduled', tentativeDispatchDate: TODAY })] },
  ];
  for (const c of cases) {
    it(`backend and frontend agree: ${c.name}`, () => {
      const order = { ...base, items: c.items };
      assert.deepEqual(feQ.floorRowFlags(order, TODAY), beQ.floorRowFlags(order, TODAY));
    });
  }
  it('counts an order that is overdue AND due today once on the floor', () => {
    const order = { ...base, items: ITEM_SETS.overdueAndToday };
    const f = beQ.floorRowFlags(order, TODAY);
    assert.equal(f.dueToday, true);
    assert.equal(f.overdue, true);
    // The badge is the union (1), never floorToday + overdue (2).
    assert.equal(f.onFloor, true);
    assert.equal(feQ.floorRowFlags(order, TODAY).onFloor, true);
  });
  it('never counts removed lines', () => {
    const order = { ...base, items: [{ ...item({ dispatchState: 'scheduled', tentativeDispatchDate: TODAY }), removedAt: '2026-11-01' }] };
    const f = beQ.floorRowFlags(order, TODAY);
    assert.equal(f.dueToday, false);
    assert.equal(f.dueTodayItems, 0);
    assert.equal(f.onFloor, false);
    assert.deepEqual(feQ.floorRowFlags(order, TODAY), f);
  });
  it('never counts cancelled or source-deleted orders', () => {
    for (const o of [
      { lifecycle: 'cancelled', sourceState: 'active', items: ITEM_SETS.overdueAndToday },
      { lifecycle: 'scheduled', sourceState: 'deleted_source', items: ITEM_SETS.overdueAndToday },
    ]) {
      const f = beQ.floorRowFlags(o, TODAY);
      assert.equal(f.dueToday, false);
      assert.equal(f.overdue, false);
      assert.equal(f.onFloor, false);
      assert.deepEqual(feQ.floorRowFlags(o, TODAY), f);
    }
  });
  it('the summary badge key is a tab total, not a sum of two cards', () => {
    // tabFloor is what `CrmDashboard` renders; keep the contract explicit so a
    // future `floorToday + overdue` regression fails here instead of in prod.
    const order = { ...base, items: ITEM_SETS.overdueAndToday };
    const rows = [order, { ...base, items: ITEM_SETS.overdue }, { ...base, items: ITEM_SETS.allScheduled }];
    const tabFloor = rows.filter((o) => beQ.floorRowFlags(o, TODAY).onFloor).length;
    const sumOfCards = rows.filter((o) => beQ.floorRowFlags(o, TODAY).dueToday).length
      + rows.filter((o) => beQ.floorRowFlags(o, TODAY).overdue).length;
    assert.equal(tabFloor, 3);
    assert.equal(sumOfCards, 4);
  });
});

// ── The KPI cards read the tab totals, never the lifecycle buckets: one SO
// sits in several tabs (per-item membership), so a bucket can never be the
// number beside a list. Reading the source instead of rendering it keeps the
// check honest without a React runtime.
describe('crm dispatch cards mirror the tab counters', () => {
  const src = readFileSync(join(FRONTEND_SRC, 'components', 'CrmDashboard.tsx'), 'utf8');
  const lines = src.split('\n');
  const cardLine = (label) => lines.find((l) => l.includes(`label="${label}"`)) || '';

  it('the stage cards read the tab totals', () => {
    assert.match(cardLine('Unscheduled'), /counts\?\.tabUnscheduled/);
    assert.match(cardLine('Scheduled'), /counts\?\.tabScheduled/);
    assert.match(cardLine('Dispatched'), /counts\?\.tabDispatched/);
  });
  it('never renders a lifecycle bucket as a card', () => {
    for (const [label, key] of [['Unscheduled', 'unscheduled'], ['Scheduled', 'scheduled'], ['Dispatched', 'dispatched']]) {
      assert.equal(cardLine(label).includes(`counts?.${key}`), false, `${label} card must read tab${key}`);
    }
  });
  it('the tab badge and the card read the same counter', () => {
    for (const key of ['unscheduled', 'scheduled', 'dispatched']) {
      const tab = `tab${key[0].toUpperCase()}${key.slice(1)}`;
      const badges = lines.filter((l) => l.trimStart().startsWith(`${key}: counts?.`));
      assert.equal(badges.length, 1, `one badge line for ${key}`);
      assert.match(badges[0], new RegExp(`counts\\?\\.${tab}\\b`));
    }
  });
});

describe('crm schedule window (dispatch floor floating calendar)', () => {
  const line = (over = {}) => item({ dispatchState: 'scheduled', tentativeDispatchDate: '2026-11-05', ...over });
  const order = (items, over = {}) => ({ sourceState: 'active', lifecycle: 'scheduled', status: 'open', items, ...over });
  const days = (o, from, to) => be.scheduledWindowLines(o, from, to).map((l) => l.id);

  it('selects live scheduled lines inside an INCLUSIVE IST day window', () => {
    assert.deepEqual(days(order([line({ id: 'a' })]), '2026-11-04', '2026-11-05'), ['a'], 'inclusive bounds');
    assert.deepEqual(days(order([line({ id: 'a' })]), '2026-11-05', '2026-11-05'), ['a'], 'single-day window');
    assert.deepEqual(days(order([line({ id: 'a' })]), '2026-11-06', '2026-11-10'), [], 'outside the window');
    assert.deepEqual(days(order([line({ id: 'a' })]), '2026-11-01', '2026-11-04'), [], 'before the window');
    assert.deepEqual(days(order([line({ id: 'a' })]), '2026-11-10', '2026-11-04'), [], 'reversed window');
  });

  it('only ever carries what the Scheduled tab can dispatch', () => {
    const mixed = [
      line({ id: 'ok' }),
      line({ id: 'removed', removedAt: '2026-11-02T00:00:00.000Z' }),
      line({ id: 'unscheduled', dispatchState: 'unscheduled' }),
      line({ id: 'dispatched', dispatchState: 'dispatched', dispatchedQty: 10 }),
      line({ id: 'undated', tentativeDispatchDate: null }),
      line({ id: 'zero', qty: 10, dispatchedQty: 10 }),
      line({ id: 'amended-to-shipped', qty: 10, amendedQty: 5, dispatchedQty: 5 }),
      line({ id: 'late', tentativeDispatchDate: '2026-11-09' }),
    ];
    assert.deepEqual(days(order(mixed), '2026-11-04', '2026-11-10'), ['ok', 'late'], 'removed/unscheduled/dispatched/undated/zero-remainder lines are never scheduled');
    // A partially dispatched line still has a remainder to ship.
    assert.deepEqual(days(order([line({ id: 'p', qty: 500, dispatchedQty: 300 })]), '2026-11-05', '2026-11-05'), ['p']);
  });

  it('drops cancelled and source-deleted orders, and never throws', () => {
    const one = [line({ id: 'a' })];
    assert.deepEqual(days(order(one, { lifecycle: 'cancelled' }), '2026-11-04', '2026-11-10'), []);
    assert.deepEqual(days(order(one, { sourceState: 'deleted_source' }), '2026-11-04', '2026-11-10'), []);
    assert.deepEqual(days(order(one, { status: 'void' }), '2026-11-04', '2026-11-10'), []);
    assert.deepEqual(be.scheduledWindowLines(null, '2026-11-04', '2026-11-10'), []);
    assert.deepEqual(be.scheduledWindowLines({ items: one }, '2026-11-04', '2026-11-10'), []);
  });

  it('the floating day panel is FIXED height - hovering must never resize the card', () => {
    const src = readFileSync(join(FRONTEND_SRC, 'crm', 'ScheduleWindow.tsx'), 'utf8');
    const NL = String.fromCharCode(10);
    const line = src.split(NL).find((l) => l.includes('panelClass='));
    assert.ok(line, 'floating window passes a panelClass override');
    // Founder report 2026-12-04: min-h/max-h let the panel grow with the
    // hovered day. The bottom-anchored card then moved the grid under the
    // pointer, the next cell previewed, and the window snapped/flickered.
    assert.match(line, /h-\[168px\]/, 'the day panel has ONE height');
    assert.doesNotMatch(line, /min-h-|max-h-\[/, 'a resizing panel moves the grid under the cursor');
  });
});
