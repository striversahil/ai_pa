// estimate-segment-pin.test.mjs — one estimate can be pinned consumer/reseller.
//
// The Controller marks a CLIENT (ClientSegment, keyed by normalised name). A
// deal that is not its client's type needed a per-ESTIMATE correction, stored
// in the SAME table under `EST:<estimateId>` (segment-override.ts) so the
// client-wide reads never see it. This locks the invariants that keep the
// dashboard honest:
//   - the pin key can never collide with a normalised client name
//   - a pin outranks the client decision everywhere (Analyzer + leaderboard)
//   - clearing it hands the estimate back to the client
//   - only consumer/reseller/'' are accepted, and only sales-head/root write
//
// Run: node --test scripts/guards/*.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR } from './_bundle.mjs';

const SRC = join(BACKEND_DIR, 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const overrideSrc = read(join('modules', 'estimates', 'segment-override.ts'));
const segmentsSrc = read(join('modules', 'estimates', 'segments.ts'));
const boardIo = read(join('automations', 'telecalling', 'service-parts', 'io.ts'));
const queueIo = read(join('automations', 'telecalling', 'client-segments-parts', 'io.ts'));
const routeSrc = read(join('worker', 'routes', 'telecalling.ts'));
const pureSrc = read(join('automations', 'telecalling', 'client-segments-parts', 'pure.ts'));

describe('estimate segment pin', () => {
  it('pins live in their own key namespace so client reads never see them', () => {
    assert.ok(overrideSrc.includes("const KEY_PREFIX = 'EST:'"), 'pin key prefix');
    assert.ok(overrideSrc.includes("matchKind = 'estimate'"), 'pins are tagged estimate');
    // Normalised client keys are A-Z/0-9/space only, so a ':' never appears in
    // one - the two families of ClientSegment rows cannot collide.
    assert.ok(pureSrc.includes('s.replace(/[^A-Z0-9 ]/g'), 'client keys strip punctuation');
  });

  it('a client-wide mark never reads the estimate namespace', () => {
    // classifyClients reads ClientSegment by clientKey only; the pin read is a
    // separate LIKE 'EST:%' lookup, so a pin can never become a client rule.
    assert.ok(queueIo.includes("clientKey LIKE 'EST:%'"), 'queue reads pins by prefix');
    assert.ok(queueIo.includes('loadEstimatePins'), 'queue overlays the pins');
    assert.ok(queueIo.includes('override: pins.get(estimateId) ?? \'\''), 'each row carries its pin');
    assert.ok(queueIo.includes('segment: cls?.segment ?? \'\''), 'and the client decision beside it');
  });

  it('the pin outranks the client decision in the Analyzer map', () => {
    assert.ok(segmentsSrc.includes('loadSegmentOverrides'), 'analyzer reads the pins');
    assert.ok(/if \(pinned\) return \{ segment: pinned/.test(segmentsSrc), 'pin wins');
    assert.ok(segmentsSrc.includes("source: (cls?.source ?? 'none')"), 'client decision kept as fallback');
  });

  it('the pin outranks the client decision on the leaderboard', () => {
    assert.ok(boardIo.includes('loadSegmentOverrides as loadEstimatePins'), 'one reader, no copy');
    assert.ok(/const pin = estimateId === undefined \? '' : segmentPins\.get/.test(boardIo), 'segOf consults the pin');
    assert.ok(boardIo.includes("if (pin) return { segment: pin, source: 'manual' };"), 'pin wins');
    // Every split that reads a segment for a specific row must pass its id,
    // else a pinned deal would still count under its client's segment.
    const calls = boardIo.match(/segOf\(/g) ?? [];
    assert.ok(calls.length > 3, 'segOf is still the one resolver');
    const withoutId = boardIo.split('\n').filter((l) => /segOf\([^,]*\)\.segment/.test(l));
    assert.deepEqual(withoutId, [], 'no segOf call may skip the estimate id');
  });

  it('clearing the pin deletes the row and restores the client decision', () => {
    assert.ok(/if \(!segment\) \{[\s\S]*DELETE FROM ClientSegment WHERE clientKey = \?/.test(overrideSrc), 'clear deletes');
    assert.ok(overrideSrc.includes('cleared: !segment'), 'reports the clear');
  });

  it('both write paths bust the caches the dashboard reads', () => {
    for (const src of [overrideSrc, queueIo]) {
      assert.ok(src.includes("cacheDelPrefix('telecalling:dashboard:')"), 'leaderboard cache');
      assert.ok(src.includes("cacheDelPrefix('zoho:segments')"), 'analyzer cache');
    }
  });

  it('the write is sales-head/root only and validated', () => {
    const route = routeSrc.slice(routeSrc.indexOf("app.put('/api/telecalling/estimate-segments'"));
    assert.ok(route.length > 0, 'route exists');
    const body = route.slice(0, route.indexOf("app.put('/api/telecalling/client-type-rules'"));
    assert.ok(body.includes('requireSalesManager(c)'), 'sales manager gate');
    assert.ok(body.includes("error: 'sales-head or root only'") || body.includes('sales-head or root only'), '403 message');
    assert.ok(body.includes('setEstimateSegment'), 'delegates to the module');
    assert.ok(overrideSrc.includes('isValidSegment(segment)'), 'only consumer/reseller/empty');
    assert.ok(overrideSrc.includes("estimateId is required"), 'an empty id is refused');
  });
});
