// analyzer-refresh.test.mjs — the Analyzer's list must not refetch (or blank)
// on writes that changed nothing.
//
// 2026-12-02: the 15-min zoho-sent runner POSTs comments for every work item —
// and again for every retried AI item — even when the worker dedupes all of
// them away. The route broadcast `estimates` unconditionally, so a
// rate-limited tick that classified ONE estimate still fired ~10-20 live
// events; the Analyzer refetched /api/estimates (2.2k rows × 23k comments) on
// each one and flipped `isLoading`, replacing the checklist with the skeleton
// mid-read. Two invariants pin the fix:
//   1. a comment sync that upserted nothing broadcasts nothing;
//   2. the Analyzer refreshes silently in the background and no longer rides
//      the global `automation` firehose (its data reaches it as
//      `estimates`/`baseline`).
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/analyzer-refresh.test.mjs`
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const runner = read(BACKEND_DIR, 'src', 'worker', 'routes', 'runner.ts');
const analyzer = read(FRONTEND_SRC, 'components', 'ZohoEstimates.tsx');

function commentsHandler() {
  const start = runner.indexOf("app.post('/api/runner/zoho/comments'");
  assert.ok(start >= 0, 'comments handler missing');
  const end = runner.indexOf("app.post('/api/runner/zoho/status'", start);
  assert.ok(end > start, 'comments handler end marker missing');
  return runner.slice(start, end);
}

describe('comment sync broadcast', () => {
  it('broadcasts estimates only when a comment actually changed', () => {
    const block = commentsHandler();
    assert.match(
      block,
      /if \(upserted > 0\) \{[\s\S]*?notifyLive\(c, \{ type: 'estimates' \}\);/,
      'comments handler must notify inside `if (upserted > 0)`',
    );
    assert.equal((block.match(/notifyLive\(/g) || []).length, 1, 'exactly one broadcast in the handler');
  });

  it('invalidates the estimates payload cache under the same guard', () => {
    const block = commentsHandler();
    assert.match(block, /if \(upserted > 0\) \{[\s\S]*?invalidateDerivedEstimateCaches\(\);/);
  });
});

describe('analyzer refresh', () => {
  it('keeps the skeleton for the first paint only', () => {
    assert.match(analyzer, /if \(!silent\) setIsLoading\(true\)/);
    assert.match(analyzer, /if \(!silent\) setIsLoading\(false\)/);
  });

  it('refreshes silently on live events and the safety poll', () => {
    assert.match(analyzer, /useLiveRefresh\([\s\S]*?fetchEstimates\(true\)/);
    assert.match(analyzer, /setInterval\(\(\) => \{ fetchEstimates\(true\);/);
  });

  it('listens to estimates/baseline, never the automation firehose', () => {
    const live = analyzer.slice(analyzer.indexOf('useLiveRefresh('), analyzer.indexOf('const fetchBaseline'));
    assert.match(live, /event\.type === "estimates"/);
    assert.match(live, /event\.type === "baseline"/);
    assert.doesNotMatch(live, /"automation"/);
  });
});
