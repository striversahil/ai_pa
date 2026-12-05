// dialer-leads.test.mjs — Guard: Auto Dialer 1.2.7 lead rules (2026-12-05).
//
// Locks the sales team's bug fixes and the per-number features:
//   pure     → a "reached" disposition never re-queues (even with retry ticked);
//              talk time ≥ connectedMinSec closes a retry disposition
//   pure     → leadContacts: queued mobile first, numbers deduped by last 10
//              digits, secondary contacts keep name + designation
//   queue    → settle is idempotent by CALL KEY (settledBy), never by comparing
//              the server clock with the phone clock (that skipped fresh leads
//              on phones running behind, so connected leads came back forever)
//   sync     → holdQueue attempts never settle; no queue id → the agent's
//              waiting row for that number settles instead
//   phone    → pullQueue never drops the lead being dialed; ended = 3 idle polls;
//              TelecomManager (every SIM) counts as "on a call"; manual-dial hold
//   frontend → settings draft re-seeds on a NEW save only (board refreshes on
//              every phone sync wiped a sales head's edits); live account +
//              call-log thread mounted
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT, bundleToFile } from './_bundle.mjs';

const pure = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'dialer', 'pure.ts')));
const types = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'dialer', 'types.ts')));
const read = (p) => readFileSync(p, 'utf8');
const SRC = join(BACKEND_DIR, 'src', 'modules', 'dialer');
const APP = join(REPO_ROOT, 'android', 'Auto-Dialer', 'app', 'src', 'main', 'java', 'com', 'miniautodialer', 'app');

const cfg = { ...types.DEFAULT_CONFIG, retryMax: 3, retryGapMin: 120, connectedMinSec: 15 };

describe('queueOutcome', () => {
  it('a reached disposition closes the lead even when retry is also ticked', () => {
    const custom = { ...cfg, dispositions: [{ key: 'SPOKE', label: 'Spoke', connected: true, retry: true, callback: false }] };
    assert.equal(pure.queueOutcome(custom, 'SPOKE', 1, null, 0, 0).status, 'done');
  });
  it('busy re-queues, but not after real talk time, and stops at the cap', () => {
    assert.equal(pure.queueOutcome(cfg, 'BUSY', 1, null, 0, 0).status, 'pending');
    assert.equal(pure.queueOutcome(cfg, 'BUSY', 1, null, 0, 20).status, 'done');
    assert.equal(pure.queueOutcome(cfg, 'BUSY', 3, null, 0, 0).status, 'unreachable');
  });
  it('a callback with a time comes back at that time', () => {
    const at = '2026-12-06T05:30:00.000Z';
    assert.deepEqual(pure.queueOutcome(cfg, 'CALLBACK', 1, at, 0, 30), { status: 'pending', source: 'callback', dueAt: at });
  });
});

describe('leadContacts', () => {
  it('queued mobile first, deduped by last 10 digits, secondary contacts kept', () => {
    const out = pure.leadContacts('+919876543210', 'Ravi', 'Owner', JSON.stringify(['9876543210', '09811122233']),
      JSON.stringify([{ name: 'Sunil', designation: 'Purchase', phones: ['+91 98111 22233', '9000011111'] }, { name: 'Empty', phones: [] }]));
    assert.equal(out.length, 2);
    assert.deepEqual(out[0].phones, ['+919876543210', '09811122233']);
    assert.equal(out[0].designation, 'Owner');
    assert.deepEqual(out[1], { name: 'Sunil', designation: 'Purchase', phones: ['9000011111'] });
    assert.equal(pure.last10('+91 98765-43210'), '9876543210');
  });
});

describe('server settle + sync', () => {
  const queue = read(join(SRC, 'queue.ts'));
  const sync = read(join(SRC, 'sync.ts'));
  it('settles by call key, never by phone vs server clock', () => {
    assert.match(queue, /settledBy/);
    assert.doesNotMatch(queue, /updatedAt \?\? ''\) > call\.attemptAt/);
    assert.match(read(join(BACKEND_DIR, 'migrations', '0209_dialer_contacts_live.sql')), /ADD COLUMN settledBy/);
  });
  it('holdQueue attempts never settle; a missing queue id falls back to the number', () => {
    assert.match(sync, /raw\?\.holdQueue !== true/);
    assert.match(sync, /pendingRowForNumber/);
  });
  it('queue items carry every contact', () => {
    assert.match(queue, /contacts: leadContacts\(/);
  });
});

describe('phone app', () => {
  const runner = read(join(APP, 'remote', 'SyncRunner.kt'));
  const dialer = read(join(APP, 'remote', 'AutoDialer.kt'));
  const callState = read(join(APP, 'util', 'PhoneCallState.kt'));
  const outbox = read(join(APP, 'remote', 'Outbox.kt'));
  it('never drops the lead being dialed from the local queue', () => {
    assert.match(runner, /dropQueueExcept\(fresh\.map \{ it\.id \} \+ listOfNotNull\(MiniDialerApp\.session\.dialQueueId\)\)/);
  });
  it('a call ends only after three idle polls, and any SIM counts', () => {
    assert.match(dialer, /\+\+idleTicks >= 3/);
    assert.match(callState, /TelecomManager/);
  });
  it('the manual-dial box holds the loop and the disposition timer', () => {
    assert.match(dialer, /_manualHold\.value \|\| PhoneCallState\.inCall\(ctx\)/);
    assert.match(dialer, /s\.paused \|\| held \|\| _manualHold\.value/);
  });
  it('sends holdQueue and the live customer', () => {
    assert.match(outbox, /"holdQueue"/);
    assert.match(runner, /put\("customerId", session\.liveCustomerId\)/);
  });
});

describe('frontend', () => {
  const settings = read(join(FRONTEND_SRC, 'components', 'telecalling', 'auto-dialer', 'DialerSettings.tsx'));
  it('settings draft re-seeds only on a new save', () => {
    assert.match(settings, /config\.updatedAt !== seededAt/);
    assert.doesNotMatch(settings, /\}, \[config\]\);/);
  });
  it('live account + call log are mounted', () => {
    assert.match(read(join(FRONTEND_SRC, 'app', 'page.tsx')), /<LiveCallAccount \/>/);
    assert.match(read(join(FRONTEND_SRC, 'components', 'master-data', 'customer-drawer', 'Sections.tsx')), /<CustomerCallLog /);
  });
});

// ── 2026-12-05 follow-up: reinstalled phones reuse call ids ──────────────────
// The phone's call id is `<device>-c<local row id>` and restarts at 1 after a
// reinstall. A new call reusing an old id failed on DeviceCall's primary key,
// 500'd the WHOLE sync, and the live state (live account, live board) never
// landed — the agent read "offline" and the account never opened.
describe('dialer sync survives reused phone call ids', () => {
  const store = read(join(BACKEND_DIR, 'src', 'modules', 'device-calls', 'store.ts'));
  const sync = read(join(SRC, 'sync.ts'));
  const android = read(join(BACKEND_DIR, 'src', 'worker', 'routes', 'android.ts'));
  it('a reused id with a different idempotency key is stored under an alias', () => {
    assert.match(store, /CASE WHEN EXISTS\(SELECT 1 FROM DeviceCall WHERE id = \? AND idempotencyKey <> \?\) THEN \? ELSE \? END/);
    assert.match(store, /export async function reusedIdAlias/);
  });
  it('recording uploads resolve the newest row for a phone id', () => {
    assert.match(android, /getPhoneCall\(c\.env\.DB, c\.req\.param\('callId'\)\)/);
    assert.doesNotMatch(android, /\bgetCall\(/);
  });
  it('live state is written before the calls, and one bad call never fails the batch', () => {
    assert.ok(sync.indexOf('await writeLiveState(') < sync.indexOf('await syncCalls('), 'live state must come first');
    assert.match(sync, /try \{\s*if \(await syncOneCall\(/);
  });
  it('apps before 1.2.7 resolve the live lead by name through the agent queue', () => {
    assert.match(read(join(SRC, 'customer-calls.ts')), /queueLeadByName\(db, telecallerId, name\)/);
  });
  it('the live board names the client while the agent works a lead', () => {
    const board = read(join(FRONTEND_SRC, 'components', 'telecalling', 'auto-dialer', 'LiveBoard.tsx'));
    assert.match(board, /ON_LEAD\.has\(r\.liveState\)/);
    assert.match(read(join(SRC, 'report.ts')), /liveClient: String\(d\.liveClient/);
  });
});

// ── 2026-12-05: a backlog sync must never starve the queue pull ──────────────
// A reinstall re-reads the day's call log (100+ calls); one-by-one writes took
// ~0.35 s a call, the phone's 30 s read timeout fired, nothing was acked, the
// queue was never pulled ("Waiting for leads" + "No connection") and the same
// backlog was resent forever.
describe('dialer sync drains a backlog without starving the queue', () => {
  const sync = read(join(SRC, 'sync.ts'));
  const runner = read(join(APP, 'remote', 'SyncRunner.kt'));
  const api = read(join(APP, 'remote', 'Api.kt'));
  it('call-log calls land in bulk, with a per-call fallback', () => {
    assert.match(sync, /syncPhoneLogCalls\(db, batch\.filter\(isPlainPhoneCall\)/);
    assert.match(sync, /if \(bulked && isPlainPhoneCall\(raw\)\) continue;/);
  });
  it('the per-call path stops at the time budget, well inside the phone timeout', () => {
    assert.match(sync, /Date\.now\(\) - started > SYNC_BUDGET_MS\) break/);
    const budget = Number(sync.match(/SYNC_BUDGET_MS = ([\d_]+)/)[1].replace(/_/g, ''));
    assert.ok(budget <= 15_000, 'budget must stay well under 30 s');
  });
  it('the phone runs each sync step on its own; leads are pulled before recordings', () => {
    assert.match(runner, /step \{ pullQueue\(api, dao\) \}/);
    assert.ok(runner.indexOf('step { pullQueue(') < runner.indexOf('step { uploadRecordings('));
    assert.match(api, /dialer\/sync", body, readMs = 60_000\)/);
  });
});

const match = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'agent-match.ts')));
describe('live call account opens for every paired agent, on every page', () => {
  const selfRoster = read(join(BACKEND_DIR, 'src', 'modules', 'telecalling', 'self-roster.ts'));
  const live = read(join(FRONTEND_SRC, 'components', 'telecalling', 'auto-dialer', 'LiveCallAccount.tsx'));
  it('a login that signs in with the seat loginEmail resolves to that seat', () => {
    const seats = [{ id: 'm1', name: 'Anand Sharma', email: 'owner@x.com', loginEmail: 'sales.teamlead1.01@x.com', salesType: 'team_lead' }];
    assert.equal(match.pickCreatorRow(seats, 'sales.teamlead1.01@x.com', 'Rajiv Kapoor'), 'm1');
  });
  it('a roster email holding a comma list resolves', () => {
    const rows = [{ id: 't2', name: 'Samarjeet Kaur', email: 'sales.region.1.02@x.com, sieve@x.com' }];
    assert.equal(match.pickCreatorRow(rows, 'sales.region.1.02@x.com', 'Neha Verma'), 't2');
  });
  it('self-roster falls back to the roster + HR sales seats after the strict match', () => {
    assert.ok(selfRoster.indexOf('resolveRosterMatch(') < selfRoster.indexOf('pickCreatorRow(tcs'));
    assert.match(selfRoster, /m\.salesType/);
  });
  it('the app-shell probe never listens to every live event and retries a failed first answer', () => {
    assert.match(live, /events: agent \? DIALER_EVENTS : \[\]/);
    assert.match(live, /setTimeout\(q\.refresh, 30_000\)/);
    assert.equal((live.match(/useLiveQuery\(/g) ?? []).length, 1, 'one query, not probe + second fetch');
  });
});