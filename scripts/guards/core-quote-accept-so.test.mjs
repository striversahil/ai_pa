// core-quote-accept-so.test.mjs — Accept → ONE local unscheduled SO (2026-12-09).
//
//   • the rows: CrmSalesOrder lifecycle 'unscheduled', localCreatedAt stamped,
//     reference = quotation no; every line `local:` keyed + 'unscheduled',
//     itemTotal is the pre-GST value; one 'created-from-quotation' action;
//   • idempotent: a prior link replays, the link is CLAIMED before the CRM
//     batch, and a failed batch releases it;
//   • the Zoho sync never tombstones a local SO (io.ts skips localCreatedAt)
//     and never touches `local:` lines;
//   • every write to core_* stays a prisma model call (core-guard), the CRM
//     rows are non-core tables.
//
// Run: node --test scripts/guards/core-quote-accept-so.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR } from './_bundle.mjs';

const ROOT = join(BACKEND_DIR, 'src', 'modules');
const pure = await import(pathToFileURL(bundleToFile(join(ROOT, 'core-quote', 'pure.ts'))).href);
const accept = await import(pathToFileURL(bundleToFile(join(ROOT, 'core-quote', 'accept-rows.ts'))).href);
const src = readFileSync(join(ROOT, 'core-quote', 'accept.ts'), 'utf8');
const io = readFileSync(join(ROOT, 'crm', 'store-parts', 'io.ts'), 'utf8');

const quote = { id: 'q1', quoteNo: 'QTN-20261209-01', status: 'issued', clientName: 'Acme Mills', currency: 'INR', region: 'R2', shipAddress: 'Indore', total: 5711.98, org: '676267428' };
const items = pure.normalizeItems([{ name: 'Roller', qty: 4, rate: 1200, gstPct: 18 }, { name: 'Belt', qty: 2, rate: 99.99, gstPct: 12 }], 18, 'exclusive');

describe('order rows', () => {
  it('builds an unscheduled local order', () => {
    const r = accept.buildOrderRows(quote, items, { id: 'so1', soNumber: 'SAL-2612-0001', org: quote.org, day: '2026-12-09', now: '2026-12-09T06:00:00Z', actor: 'Agent' });
    assert.equal(r.order.lifecycle, 'unscheduled');
    assert.equal(r.order.sourceState, 'active');
    assert.equal(r.order.localCreatedAt, '2026-12-09T06:00:00Z');
    assert.equal(r.order.referenceNumber, quote.quoteNo);
    assert.equal(r.order.zohoId, '');
    assert.equal(r.lines.length, 2);
    for (const [i, l] of r.lines.entries()) {
      assert.equal(l.lineKey, `local:${i + 1}`);
      assert.equal(l.dispatchState, 'unscheduled');
      assert.equal(l.dispatchedQty, 0);
      assert.equal(l.itemTotal, pure.round2(items[i].amount - items[i].gstAmount));
    }
    assert.equal(r.action.action, 'created-from-quotation');
  });
  it('carries the sales dispatch note + reference + Transport & Delivery onto the order', () => {
    const r = accept.buildOrderRows(quote, items, {
      id: 'so1', soNumber: 'SAL-2612-0001', org: quote.org, day: '2026-12-09', now: '2026-12-09T06:00:00Z', actor: 'Agent',
      dispatchNote: 'Call client before dispatch', dispatchRefNo: 'PO-7781',
      dispatchCategory: 'transport', dispatchMethod: 'godown_delivery', dispatchRemarks: 'LR at the gate',
    });
    assert.equal(r.order.dispatchNote, 'Call client before dispatch');
    assert.equal(r.order.dispatchRefNo, 'PO-7781');
    assert.equal(r.order.dispatchCategory, 'transport');
    assert.equal(r.order.dispatchMethod, 'godown_delivery');
    assert.equal(r.order.dispatchRemarks, 'LR at the gate');
    assert.match(r.action.reason, /PO-7781/);
  });
  it('refuses an Accept with no dispatch note, reference or valid Transport & Delivery', () => {
    const ok = ['note', 'PO-1', 'transport', 'godown_delivery', 'LR at the gate'];
    assert.throws(() => accept.assertDispatchContext('', 'PO-1', ...ok.slice(2)), /dispatch note/);
    assert.throws(() => accept.assertDispatchContext('note', '   ', ...ok.slice(2)), /reference/);
    assert.throws(() => accept.assertDispatchContext('note', 'PO-1', '', 'godown_delivery'), /transport category/);
    assert.throws(() => accept.assertDispatchContext('note', 'PO-1', 'transport', ''), /transport method/);
    assert.throws(() => accept.assertDispatchContext('note', 'PO-1', 'transport', 'bus_parcel'), /valid transport category and method/);
    assert.deepEqual(accept.assertDispatchContext('  note  ', ' PO-1 ', 'transport', 'godown_delivery', '  LR at the gate  '), {
      note: 'note', refNo: 'PO-1',
      dispatchCategory: 'transport', dispatchMethod: 'godown_delivery', dispatchRemarks: 'LR at the gate',
    });
  });
  it('refuses an un-dispatchable SO', () => {
    assert.throws(() => accept.assertAcceptable({ status: 'accepted' }, items), /cannot be accepted/);
    assert.throws(() => accept.assertAcceptable({ status: 'sent' }, []), /at least one item/);
    assert.throws(() => accept.assertAcceptable({ status: 'sent' }, [{ name: 'x', qty: 0, rate: 1 }]), /qty/);
  });
});

describe('idempotency + ordering (source)', () => {
  const body = src.slice(src.indexOf('export async function acceptQuote'));
  it('replays a prior link first, claims before the batch, releases on failure', () => {
    const replay = body.indexOf('getSoLink(q.id)');
    const claim = body.indexOf('claimSoLink(');
    const batch = body.indexOf('d1.batch(');
    const drop = body.indexOf('dropSoLink(');
    assert.ok(replay > 0 && replay < claim && claim < batch && batch < drop, 'replay → claim → batch → release');
    assert.match(body, /replay: true/);
  });
  it('the SO number comes from the global so:local:next counter', () => {
    assert.match(src, /SO_COUNTER_KEY = 'so:local:next'/);
    assert.match(body, /formatSoNumber\(day, await allocateCounter\(SO_COUNTER_KEY\)\)/);
  });
  it('requires the dispatch context before it claims the SO link', () => {
    const ctx = body.indexOf('assertDispatchContext(');
    const claim = body.indexOf('claimSoLink(');
    assert.ok(ctx > 0 && ctx < claim, 'context validated before claiming the link');
  });
  it('maps the validated context onto the order hand-off fields', () => {
    // The 2026-12-18 bug: accept spread `{ note, refNo }` into buildOrderRows,
    // which reads `dispatchNote` / `dispatchRefNo` — every accepted order got
    // empty hand-off fields. Pin the explicit mapping.
    assert.match(body, /dispatchNote:\s*context\.note/);
    assert.match(body, /dispatchRefNo:\s*context\.refNo/);
    assert.match(body, /dispatchCategory:\s*context\.dispatchCategory/);
    assert.match(body, /dispatchMethod:\s*context\.dispatchMethod/);
    assert.match(body, /dispatchRemarks:\s*context\.dispatchRemarks/);
    assert.doesNotMatch(body, /\.\.\.context\b/);
  });
  it('raw INSERTs only target non-core CRM tables', () => {
    for (const m of src.matchAll(/insertSql\('(\w+)'/g)) assert.doesNotMatch(m[1], /^core_/);
  });
});

describe('Zoho sync never touches a local SO', () => {
  it('the miss/tombstone loop skips localCreatedAt orders', () => {
    assert.match(io, /if \(str\(row\.localCreatedAt\)\) continue;/);
  });
  it('the migration adds the stamp columns', () => {
    const mig = readFileSync(join(BACKEND_DIR, 'migrations', '0222_core_quote_20261209.sql'), 'utf8');
    assert.match(mig, /ALTER TABLE "?CrmSalesOrder"? ADD COLUMN "?localCreatedAt"?/);
    assert.match(mig, /core_quote_so_link/);
  });
});
