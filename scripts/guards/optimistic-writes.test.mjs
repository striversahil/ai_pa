// Guard: optimistic writes paint locally BEFORE the network/queue and live
// merges cannot overwrite an in-flight optimistic row; no extra save GET.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRONTEND_SRC } from './_bundle.mjs';

const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');

describe('optimistic paint is immediate and protected', () => {
  it('shared useOptimisticMutation paints before running the queued request', () => {
    const s = fe('hooks', 'useOptimisticMutation.ts');
    const setIdx = s.indexOf('queryRef.current.setData(patch)');
    const runIdx = s.indexOf('const run = async');
    assert.ok(setIdx > 0 && setIdx < runIdx, 'setData must happen before the queued run');
    assert.match(s, /paint instantly — BEFORE any queue\/network wait/i);
  });

  it('useEnquiryData updateItems/updateEnquiry paint immediately with a pending-row guard', () => {
    const s = fe('hooks', 'useEnquiryData.ts');
    assert.match(s, /const pendingRef = useRef<Record<string, number>>\(\{\}\)/);
    assert.match(s, /preservePendingRows/);
    assert.match(s, /if \(pendingRef\.current\[id\]\) return;/);
    const ui = s.slice(s.indexOf('const updateItems = useCallback'));
    const paint = ui.indexOf('setEnquiriesSynced(');
    const chain = ui.indexOf('const next = prev.then');
    assert.ok(paint > 0 && paint < chain, 'optimistic paint must be outside the queued chain');
    assert.match(ui, /pendingRef\.current\[enquiryId\]/);
    assert.match(s, /if \(current && !pendingRef\.current\[id\]\) setEnquiriesSynced/);
  });

  it('ManagementReview paints before its queue and does not fetch the row after save', () => {
    const s = fe('components', 'ManagementReview.tsx');
    const update = s.slice(s.indexOf('const updateEnquiry = useCallback'), s.indexOf('const leadName = useCallback'));
    assert.ok(update.indexOf('spliceRow(') < update.indexOf('const next = prev.then'), 'paint must precede queue');
    const save = s.slice(s.indexOf('const handleSaveRates = useCallback'), s.indexOf('const handleConclude = useCallback'));
    assert.doesNotMatch(save, /fetchSelFull/);
    assert.match(save, /await updateEnquiry\(id, \{ items/);
  });

  it('ManagementRatesPanel no longer has the auto rate-available path', () => {
    const s = fe('components', 'ManagementRatesPanel.tsx');
    assert.doesNotMatch(s, /markRateAvailableItem/);
    assert.match(s, /isZeroOnlyItem\(it\) && !hasNotAvailableAsk && c && c\.finalRate > 0/);
  });
});
