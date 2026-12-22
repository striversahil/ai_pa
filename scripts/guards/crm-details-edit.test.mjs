// crm-details-edit.test.mjs — Guard: the dispatch floor's "Edit Details" panel.
//
// 2026-12-22: the dispatch panel edits the same document the quotation did —
// items & sections, the transaction discount, Packaging & Forwarding (+GST),
// round-off and the customer notes/terms — behind ONE mandatory reason. Three
// things must never drift:
//
//   1. the BE (scheduling-parts) and FE (crm/lifecycle.ts) validators,
//   2. the shipped-money lock (rate/GST per line, charges per order),
//   3. section headers never becoming dispatchable work.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/crm/scheduling.ts'))).href);
const bePure = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/crm/scheduling-parts/pure.ts'))).href);
const beDetails = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/crm/scheduling-parts/details.ts'))).href);
const beQueues = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/crm/queues.ts'))).href);
const fe = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'crm/lifecycle.ts'), { alias: { '@': FRONTEND_SRC } })).href);
const feDetails = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'crm/details.ts'), { alias: { '@': FRONTEND_SRC } })).href);
const feQueues = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'crm/queue.ts'), { alias: { '@': FRONTEND_SRC } })).href);
const feAdapter = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'crm/item-adapter.ts'), { alias: { '@': FRONTEND_SRC } })).href);

const read = (...p) => readFileSync(join(...p), 'utf8');
const io = read(BACKEND_DIR, 'src/modules/crm/store-parts/details-io.ts');
const commit = read(BACKEND_DIR, 'src/modules/crm/store-parts/details-commit.ts');
const route = read(BACKEND_DIR, 'src/worker/routes/crm.ts');
const parse = read(BACKEND_DIR, 'src/modules/crm/details-parse.ts');
const acceptRows = read(BACKEND_DIR, 'src/modules/core-quote/accept-rows.ts');
const catalog = read(BACKEND_DIR, 'src/shared/audit-catalog.ts');
const audit = read(BACKEND_DIR, 'src/modules/crm/audit.ts');
const mig = read(BACKEND_DIR, 'migrations/0272_crm_so_details_edit.sql');
const panel = read(FRONTEND_SRC, 'crm/OrderPanel.tsx');
const editor = read(FRONTEND_SRC, 'crm/order-panel/EditDetails.tsx');
const adapter = read(FRONTEND_SRC, 'crm/item-adapter.ts');
const soDoc = read(FRONTEND_SRC, 'core-quote/so-document.ts');
const sharedCharges = read(FRONTEND_SRC, 'components/core-quote/QuoteChargesEditor.tsx');
const sharedNotes = read(FRONTEND_SRC, 'components/core-quote/QuoteNotesTermsEditor.tsx');

const REASON = 'Client confirmed the corrected quantities';

const baseItems = [
  { id: 'a', dispatchState: 'unscheduled', kind: 'item', name: 'Roller', description: '', qty: 10, unit: 'pcs', rate: 100, itemTotal: 1000, gstPct: 18, dispatchedQty: 0 },
  { id: 'b', dispatchState: 'scheduled', tentativeDispatchDate: '2026-12-30', kind: 'item', name: 'Shaft', description: '', qty: 4, unit: 'pcs', rate: 250, itemTotal: 1000, gstPct: 18, dispatchedQty: 4 },
  { id: 's', dispatchState: 'unscheduled', kind: 'section', name: 'Goods', description: '', qty: 0, rate: 0, itemTotal: 0, gstPct: 0, dispatchedQty: 0 },
];
const header = { txDiscountMode: 'before_tax', txDiscountKind: 'pct', txDiscountValue: 5, shippingCharge: 50, shippingGstPct: 18, roundOff: 0 };

describe('Edit Details — validator parity', () => {
  const cases = [
    { name: 'reason too short', args: { qtyChanges: [{ itemId: 'a', qty: 12 }], reason: 'short' } },
    { name: 'nothing changed', args: { items: baseItems, reason: REASON } },
    { name: 'qty below dispatched', args: { qtyChanges: [{ itemId: 'b', qty: 2 }], reason: REASON } },
    { name: 'qty up on a scheduled line', args: { qtyChanges: [{ itemId: 'b', qty: 6 }], reason: REASON } },
    { name: 'rate on a shipped line', args: { rateChanges: [{ itemId: 'b', rate: 300 }], reason: REASON } },
    { name: 'gst on a shipped line', args: { gstChanges: [{ itemId: 'b', gstPct: 12 }], reason: REASON } },
    { name: 'rate on an untouched line', args: { rateChanges: [{ itemId: 'a', rate: 120 }], reason: REASON } },
    { name: 'negative rate', args: { rateChanges: [{ itemId: 'a', rate: -1 }], reason: REASON } },
    { name: 'gst out of range', args: { gstChanges: [{ itemId: 'a', gstPct: 120 }], reason: REASON } },
    { name: 'unit change', args: { unitChanges: [{ itemId: 'a', unit: 'box' }], reason: REASON } },
    { name: 'qty on a section', args: { qtyChanges: [{ itemId: 's', qty: 2 }], reason: REASON } },
    { name: 'rate on a section', args: { rateChanges: [{ itemId: 's', rate: 10 }], reason: REASON } },
    { name: 'section rename', args: { nameChanges: [{ itemId: 's', name: 'Supply items' }], reason: REASON } },
    { name: 'section removal', args: { removals: [{ itemId: 's' }], reason: REASON } },
    { name: 'edit + remove same line', args: { rateChanges: [{ itemId: 'a', rate: 90 }], removals: [{ itemId: 'a' }], reason: REASON } },
    { name: 'unknown line', args: { qtyChanges: [{ itemId: 'zz', qty: 1 }], reason: REASON } },
    { name: 'added line without rate', args: { additions: [{ name: 'Bolt', qty: 2 }], reason: REASON } },
    { name: 'added section', args: { additions: [{ name: 'Services', qty: 0, kind: 'section' }], reason: REASON } },
    { name: 'header money after dispatch', args: { items: baseItems, header: { ...header, shippingCharge: 80 }, reason: REASON } },
    { name: 'notes after dispatch', args: { items: baseItems, header: { ...header, notes: 'Deliver by Friday' }, reason: REASON } },
    { name: 'bad discount mode', args: { header: { ...header, txDiscountMode: 'whenever' }, reason: REASON } },
    { name: 'negative shipping', args: { header: { ...header, shippingCharge: -5 }, reason: REASON } },
  ];
  it('backend and frontend agree on every branch', () => {
    for (const c of cases) {
      const args = { items: baseItems, currentHeader: header, ...c.args };
      assert.deepEqual(fe.validateDetailsEdit(args), be.validateDetailsEdit(args), `validateDetailsEdit ${c.name}`);
    }
  });

  it('keeps validateAmend as the item-only alias on both sides', () => {
    const args = { items: baseItems, rateChanges: [{ itemId: 'b', rate: 300 }], reason: REASON };
    assert.deepEqual(bePure.validateAmend(args), be.validateDetailsEdit(args));
    assert.deepEqual(fe.validateAmend(args), fe.validateDetailsEdit(args));
    assert.equal(be.validateAmend(args).ok, false);
    assert.equal(be.validateAmend(args).code, 'money_locked');
  });

  it('locks the header only when money moved', () => {
    const shipped = [{ ...baseItems[1] }];
    assert.equal(beDetails.headerEditBlocked(shipped, header, { ...header, roundOff: 2 }), true);
    assert.equal(beDetails.headerEditBlocked(shipped, header, { ...header, notes: 'note only' }), false);
    assert.equal(feDetails.headerEditBlocked(shipped, header, { ...header, roundOff: 2 }), true);
    assert.equal(feDetails.headerEditBlocked(shipped, header, { ...header, notes: 'note only' }), false);
    // A nothing-shipped order stays editable.
    assert.equal(beDetails.headerEditBlocked([baseItems[0]], header, { ...header, shippingCharge: 99 }), false);
  });
});

describe('Edit Details — money mirrors', () => {
  it('derives the payable total identically on both sides', () => {
    const order = { ...header, value: 3000 };
    const beTotal = beDetails.computeOrderValue(order, baseItems);
    const feTotal = feDetails.computeOrderValue(order, baseItems);
    assert.equal(beTotal, feTotal);
    // 1000 + 1000 base, 18% GST, 5% before-tax discount, 50 + 9 GST, no round-off
    assert.ok(beTotal > 2000 && beTotal < 2600, `unexpected total ${beTotal}`);
  });

  it('reads the blended GST of a legacy order the same way', () => {
    const legacy = [
      { id: 'x', dispatchState: 'unscheduled', kind: 'item', qty: 1, rate: 1000, itemTotal: 1000, gstPct: 0, dispatchedQty: 0 },
    ];
    const order = { value: 1180, shippingCharge: 0, shippingGstPct: 0 };
    assert.equal(beDetails.impliedGstPct(order, legacy), 18);
    assert.equal(feDetails.impliedGstPct(order, legacy), 18);
    assert.equal(beDetails.computeOrderValue({ ...order, ...header, txDiscountValue: 0, shippingCharge: 0 }, legacy), 1180);
  });

  it('prints the confirmed net rate, GST and unit on the SO document', () => {
    assert.match(soDoc, /it\.amendedRate/);
    assert.match(soDoc, /it\.amendedGstPct \?\? it\.gstPct/);
    assert.match(soDoc, /it\.amendedUnit \|\| it\.unit/);
  });
});

describe('Edit Details — sections are never work', () => {
  const order = { lifecycle: 'unscheduled', sourceState: 'active', items: baseItems };
  it('keeps a section out of every queue and the lifecycle', () => {
    for (const view of ['unscheduled', 'scheduled', 'dispatch-floor', 'all']) {
      assert.equal(
        beQueues.orderMatchesView(order, view, '2026-12-22'),
        feQueues.orderMatchesView(order, view, '2026-12-22'),
        `mirror ${view}`,
      );
    }
    // Section excluded: only the two priced lines decide the state.
    assert.equal(be.deriveLifecycle(baseItems), fe.deriveLifecycle(baseItems));
    // Line b shipped all 4, line a is untouched → partially dispatched.
    assert.equal(be.deriveLifecycle(baseItems), 'partially_dispatched');
    // A section-only order has no work at all, never 'scheduled'.
    assert.equal(be.deriveLifecycle([baseItems[2]]), 'unscheduled');
  });

  it('accept carries the quote sections onto the order as print rows', () => {
    assert.match(acceptRows, /kind: 'section'/);
    assert.match(acceptRows, /it\.kind === 'section' \|\| !isChargeLine/);
  });

  it('the panel never renders a section in the working table', () => {
    assert.match(panel, /filter\(\(it\) => it\.kind !== "section"\)/);
  });
});

describe('Edit Details — write path', () => {
  it('persists every editable field with an audit row', () => {
    assert.match(io, /amendOrderDetails/);
    for (const key of ['rateChanges', 'gstChanges', 'unitChanges', 'data.amendedRate', 'data.amendedGstPct', 'data.amendedUnit']) {
      assert.ok(io.includes(key), `missing ${key}`);
    }
    assert.match(io, /kind: 'details_edited'/);
    assert.match(io, /item_amended/);
    assert.match(commit, /commitWith\(/);
    assert.match(commit, /orderEventEntry/);
  });

  it('re-derives the order value only when money moved', () => {
    assert.match(io, /const moneyEdit = !!/);
    assert.match(io, /if \(moneyEdit\) orderData\.value = computeOrderValue/);
    assert.match(io, /headerMoneyChanged\(currentHeader, header\)/);
  });

  it('a floor-added line always lands unscheduled', () => {
    assert.match(io, /dispatchState: 'unscheduled'/);
    assert.match(io, /NEW work: it always starts unscheduled/);
  });

  it('marks the header local-wins so the source sync cannot undo it', () => {
    assert.match(io, /detailsEditedAt/);
    const sync = read(BACKEND_DIR, 'src/modules/crm/store-parts/io.ts');
    assert.match(sync, /const detailsLocked = !!str\(\(existing as any\)\.detailsEditedAt\)/);
    assert.match(sync, /detailsLocked \? \{\} : \{ value: num\(o\.total\) \}/);
  });

  it('declares the audit key and its event mapping', () => {
    assert.match(catalog, /key: 'order\.details_edited'/);
    assert.match(audit, /details_edited: 'order\.details_edited'/);
  });

  it('ships the schema (mig 0272)', () => {
    for (const col of ['"kind"', '"amendedRate"', '"amendedGstPct"', '"amendedUnit"', '"detailsEditedAt"', '"detailsEditedBy"']) {
      assert.ok(mig.includes(col), `migration missing ${col}`);
    }
  });

  it('routes both paths through the sales detail gate and the body parser', () => {
    assert.match(route, /const editDetailsHandler = async \(c: any\) =>/);
    assert.match(route, /requireSalesDetailWrite\(c\)/);
    assert.match(route, /app\.put\('\/api\/crm\/orders\/:id\/items', editDetailsHandler\)/);
    assert.match(route, /app\.put\('\/api\/crm\/orders\/:id\/details', editDetailsHandler\)/);
    assert.match(route, /parseDetailsBody\(body\)/);
    assert.match(parse, /header: parseHeader\(body\?\.header\)/);
  });
});

describe('Edit Details — UI', () => {
  it('offers Edit details with the four document blocks and no address block', () => {
    assert.match(panel, /Edit details/);
    assert.match(panel, /<SoEditDetails/);
    assert.match(editor, /Items &amp; Sections/);
    assert.match(editor, /QuoteChargesEditor/);
    assert.match(editor, /QuoteNotesTermsEditor/);
    assert.match(editor, /Why did the document change\?/);
    // Addresses stay on the dispatch view, never in this editor.
    assert.doesNotMatch(editor, /Billing address/);
    assert.doesNotMatch(editor, /Shipping address/);
    assert.doesNotMatch(editor, /ClientSearchPicker/);
  });

  it('reuses the quotation editor instead of forking one', () => {
    assert.match(editor, /QuoteItemEditor/);
    assert.match(editor, /showDiscount=\{false\}/);
    assert.match(editor, /editableMedia=\{false\}/);
    assert.match(adapter, /__itemId/);
    assert.match(adapter, /function diffEditorItems/);
    assert.match(sharedCharges, /Packaging &amp; Forwarding \(₹\)/);
    assert.match(sharedNotes, /Customer Notes &amp; Terms/);
  });

  it('round-trips an untouched order without inventing changes', () => {
    const legacy = [
      { id: 'l1', kind: 'item', dispatchState: 'unscheduled', name: 'Roller', description: '', qty: 2, unit: 'pcs', rate: 500, itemTotal: 1000, gstPct: 0, dispatchedQty: 0, media: [] },
    ];
    const implied = feDetails.impliedGstPct({ value: 1180, shippingCharge: 0, shippingGstPct: 0 }, legacy);
    const drafts = feAdapter.toEditorItems(legacy, implied);
    assert.equal(drafts[0].gstPct, implied, 'the editor shows the rate the sheet prints');
    const payload = feAdapter.diffEditorItems(legacy, drafts, implied);
    assert.equal(feAdapter.hasDetailsChanges(payload, false), false, 'untouched legacy order is not a money edit');
    // Editing the qty keeps the blended rate instead of dropping it to 0.
    drafts[0].qty = 3;
    const changed = feAdapter.diffEditorItems(legacy, drafts, implied);
    assert.deepEqual(changed.qtyChanges, [{ itemId: 'l1', qty: 3 }]);
    assert.equal(changed.gstChanges.length, 0);
  });

  it('locks the shipped money in the UI too', () => {
    assert.match(editor, /anyLineDispatched/);
    assert.match(editor, /lockedLineIds/);
    assert.match(editor, /disabled=\{headerLocked\}/);
    assert.match(editor, /lockedItems=\{locked\}/);
  });
});