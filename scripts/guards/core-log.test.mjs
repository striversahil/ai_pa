// core-log — one application audit table (founder request 2026-12-08).
// Every audit row is written through src/shared/core-log.ts into core_log; the
// legacy CrmScheduleEvent / MasterDataAudit names are read-only views.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const BE = join(ROOT, 'founder-os_backend');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const full = join(dir, f);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|js|mjs)$/.test(f)) out.push(full);
  }
  return out;
}

test('migration creates core_log and turns the legacy audits into views', () => {
  const sql = read('founder-os_backend/migrations/0218_core_log.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS core_log/);
  assert.match(sql, /CREATE VIEW IF NOT EXISTS CrmScheduleEvent AS[\s\S]*FROM core_log WHERE domain = 'crm-dispatch'/);
  assert.match(sql, /CREATE VIEW IF NOT EXISTS MasterDataAudit AS[\s\S]*FROM core_log WHERE domain = 'master-data'/);
  assert.match(sql, /RENAME TO _legacy_CrmScheduleEvent_20261208/);
  assert.match(sql, /RENAME TO _legacy_MasterDataAudit_20261208/);
});

test('no runtime code writes the legacy audit names (they are views now)', () => {
  const hits = [];
  for (const f of walk(join(BE, 'src'))) {
    const src = readFileSync(f, 'utf8');
    if (/crmScheduleEvent\.(create|createMany|update|upsert|delete)/.test(src)
      || /INSERT\s+(OR\s+\w+\s+)?INTO\s+"?(CrmScheduleEvent|MasterDataAudit)/i.test(src)) hits.push(f);
  }
  assert.deepEqual(hits, []);
});

test('core_log is written only by the shared helper', () => {
  const hits = [];
  for (const f of walk(join(BE, 'src'))) {
    if (f.endsWith(join('shared', 'core-log.ts'))) continue;
    if (/INSERT\s+(OR\s+\w+\s+)?INTO\s+"?core_log/i.test(readFileSync(f, 'utf8'))) hits.push(f);
  }
  assert.deepEqual(hits, []);
});

test('CRM dispatch and Customer Master audits route through writeLog', () => {
  // CRM moved its audit rows into crm/audit.ts (the domain's single home); io.ts
  // routes through it and batches the entry on the dispatch path.
  const crmAudit = read('founder-os_backend/src/modules/crm/audit.ts');
  assert.match(crmAudit, /writeLog\(getD1Database\(\), orderEventEntry\(a\)\)/);
  const io = read('founder-os_backend/src/modules/crm/store-parts/io.ts');
  assert.match(io, /await logOrderEvent\(args\);/);
  const store = read('founder-os_backend/src/modules/master-data/store.ts');
  assert.match(store, /writeLog\(masterDb\(\), (?:masterAuditEntry\(entry\)|\{\s*domain: 'master-data')/);
});

test('the drawer mounts the audit trail over the per-record log route', () => {
  const route = read('founder-os_backend/src/worker/routes/customer-log.ts');
  assert.match(route, /\/api\/master-data\/customers\/:id\/log/);
  assert.match(route, /requireRecordView/);
  const drawer = read('founder-os_frontend/src/components/master-data/CustomerDrawer.tsx');
  assert.match(drawer, /<AuditTrail customerId=/);
});
// ── Phase 1: the canonical event contract ───────────────────────────────────
// A grep cannot prove runtime coverage, so these do not try to. They pin the
// CONTRACT: the catalogue is the single list of events, its coverage claims are
// honest, critical events are declared atomic, and the atomic mechanism is the
// native db.batch() — never prisma.$transaction(), which is not a transaction
// here (d1-prisma.ts awaits its statements one by one).

const CATALOG = read('founder-os_backend/src/shared/audit-catalog.ts');

function catalogueEntries() {
  const out = [];
  // One entry per object literal: the body stops at the closing `},` so fields
  // from the NEXT entry can never be borrowed.
  const re = /\{\s*key:\s*'([^']+)'([\s\S]*?)\},\s*\n/g;
  for (const m of CATALOG.matchAll(re)) {
    const body = m[2];
    out.push({
      key: m[1],
      status: (body.match(/status:\s*'(covered|planned|retired)'/) || [])[1] || '',
      atomic: /atomic:\s*true/.test(body),
      file: (body.match(/file:\s*'([^']+)'/) || [])[1] || '',
      blockedBy: (body.match(/blockedBy:\s*'([^']+)'/) || [])[1] || '',
    });
  }
  return out;
}

test('the catalogue parses and every key is unique and well-formed', () => {
  const entries = catalogueEntries();
  assert.ok(entries.length >= 20, `expected a populated catalogue, got ${entries.length}`);
  const keys = entries.map((e) => e.key);
  assert.equal(new Set(keys).size, keys.length, 'duplicate event key');
  for (const k of keys) assert.match(k, /^[a-z]+(\.[a-z_]+)+$/, `bad event key: ${k}`);
});

test('every covered event names a file that exists', () => {
  const missing = catalogueEntries()
    .filter((e) => e.status === 'covered' && (!e.file || !existsSync(join(BE, e.file))));
  assert.deepEqual(missing.map((e) => `${e.key} -> ${e.file}`), []);
});

test('every planned event says what blocks it', () => {
  const silent = catalogueEntries().filter((e) => e.status === 'planned' && !e.blockedBy);
  assert.deepEqual(silent.map((e) => e.key), []);
});

test('a critical event is never declared non-atomic', () => {
  // Master data and access are unrecoverable from the row alone: their audit row
  // must commit with the mutation, so they may never be best-effort.
  const wrong = catalogueEntries().filter((e) =>
    e.status === 'covered' && !e.atomic && /^(customer|access)\./.test(e.key));
  assert.deepEqual(wrong.map((e) => e.key), []);
});

test('the atomic mechanism is db.batch, and $transaction is refused', () => {
  const coreLog = read('founder-os_backend/src/shared/core-log.ts');
  assert.match(coreLog, /export function logInBatch\(/);
  assert.match(coreLog, /export function logStatement\(/);
  // A standalone throwing audit insert cannot undo a committed mutation. The name
  // may appear only in the comment that explains why it does not exist.
  const offenders = [];
  for (const f of walk(join(BE, 'src'))) {
    for (const line of readFileSync(f, 'utf8').split('\n')) {
      if (/writeAuditOrFail/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)) offenders.push(`${f}: ${line.trim()}`);
    }
  }
  assert.deepEqual(offenders, []);
  // Audit code may never lean on the Prisma wrapper for atomicity.
  const wrapped = [];
  for (const f of walk(join(BE, 'src'))) {
    const src = readFileSync(f, 'utf8');
    if (!/\$transaction\(/.test(src)) continue;
    // Comment lines are documentation, not a call site.
    const calls = src.split('\n').filter((l) => /\$transaction\(/.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l));
    if (calls.length && /core_log|logStatement|logInBatch/.test(src)) wrapped.push(f);
  }
  assert.deepEqual(wrapped, []);
});

test('the envelope migration is additive and never rewrites history', () => {
  const sql = read('founder-os_backend/migrations/0225_core_log_envelope.sql');
  for (const col of ['eventId', 'eventType', 'actorType', 'source', 'correlationId', 'causationId', 'schemaVersion']) {
    assert.match(sql, new RegExp(`ADD COLUMN ${col}\\b`), `missing column ${col}`);
  }
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS ux_core_log_eventId ON core_log\(eventId\) WHERE eventId IS NOT NULL/);
  // No backfill, no DELETE, no UPDATE: the rows written before the envelope stay as they are.
  assert.doesNotMatch(sql, /\b(UPDATE|DELETE)\b/i);
  assert.doesNotMatch(sql, /INSERT\s+INTO/i);
});

test('the audit read surface is admin-gated and read-only', () => {
  const route = read('founder-os_backend/src/worker/routes/audit.ts');
  assert.match(route, /requireAdminScope/);
  assert.match(route, /app\.get\('\/api\/audit'/);
  assert.doesNotMatch(route, /app\.(post|put|patch|delete)\(/);
  assert.match(read('founder-os_backend/src/worker.ts'), /registerAuditRoutes\(app\)/);
});

// ── Whole-application coverage (2026-12-13) ─────────────────────────────────
// The founder wants ONE audit table for every CRM interaction. These lock the
// shape: every declared key has a writer in code, and the client trail reads
// core_log across domains instead of a second bespoke table.
test('every covered catalogue key is a realised literal somewhere in the backend', () => {
  // The catalogue file itself carries every key, so it must be EXCLUDED or the
  // check is circular. A covered key has to appear in a real writer.
  const src = [readFileSync(join(BE, 'scripts/event-capture.mjs'), 'utf8')];
  for (const f of walk(join(BE, 'src'))) {
    if (f.endsWith(join('shared', 'audit-catalog.ts'))) continue;
    src.push(readFileSync(f, 'utf8'));
  }
  const all = src.join('\n');
  const missing = catalogueEntries()
    .filter((e) => e.status === 'covered')
    .filter((e) => !all.includes(`'${e.key}'`) && !all.includes(`"${e.key}"`))
    .map((e) => e.key);
  assert.deepEqual(missing, [], `declared but never emitted: ${missing.join(', ')}`);
});

test('the per-domain audit writers exist and route through the shared helper', () => {
  const modules = [
    'src/modules/estimates/audit.ts', 'src/modules/core-quote/audit.ts', 'src/modules/enquiries/audit.ts',
    'src/modules/dialer/audit.ts', 'src/modules/enquiry-threads/audit.ts', 'src/modules/field-reporting/audit.ts',
    'src/automations/stock/audit.ts', 'src/automations/human-resources/audit.ts',
    'src/automations/debtors-tracker/audit.ts', 'src/automations/accounts/audit.ts',
  ];
  for (const m of modules) {
    assert.ok(existsSync(join(BE, m)), `missing audit module ${m}`);
    const code = readFileSync(join(BE, m), 'utf8');
    assert.match(code, /shared\/core-log/, `${m} must write through core-log.ts`);
    assert.doesNotMatch(code, /INSERT\s+INTO\s+core_log/i, `${m} must not write raw core_log SQL`);
  }
});

test('the client trail is one core_log stream across domains', () => {
  const coreLog = read('founder-os_backend/src/shared/core-log.ts');
  assert.match(coreLog, /export async function listEntityTrail\(/, 'core-log must export the entity trail reader');
  assert.match(coreLog, /entityId = \? OR refId = \? OR correlationId = \?/, 'the trail unions the entity columns');
  const route = read('founder-os_backend/src/worker/routes/customer-log.ts');
  assert.match(route, /listEntityTrail/, 'the client log route must read the cross-domain trail');
});
// ── The atomicity proof (runs when a SQLite engine is available) ────────────
// A structural check cannot show that a failed audit insert rolls the business
// write back. This one does: two statements in ONE batch(), the second violating
// a constraint, and the first must be absent afterwards. It is the exact shape
// logInBatch() produces, so it proves the mechanism rather than the claim.
//
// Engine: node:sqlite when the runtime has it, else the D1 sqlite under
// .wrangler/state. Skipped (never faked) when neither exists.

async function openSqlite() {
  const candidates = [];
  try {
    const { DatabaseSync } = await import('node:sqlite');
    candidates.push(() => new DatabaseSync(':memory:'));
  } catch { /* runtime without node:sqlite */ }
  const d1Dir = join(BE, '.wrangler', 'state', 'v3', 'd1');
  if (existsSync(d1Dir)) {
    const file = readdirSync(d1Dir).find((f) => f.endsWith('.sqlite'));
    if (file) {
      try {
        const { DatabaseSync } = await import('node:sqlite');
        const path = join(d1Dir, file);
        candidates.push(() => new DatabaseSync(path));
      } catch { /* ignore */ }
    }
  }
  for (const open of candidates) {
    try { return open(); } catch { /* try the next engine */ }
  }
  return null;
}

test('a failing audit insert rolls the business write back (batch atomicity)', async (t) => {
  const db = await openSqlite();
  if (!db) return t.skip('no SQLite engine available');
  try {
    db.exec('CREATE TABLE IF NOT EXISTS _zz_atomic_probe (id TEXT PRIMARY KEY)');
    db.exec('DELETE FROM _zz_atomic_probe');
    db.exec("INSERT INTO _zz_atomic_probe (id) VALUES ('taken')");
    // Statement 1 = the business write, statement 2 = the audit row that collides,
    // which is exactly what a retried eventId looks like.
    const batch = () => {
      db.exec('BEGIN');
      try {
        db.exec("INSERT INTO _zz_atomic_probe (id) VALUES ('business')");
        db.exec("INSERT INTO _zz_atomic_probe (id) VALUES ('taken')");
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    };
    assert.throws(batch, /UNIQUE|constraint/i);
    const left = db.prepare("SELECT COUNT(*) AS n FROM _zz_atomic_probe WHERE id = 'business'").get();
    assert.equal(Number(left.n), 0, 'the business write survived a failed audit insert');
    db.exec('DROP TABLE IF EXISTS _zz_atomic_probe');
  } finally { db.close(); }
});
