// Guard: compact Quotes table, follow-up scheduling/priority, required next
// follow-up, and one-shot Auto Dialer call commands.
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile, bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const follow = await import(pathToFileURL(await bundleToFile(join(BACKEND_DIR, 'src/modules/core-quote/followup-pure.ts'))).href);
const feFollow = await import(pathToFileURL(await bundleToFile(join(FRONTEND_SRC, 'core-quote/followup.ts'), { alias: { '@': FRONTEND_SRC } })).href);

const worker = await import(pathToFileURL(await bundleWorkerToFile([
  ['queueQuoteCall', 'modules/dialer/call-command.ts'],
  ['pullCallCommand', 'modules/dialer/call-command.ts'],
  ['ackCallCommand', 'modules/dialer/call-command.ts'],
  ['addNote', 'modules/core-quote/service.ts'],
  ['getQuote', 'modules/core-quote/store.ts'],
  ['listQuotes', 'modules/core-quote/store.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
])).href);

const H = 3600_000;
const D = 24 * H;
let sql, db;
const TABLES = ['core_quote', 'core_quote_item', 'core_quote_comment', 'core_quote_so_link', 'Enquiry',
  'Estimate', 'EstimateDetail', 'core_customer', 'ClientTypeRule', 'ClientSegment', 'Setting', 'ClientLink', 'SalesRegion',
  'SalesOrganization', 'CrmSalesOrder', 'core_quote_attachment', 'QuoteAnalysis',
  'DeviceRegistration', 'DialerCallCommand', 'core_log'];

beforeEach(() => {
  ({ sql, db } = sqliteD1(TABLES));
  worker.initD1({ DB: db });
});

describe('follow-up state rules (pure)', () => {
  it('overdue / due today / scheduled from nextFollowUpAt, stale unattended otherwise', () => {
    const now = Date.parse('2026-12-29T08:00:00.000Z'); // 13:30 IST
    const earlier = new Date(now - H).toISOString();
    const laterToday = new Date(now + 2 * H).toISOString(); // 15:30 IST
    const nextWeek = new Date(now + 5 * D).toISOString();
    assert.equal(follow.computeFollowUpState({ nextFollowUpAt: earlier }, now), 'overdue');
    assert.equal(follow.computeFollowUpState({ nextFollowUpAt: laterToday }, now), 'due_today');
    assert.equal(follow.computeFollowUpState({ nextFollowUpAt: nextWeek }, now), 'scheduled');
    assert.equal(follow.computeFollowUpState({ hasNote: false }, now), 'no_update');
    assert.equal(follow.computeFollowUpState({ hasNote: true, latestNoteAt: new Date(now - 4 * D).toISOString() }, now), 'follow_up_due');
    assert.equal(follow.computeFollowUpState({ hasNote: true, latestNoteAt: new Date(now - H).toISOString() }, now), 'unscheduled');
    assert.equal(follow.isFollowUpDue('overdue'), true);
    assert.equal(follow.isFollowUpDue('due_today'), true);
    assert.equal(follow.isFollowUpDue('no_update'), true);
    assert.equal(follow.isFollowUpDue('scheduled'), false);
    assert.equal(feFollow.computeFollowUpState({ nextFollowUpAt: earlier }, now), 'overdue');
    assert.equal(feFollow.computeFollowUpState({ nextFollowUpAt: laterToday }, now), 'due_today');
    assert.equal(feFollow.computeFollowUpState({ hasNote: false }, now), 'no_update');
    assert.equal(feFollow.isFollowUpDue('follow_up_due'), true);
  });

  it('datetime-local conversions and quick presets produce future ISO timestamps', () => {
    const iso = feFollow.localInputToIso('2026-12-30T10:30');
    assert.ok(Number.isFinite(Date.parse(iso)));
    const preset = feFollow.followUpPresetInput(2, new Date('2026-12-29T05:00:00Z'));
    assert.match(preset, /^2026-12-3\dT10:00$/);
    assert.ok(feFollow.defaultFollowUpInput(new Date('2026-12-29T05:00:00Z')).endsWith('T10:00'));
  });
});

describe('quotes compact table + inline update wiring', () => {
  it('renders a permanent table for Sent with direct actions; other tabs status-only', () => {
    const board = fe('components', 'core-quote', 'QuotationBoard.tsx');
    const table = fe('components', 'core-quote', 'QuotationTable.tsx');
    assert.match(board, /<QuotationTable/);
    assert.match(board, /sent=\{tab === "sent" \|\| tab === "delegated"\}/);
    assert.match(board, /useQuoteRowActions/);
    assert.match(board, /useState\("priority"\)/);
    assert.match(fe("core-quote", "filters.ts"), /key: "priority", label: "Priority"/);
    assert.match(board, /Follow-up due/);
    assert.match(table, /Phone/);
    assert.match(table, /MessageSquare/);
    assert.match(table, /Update follow-up/);
    assert.match(table, /Next follow-up date &amp; time/);
    assert.match(table, /Tomorrow/);
    assert.match(table, /In 2 days/);
    assert.match(table, /Last update/);
    assert.match(table, /Comment quality/);
    assert.match(table, /Client \/ Quote/);
    assert.match(table, /sent \?/);
  });

  it('Sent updates require next follow-up in UI, API and backend', () => {
    const notes = fe('components', 'core-quote', 'QuoteNotes.tsx');
    const service = be('modules', 'core-quote', 'service.ts');
    const api = fe('core-quote', 'api.ts');
    assert.match(notes, /requireNextFollowUp/);
    assert.match(notes, /Next follow-up date and time is required/);
    assert.match(api, /addQuoteNote = \(id: string, text: string, nextFollowUpAt = ""\)/);
    assert.match(service, /Next follow-up date and time is required/);
    assert.match(service, /Next follow-up must be in the future/);
  });

  it('strip has four primary figures + expandable More analysis', () => {
    const strip = fe('components', 'core-quote', 'QuoteAnalysisStrip.tsx');
    assert.match(strip, /PRIMARY_FIELDS/);
    assert.match(strip, /MORE_FIELDS/);
    assert.match(strip, /Pipeline value/);
    assert.match(strip, /More analysis/);
    assert.match(strip, /setMoreOpen/);
  });
});

describe('priority sort + follow-up due filter (runtime D1)', () => {
  it('orders overdue, due-today, no-note, future scheduled and filters due quotes', async () => {
    const now = Date.now();
    const mk = (id, createdAt, total) => insertRow(sql, 'core_quote', {
      id, quoteNo: `EST-${id}`, clientName: `Client ${id}`, status: 'sent', total, region: 'R1', org: '', enquiryId: '',
      createdAt, updatedAt: createdAt, createdBy: 'Agent A',
    });
    const note = (id, nextFollowUpAt) => insertRow(sql, 'core_quote_comment', {
      id: `n-${id}`, quoteId: id, author: 'Agent A', text: 'update', kind: 'note', at: new Date(now - H).toISOString(), nextFollowUpAt,
    });
    mk('q1', new Date(now - 5 * D).toISOString(), 10000);
    note('q1', new Date(now - H).toISOString()); // overdue
    mk('q2', new Date(now - 4 * D).toISOString(), 20000);
    const laterToday = new Date(now + 60 * 60_000);
    if (new Date(laterToday).toISOString().slice(0, 10) !== new Date(now).toISOString().slice(0, 10)) laterToday.setTime(now + 1);
    note('q2', laterToday.toISOString()); // due today
    mk('q3', new Date(now - 3 * D).toISOString(), 30000);
    note('q3', new Date(now + 3 * D).toISOString()); // scheduled
    mk('q4', new Date(now - 2 * D).toISOString(), 40000); // no note
    const base = { status: ['sent'], region: '', org: '', segment: '' };
    const sorted = await worker.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, sort: 'priority' });
    assert.deepEqual(sorted.rows.map((r) => r.id), ['q1', 'q2', 'q4', 'q3']);
    assert.equal(sorted.facets.sentValue, 100000);
    const due = await worker.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { ...base, sort: 'priority', followUpDue: true });
    assert.deepEqual(due.rows.map((r) => r.id), ['q1', 'q2', 'q4']);
  });
});

describe('Auto Dialer one-shot call command (runtime D1)', () => {
  it('validates phone + paired device, replaces pending commands, delivers once and acks', async () => {
    insertRow(sql, 'core_quote', {
      id: 'q1', quoteNo: 'EST-1', clientName: 'Mill A', status: 'sent', total: 100,
      contactPhone: '+91 98765 43210', customerId: 'c1', enquiryId: '',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    insertRow(sql, 'core_customer', { id: 'c1', zohoCustomerId: 'z1', displayName: 'Mill A', companyName: 'Mill A' });
    await assert.rejects(() => worker.queueQuoteCall(db, 't1', 'q1'), /Pair your Auto Dialer phone first/);
    insertRow(sql, 'DeviceRegistration', {
      id: 'd1', telecallerId: 't1', tokenHash: 'hash1', deviceId: 'dev1', label: 'Field Phone', status: 'active',
      pairedBy: 'head', pairedByName: 'Head', appVersion: '1.2.9',
    });
    const out = await worker.queueQuoteCall(db, 't1', 'q1');
    assert.equal(out.device, 'Field Phone');
    assert.equal(out.command.quoteId, 'q1');
    assert.match(out.command.phone, /98765/);
    // A second request supersedes the first pending command for this agent.
    const second = await worker.queueQuoteCall(db, 't1', 'q1');
    const pulled = await worker.pullCallCommand(db, 't1');
    assert.equal(pulled.id, second.command.id);
    assert.equal(await worker.pullCallCommand(db, 't1'), null, 'delivered command is not re-dialed');
    assert.equal(await worker.ackCallCommand(db, 't1', pulled.id, true), true);
    const status = sql.prepare('SELECT status FROM DialerCallCommand WHERE id = ?').get(pulled.id).status;
    assert.equal(status, 'consumed');
  });

  it('addNote stores nextFollowUpAt and requires a future date for sent quotes', async () => {
    insertRow(sql, 'core_quote', {
      id: 'q1', quoteNo: 'EST-1', clientName: 'Mill A', status: 'sent', total: 100, contactPhone: '9876543210',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    await assert.rejects(() => worker.addNote(db, 'q1', 'called', 'Agent', ''), /Next follow-up date and time is required/);
    await assert.rejects(() => worker.addNote(db, 'q1', 'called', 'Agent', new Date(Date.now() - H).toISOString()), /future/);
    const future = new Date(Date.now() + 2 * D).toISOString();
    const r = await worker.addNote(db, 'q1', 'called, positive', 'Agent', future);
    assert.equal(r.comment.nextFollowUpAt, future);
    const detail = await worker.getQuote(db, 'q1');
    assert.ok(detail);
  });

  it('migration 0291 schedules + captures dialer command; Android polls command endpoints', () => {
    const mig = readFileSync(join(BACKEND_DIR, 'migrations', '0291_quote_followup_and_dialer_command.sql'), 'utf8');
    assert.match(mig, /ALTER TABLE core_quote_comment ADD COLUMN nextFollowUpAt/);
    assert.match(mig, /CREATE TABLE IF NOT EXISTS "DialerCallCommand"/);
    assert.match(mig, /fos_capture_DialerCallCommand_created/);
    const dialer = be('worker', 'routes', 'dialer.ts');
    assert.match(dialer, /app\.post\('\/api\/dialer\/call-now'/);
    assert.match(dialer, /app\.get\('\/api\/android\/dialer\/command'/);
    assert.match(dialer, /app\.post\('\/api\/android\/dialer\/command\/ack'/);
    const api = fe('core-quote', 'api.ts');
    assert.match(api, /\/api\/dialer\/call-now/);
    const sync = readFileSync(join(BACKEND_DIR, '..', 'android', 'Auto-Dialer', 'app', 'src', 'main', 'java', 'com', 'miniautodialer', 'app', 'remote', 'SyncRunner.kt'), 'utf8');
    assert.match(sync, /handleCallCommand/);
    assert.match(sync, /AutoDialer\.dialCommand/);
  });
});
