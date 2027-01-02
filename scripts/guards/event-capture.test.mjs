import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, bundleWorkerToFile } from './_bundle.mjs';
import { syncCapture, planCapture, schemaQuery, triggerQuery } from '../../founder-os_backend/scripts/event-capture.mjs';

const { enquiryTransitions, useReadTrace, logStatementIfRow, pilotPreview, listRecorded, eventDatabase, recordRead, readTarget, dispatchOps, enqueueUnmatched, readCaptureEnabled, withEventDatabase } = await import(await bundleWorkerToFile([
  ['enquiryTransitions','modules/enquiries/transitions.ts'], ['useReadTrace','shared/event-database.ts'],
  ['logStatementIfRow','shared/core-log.ts'], ['pilotPreview','modules/ops/pilot/preview.ts'],
  ['listRecorded', 'modules/ops/recorded.ts'], ['eventDatabase', 'shared/event-database.ts'],
  ['recordRead', 'worker/read-event.ts'], ['readTarget', 'shared/event-reads.ts'],
  ['dispatchOps', 'modules/ops/dispatch.ts'], ['enqueueUnmatched', 'modules/ops/queue.ts'],
  ['readCaptureEnabled', 'shared/event-database.ts'], ['withEventDatabase', 'shared/event-database.ts'],
]));

function fixture() {
  const sql = new DatabaseSync(':memory:');
  const migration = n => readFileSync(join(BACKEND_DIR, 'migrations', n), 'utf8');
  sql.exec(migration('0218_core_log.sql').split('-- CRM dispatch audit')[0]);
  sql.exec(migration('0225_core_log_envelope.sql'));
  sql.exec(migration('0286_sparse_event_indexes.sql'));
  sql.exec(`CREATE TABLE Enquiry(id TEXT PRIMARY KEY, note TEXT);
    CREATE TABLE Detail(id INTEGER PRIMARY KEY, parent TEXT REFERENCES Enquiry(id) ON DELETE CASCADE);
    CREATE TABLE Token(id TEXT PRIMARY KEY, token TEXT);
    CREATE TABLE hlp_log_delivery(id TEXT PRIMARY KEY);
    CREATE TABLE CacheGen(id TEXT PRIMARY KEY);`);
  const rows = q => sql.prepare(q).all();
  const apply = () => syncCapture(rows, s => sql.exec(s), false, () => {});
  apply();
  const prepare = (q, args = []) => ({
    bind: (...a) => prepare(q, a),
    first: async () => sql.prepare(q).get(...args),
    all: async () => ({ results: sql.prepare(q).all(...args) }),
    run: async () => {
      const before = rows('select total_changes() n')[0].n;
      const results = sql.prepare(q).all(...args);
      return { results, meta: { changes: rows('select total_changes() n')[0].n - before } };
    },
  });
  const db = eventDatabase({ prepare, async batch(stmts) {
    const output = [];
    sql.exec('BEGIN');
    try {
      for (const stmt of stmts) output.push(await stmt.run());
      sql.exec('COMMIT');
      return output;
    } catch (err) { sql.exec('ROLLBACK'); throw err; }
  } });
  return { sql, db, rows, apply, log: () => rows('SELECT rowid,* FROM core_log ORDER BY rowid') };
}

test('synthetic read capture can be switched off per environment', () => {
  const raw = { prepare() {}, async batch() { return []; } };
  assert.equal(readCaptureEnabled({}), true);
  assert.equal(readCaptureEnabled({ EVENT_READ_CAPTURE: 'on' }), true);
  assert.equal(readCaptureEnabled({ EVENT_READ_CAPTURE: 'off' }), false);
  assert.equal(withEventDatabase({ DB: raw, EVENT_READ_CAPTURE: 'off' }).DB, raw);
  const wrapped = withEventDatabase({ DB: raw, EVENT_READ_CAPTURE: 'on' });
  assert.notEqual(wrapped.DB, raw);
  assert.equal(typeof wrapped.DB.prepare, 'function');
});

test('raw writes, cascades and multiple rows are recorded in order without exposing data', () => {
  const { sql, log } = fixture();
  sql.exec(`INSERT INTO Enquiry VALUES('a','private'), ('b','private');
    INSERT INTO Detail VALUES(1,'a');
    UPDATE Enquiry SET note='changed' WHERE id='b';
    INSERT OR IGNORE INTO Enquiry VALUES('a','ignored');
    DELETE FROM Enquiry WHERE id='a';
    INSERT INTO Token VALUES('secret-id','secret-token');
    INSERT INTO CacheGen VALUES('c'); INSERT INTO hlp_log_delivery VALUES('d');`);
  assert.deepEqual(log().map(x => [x.entityType,x.eventType,x.entityId]), [
    ['Enquiry','database.created','a'], ['Enquiry','database.created','b'],
    ['Detail','database.created','row:1'], ['Enquiry','database.updated','b'],
    ['Detail','database.deleted','row:1'], ['Enquiry','database.deleted','a'],
    ['Token','database.created','row:1'],
  ]);
  assert.deepEqual(JSON.parse(log()[3].changesJson), { note: true });
  assert.doesNotMatch(JSON.stringify(log()), /private|secret|ignored/);
});

test('atomic rollback, no duplicates on reinstall, and newly migrated tables', async () => {
  const { sql, db, rows, apply, log } = fixture();
  await assert.rejects(db.batch([1,2].map(() => db.prepare("INSERT INTO Enquiry VALUES ('a',NULL)"))));
  assert.equal(log().length, 0);
  assert.equal(rows('SELECT * FROM Enquiry').length, 0);
  sql.exec('CREATE TABLE FutureModule(id INTEGER PRIMARY KEY)');
  assert.equal(planCapture(rows(schemaQuery), rows(triggerQuery)).changes.length, 3);
  apply(); apply();
  sql.exec('ALTER TABLE FutureModule ADD COLUMN state TEXT');
  apply();
  sql.exec('INSERT INTO FutureModule DEFAULT VALUES');
  assert.equal(log().length, 1);
  assert.equal(log()[0].entityType, 'FutureModule');
  assert.throws(() => planCapture(rows(schemaQuery), [{ ...rows(triggerQuery)[0], sql: 'drift' }]), /drift/);
  sql.exec("CREATE TRIGGER reject_log BEFORE INSERT ON core_log BEGIN SELECT RAISE(ABORT,'unavailable'); END");
  assert.throws(() => sql.exec("INSERT INTO Enquiry VALUES('b',NULL)"), /unavailable/);
  assert.equal(rows('SELECT * FROM Enquiry').length, 0);
});

test('D1 standalone counts exclude triggers, read batches keep their result positions', async () => {
  const { db, log } = fixture();
  assert.equal(eventDatabase(db), db);
  const add = db.prepare('INSERT OR IGNORE INTO Enquiry VALUES (?,?)');
  assert.equal((await add.bind('a','private').run()).meta.changes, 1);
  assert.equal((await add.bind('a','ignored').run()).meta.changes, 0);
  const one = db.prepare('SELECT * FROM Enquiry WHERE id=?').bind('a');
  assert.equal((await one.first()).id, 'a');
  const pair = await db.batch([one, db.prepare('SELECT * FROM Enquiry WHERE 0')]);
  assert.deepEqual(pair.map(x => x.results.length), [1,0]);
  assert.equal(log().filter(e => e.eventType === 'database.read').length, 3);
  assert.doesNotMatch(JSON.stringify(log()), /private|ignored|SELECT/);
  assert.equal(readTarget('SELECT COUNT(*) FROM core_log'), '');
  assert.equal(readTarget('SELECT * FROM hlp_log_delivery'), '');
  assert.equal(readTarget('SELECT * FROM hlp_log_coverage'), 'hlp_log_coverage');
  assert.equal(readTarget("SELECT 'literal with FROM secret'"), 'query');
});

test('recorded view includes legacy and unclassified rows and pins the page ceiling', async () => {
  const { sql, db, log } = fixture();
  sql.exec(`INSERT INTO core_log(id,domain,action,createdAt) VALUES ('older','sales','legacy-action','2026-01-01');
    INSERT INTO Enquiry VALUES('e1','private');`);
  const me = { user: { id: 'viewer' }, actingAs: { id: 'actual' } };
  await recordRead(db, '/api/ops/unclassified/recorded', me);
  await recordRead(db, '/api/enquiries/:id', me);
  const req = { page: 1, limit: 1, offset: 0, q: '' };
  const first = await listRecorded(db, req, 0, '');
  assert.equal(first.total, 3);
  assert.equal(first.triggers, 9);
  assert.equal(first.rows[0].actorId, 'actual');
  sql.exec("UPDATE Enquiry SET note='later'");
  const next = await listRecorded(db, { ...req, page: 2, offset: 1 }, first.head, '');
  assert.equal(next.rows[0].entityId, 'e1');
  assert.equal(next.total, 3);
  assert.equal((await listRecorded(db, { ...req, q: 'older' }, 0, 'business')).rows[0].eventType, 'legacy-action');
  const database = await listRecorded(db, req, 0, 'database');
  assert.equal(database.total, 2);
  assert.equal(database.rows[0].fields, 'note');
  assert.equal(log().length, 4);
  const dispatch = await dispatchOps({ DB: db }, log().slice(1));
  assert.equal(dispatch.skipped, 3);
  assert.equal(dispatch.errors + dispatch.tasks + dispatch.notified, 0);
  await assert.rejects(enqueueUnmatched({ DB: db }, { id: 'missing-queue' }), /could not be queued/);
});

test('all engine observations are declared and enforced by three transactional triggers', () => {
  const catalog = readFileSync(join(BACKEND_DIR, 'src/shared/audit-catalog.ts'), 'utf8');
  const { rows } = fixture();
  const defs = [...catalog.matchAll(/key: '(database\.\w+)'[^\n]*capture: 'trigger'/g)].map(m => m[1]);
  assert.deepEqual(defs.sort(), ['database.created', 'database.deleted', 'database.updated']);
  const triggers = rows(triggerQuery);
  for (const key of defs) assert.equal(triggers.filter(t => t.sql.includes("'" + key + "'")).length, 3);
});

test('cursor pages keep every observation across concurrent inserts and filtered searches', async () => {
  const { db, log, sql } = fixture();
  sql.exec("INSERT INTO Enquiry VALUES ('a','1'),('b','1'),('c','1')");
  await db.prepare('SELECT id FROM Enquiry').all();
  sql.exec("UPDATE Enquiry SET note='2'; DELETE FROM Enquiry");
  const before = log().reverse();
  const req = { page: 1, limit: 3, offset: 0, q: 'enquiry' };
  const first = await listRecorded(db, req, 0, 'database', true);
  sql.exec("INSERT INTO Enquiry VALUES ('new','3')");
  const seen = [...first.rows];
  let next = first.next;
  while (next) {
    const page = await listRecorded(db, req, next, 'database', true);
    assert.ok(!page.next || page.next < next);
    seen.push(...page.rows);
    next = page.next;
  }
  assert.deepEqual(seen.map(x => x.id), before.map(x => x.id));
  assert.equal((await listRecorded(db, req, first.head, 'database')).total, before.length);
  assert.equal((await listRecorded(db, req, 0, 'business', true)).rows.length, 0);
});

test('sparse migration preserves history, unique event keys and indexed entity lookups', () => {
  const { sql, rows, log } = fixture();
  sql.exec("INSERT INTO core_log(id,eventId,domain,action,createdAt) VALUES ('a','key','sales','created','2026-01-01')");
  sql.exec("INSERT INTO Enquiry VALUES ('a','1')");
  const before = log();
  sql.exec(readFileSync(join(BACKEND_DIR, 'migrations/0286_sparse_event_indexes.sql'), 'utf8'));
  assert.deepEqual(log(), before);
  assert.throws(() => sql.exec("INSERT INTO core_log(id,eventId,domain,action,createdAt) VALUES ('b','key','sales','created','2026-01-01')"), /UNIQUE/);
  const plan = rows("EXPLAIN QUERY PLAN SELECT * FROM core_log WHERE (entityId <> '' AND entityId = 'a' OR refId = 'a' OR correlationId = 'a') ORDER BY createdAt DESC LIMIT 50");
  for (const index of ['entity_only','ref','correlation']) assert.ok(plan.some(x => x.detail.includes('idx_core_log_' + index)));
});

test('revisions, procurement submission and quotes reflect distinct saved transitions', () => {
  const original = {items:[{lineId:'A',rates:[{vendor:'X',rate:12},{vendor:'Y',rate:14}]}]};
  const edit = {items:[{lineId:'A',rates:[{vendor:'Y',rate:14}]}]};
  assert.deepEqual(enquiryTransitions(original,edit),['enquiry.updated']);
  assert.deepEqual(enquiryTransitions(edit,original),['enquiry.updated','enquiry.rates_received']);
  assert.deepEqual(enquiryTransitions(original,{...original,sentRevisionAt:'now'}),['enquiry.updated','enquiry.reopened']);
  assert.deepEqual(enquiryTransitions(original,{...original,procurementSubmittedAt:'now'}),['enquiry.updated','enquiry.concluded']);
  assert.deepEqual(enquiryTransitions(original,original),['enquiry.updated']);
});

test('read trace reconciles individual statements including empty reads without observing the feed', async () => {
  const {db,log}=fixture();
  const trace={id:'pilot',issued:0,recorded:0,excluded:0,helpers:0};
  useReadTrace(()=>trace);
  try {
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM Enquiry').first('n'),0);
    await db.batch([db.prepare('SELECT * FROM Enquiry'),db.prepare('SELECT * FROM core_log')]);
    assert.deepEqual(log().map(r=>r.id),['read_pilot_1','read_pilot_2']);
    assert.deepEqual([trace.issued,trace.recorded,trace.excluded],[2,2,1]);
  } finally { useReadTrace(()=>undefined); }
});

test('a stale enquiry version cannot emit an event and a failed mutation rolls back the audit',async()=>{
  const {db,sql,log}=fixture();
  sql.exec("ALTER TABLE Enquiry ADD COLUMN updatedAt TEXT; ALTER TABLE Enquiry ADD COLUMN unqualifiedAt TEXT DEFAULT ''; INSERT INTO Enquiry(id,updatedAt) VALUES('e','v2')");
  const audit=version=>logStatementIfRow(db,{domain:'enquiry',entityType:'enquiry',entityId:'e',eventType:'enquiry.updated',action:'updated',changes:{version:'v3',addedUnquoted:1}},{table:'Enquiry',id:'e',liveEnquiry:{version}});
  const write=version=>db.prepare("UPDATE Enquiry SET updatedAt='v3' WHERE id='e' AND updatedAt=?").bind(version);
  await db.batch([audit('v1'),write('v1')]);
  await assert.rejects(db.batch([audit('v2'),db.prepare("INSERT INTO Enquiry(id) VALUES('e')")]));
  assert.equal(log().length,1);
  await db.batch([audit('v2'),write('v2')]);
  assert.equal(log().filter(r=>r.domain==='enquiry').length,1);
  await assert.rejects(pilotPreview(db,{eventType:'database.read',conditions:[]}));
});
