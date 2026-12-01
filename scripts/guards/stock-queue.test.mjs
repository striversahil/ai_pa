// check-stock-queue-mirror.mjs — backend↔frontend stock predicate contract.
//
// backend/src/automations/stock/queues.ts and frontend/src/stock/queue.ts must
// export the same names with the same semantics (Reorder tab math is money:
// "to order" figures must never disagree with what the sheet shows).
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = await import(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'stock', 'queues.ts')));
const fe = await import(bundleToFile(join(FRONTEND_SRC, 'stock', 'queue.ts'), { alias: { '@': FRONTEND_SRC } }));

const isFn = (m, k) => typeof m[k] === 'function';
const names = (m) => Object.keys(m).filter((k) => isFn(m, k)).sort();

const AVAILABLE = [-5, 0, 1, 5, 10, 50];
const REORDER = [0, 5, 10];
const MAX = [0, 20];
const MOQ = [0, 6];

describe('stock queue mirror', () => {
  it('exports the same predicate names', () => {
    assert.deepEqual(names(be), names(fe));
  });

  it('agrees on status/stock predicates', () => {
    for (const available of AVAILABLE) {
      for (const reorderLevel of REORDER) {
        assert.equal(be.isOutOfStock(available), fe.isOutOfStock(available));
        assert.equal(be.isLowStock(available, reorderLevel), fe.isLowStock(available, reorderLevel));
        assert.equal(be.needsReorder(available, reorderLevel), fe.needsReorder(available, reorderLevel));
        assert.deepEqual(be.stockStatus(available, reorderLevel), fe.stockStatus(available, reorderLevel));
      }
    }
  });

  it('agrees on order suggestions (MOQ rounded)', () => {
    for (const available of AVAILABLE) {
      for (const reorderLevel of REORDER) {
        for (const maxLevel of MAX) {
          for (const moq of MOQ) {
            assert.equal(be.suggestedOrder(available, maxLevel, reorderLevel), fe.suggestedOrder(available, maxLevel, reorderLevel));
            assert.equal(
              be.suggestedOrderWithMoq(available, maxLevel, reorderLevel, moq),
              fe.suggestedOrderWithMoq(available, maxLevel, reorderLevel, moq),
            );
            assert.equal(
              be.pendingToOrder(available, maxLevel, reorderLevel, moq),
              fe.pendingToOrder(available, maxLevel, reorderLevel, moq),
            );
            assert.equal(be.roundUpToMoq(available, moq), fe.roundUpToMoq(available, moq));
          }
        }
      }
    }
  });

  it('agrees on dead stock at every threshold', () => {
    for (const days of [0, 30, 89, 90, 91, 9999]) {
      for (const threshold of [30, 90]) {
        assert.equal(be.isDeadStock(days, threshold), fe.isDeadStock(days, threshold));
      }
    }
  });
});
