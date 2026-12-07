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
const comments = read(BACKEND_DIR, 'src', 'worker', 'routes', 'estimate-comments.ts');
const analyzer = read(FRONTEND_SRC, 'components', 'ZohoEstimates.tsx');

// 2026-12-07: Zoho comments are no longer synced — follow-up notes are written
// in-app (Sales → Follow up). The runner only READS them, so the only comment
// broadcast left is the one real write, and the runner-side writer is gone.
describe('comment writes broadcast', () => {
  it('the retired Zoho comment writer stays retired', () => {
    assert.doesNotMatch(runner, /app\.post\('\/api\/runner\/zoho\/comments'/);
  });

  it('the in-app write invalidates the payload, then broadcasts once', () => {
    const start = comments.indexOf("app.post('/api/estimates/:id/comments'");
    assert.ok(start >= 0, 'follow-up comment handler missing');
    const block = comments.slice(start, comments.indexOf("app.post('/api/runner/zoho/comments/read'", start));
    assert.match(block, /invalidateDerivedEstimateCaches\(\);[\s\S]*?notifyLive\(c, \{ type: 'estimates'/);
    assert.equal((block.match(/notifyLive\(/g) || []).length, 1, 'exactly one broadcast in the handler');
  });

  it('the runner read never broadcasts', () => {
    const block = comments.slice(comments.indexOf("app.post('/api/runner/zoho/comments/read'"));
    assert.doesNotMatch(block, /notifyLive\(|broadcastLive\(/);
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
