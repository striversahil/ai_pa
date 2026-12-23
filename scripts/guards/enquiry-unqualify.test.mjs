// enquiry-unqualify — deleting an enquiry never destroys it (founder 2026-12-23).
//
// Runs the real unqualify module, the real D1 store and the real capture registry
// against SQLite: the row, its comments and its quotation survive, the enquiry
// leaves every list and search, and Quick Capture shows it Unqualified with the
// saved remark. Also fails the build if a hard delete ever comes back.
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { BACKEND_DIR, FRONTEND_SRC, bundleWorkerToFile } from './_bundle.mjs';

const SRC = join(BACKEND_DIR, 'src');
const m = await import(pathToFileURL(await bundleWorkerToFile([
  ['unqualifyEnquiry, checkRemark, withUnqualifiedStage, withUnqualifiedCounts', 'modules/enquiries/unqualify.ts'],
  ['D1EnquiryStore', 'modules/enquiries/store-parts/io.ts'],
  ['listCaptureLeads, captureCounts', 'modules/core/leads.ts'],
  ['LEAD_COLS', 'modules/core/lead-capture.ts'],
  ['listInbox, countOpenByEnquiry, readItemName', 'modules/enquiry-threads/store.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
])).href);

/** D1's prepare/bind/first/all/run/batch over node:sqlite (batch = one transaction). */
function d1(sql) {
  const prepare = (q, args = []) => ({
    bind: (...a) => prepare(q, a),
    async first() { return sql.prepare(q).get(...args) ?? null; },
    async all() { return { results: sql.prepare(q).all(...args) }; },
    async run() { const r = sql.prepare(q).run(...args); return { meta: { changes: Number(r.changes) } }; },
  });
  return {
    prepare: (q) => prepare(q),
    async batch(stmts) {
      sql.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(await s.run()); sql.exec('COMMIT'); return out; }
      catch (e) { sql.exec('ROLLBACK'); throw e; }
    },
  };
}

const ENQ = ['estNumber', 'organizationId', 'source', 'enquiryNumber', 'sourceLead', 'location', 'clientCompany', 'contactName', 'contactEmail',
  'contactPhone', 'title', 'description', 'priority', 'status', 'rateStatus', 'procurementSubmittedAt', 'sentRevisionAt', 'assignedAgentId',
  'fieldStaffId', 'loggedByAgentId', 'createdAt', 'updatedAt', 'imageUrls', 'activities', 'additionalRequirements', 'items', 'searchText'];
const LOG = ['domain', 'entityType', 'entityId', 'refId', 'refLabel', 'action', 'actorId', 'actorName', 'note', 'fromValue', 'toValue', 'qty',
  'day', 'changesJson', 'createdAt', 'eventId', 'eventType', 'actorType', 'source', 'correlationId', 'causationId', 'schemaVersion'];
const text = (cols) => cols.map((c) => `"${c}" TEXT DEFAULT ''`).join(', ');

let sql, db, store;
function seed(id, over = {}) {
  const row = { estNumber: '', enquiryNumber: `Enquiry ${id}`, clientCompany: 'Acme', contactPhone: '9000000000', title: 'Belt', status: 'new',
    rateStatus: 'rate_pending', createdAt: '2026-12-20T05:00:00.000Z', updatedAt: '2026-12-20T05:00:00.000Z', items: '[{"name":"Belt"}]', searchText: 'acme belt', ...over };
  const cols = Object.keys(row);
  sql.prepare(`INSERT INTO Enquiry (id, dailyNo, ${cols.join(',')}) VALUES (?, 1, ${cols.map(() => '?').join(',')})`).run(id, ...Object.values(row));
}
function capture(id, enquiryId) {
  sql.prepare(`INSERT INTO core_lead (id, enquiryId, stage, status, outcome, occurredAt) VALUES (?, ?, 'qualified', 'qualified', 'open', '2026-12-20')`).run(id, enquiryId);
}

before(() => {
  sql = new DatabaseSync(':memory:');
  sql.exec(`CREATE TABLE "Enquiry" (id TEXT PRIMARY KEY, dailyNo INTEGER, ${text(ENQ)});
    CREATE TABLE "EnquiryComment" (id TEXT, enquiryId TEXT, agentId TEXT, content TEXT, createdAt TEXT, parentId TEXT, imageUrl TEXT, visibility TEXT);
    CREATE TABLE "EnquiryThread" (id TEXT, enquiryId TEXT, status TEXT, channel TEXT, category TEXT, openedBy TEXT, createdAt TEXT, updatedAt TEXT);
    CREATE TABLE "Setting" (key TEXT PRIMARY KEY, value TEXT, updatedAt TEXT);
    CREATE TABLE core_log (id TEXT PRIMARY KEY, ${text(LOG)});
    CREATE TABLE core_lead (id TEXT PRIMARY KEY, ${text([...new Set([...m.LEAD_COLS, 'enquiryId', 'stage', 'rawText', 'leadNo', 'dedupKey', 'createdAt', 'updatedAt'])].filter((c) => c !== 'id'))});`);
  sql.exec(readFileSync(join(BACKEND_DIR, 'migrations', '0274_enquiry_unqualified.sql'), 'utf8'));
  db = d1(sql);
  m.initD1({ DB: db });
  store = new m.D1EnquiryStore(db);
  seed('keep'); capture('lead-keep', 'keep');
  seed('gone'); capture('lead-gone', 'gone');
  seed('no-capture');
  seed('quoted', { rateStatus: 'sent' }); capture('lead-quoted', 'quoted');
  sql.exec(`INSERT INTO EnquiryComment (id, enquiryId, content, createdAt) VALUES ('c1', 'gone', 'hello', '2026-12-20');
    INSERT INTO EnquiryThread VALUES ('t1', 'gone', 'open', 'sales', '', 'sales', 'x', 'x'), ('t2', 'keep', 'open', 'sales', '', 'sales', 'x', 'x');`);
});

const REMARK = 'Duplicate of enquiry No 4';
const count = (q, ...a) => Number(sql.prepare(q).get(...a).n);

describe('deleting an enquiry', () => {
  it('needs a real remark and changes nothing without one', async () => {
    for (const bad of [undefined, '', '   ', 'short', '..........', 'aaaaaaaaaa', '12345678']) {
      const r = await m.unqualifyEnquiry(db, 'gone', bad, 'Asha');
      assert.equal(r.status, 400, `"${bad}" must be refused`);
    }
    assert.ok(await store.getEnquiry('gone'));
    assert.equal(count(`SELECT COUNT(*) n FROM core_log WHERE eventType = 'enquiry.deleted'`), 0);
  });

  it('a Hindi remark is valid', () => {
    assert.equal(m.checkRemark('ग्राहक ने मना कर दिया').error, undefined);
  });

  it('keeps the enquiry and its comments, and saves who and why', async () => {
    assert.deepEqual(await m.unqualifyEnquiry(db, 'gone', `  ${REMARK} `, 'Asha'), { status: 200, changed: true });
    const row = sql.prepare('SELECT * FROM Enquiry WHERE id = ?').get('gone');
    assert.equal(row.unqualifiedRemark, REMARK);
    assert.equal(row.unqualifiedBy, 'Asha');
    assert.ok(row.unqualifiedAt);
    assert.equal(row.items, '[{"name":"Belt"}]');
    assert.equal(count(`SELECT COUNT(*) n FROM EnquiryComment WHERE enquiryId = 'gone'`), 1);
    const log = sql.prepare(`SELECT * FROM core_log WHERE eventType = 'enquiry.deleted'`).all();
    assert.equal(log.length, 1);
    assert.equal(log[0].note, REMARK);
    assert.equal(log[0].actorName, 'Asha');
  });

  it('is idempotent: a second delete keeps the first remark and logs nothing new', async () => {
    assert.deepEqual(await m.unqualifyEnquiry(db, 'gone', 'Another reason entirely', 'Ravi'), { status: 200, changed: false });
    assert.equal(sql.prepare(`SELECT unqualifiedRemark r FROM Enquiry WHERE id = 'gone'`).get().r, REMARK);
    assert.equal(count(`SELECT COUNT(*) n FROM core_log WHERE eventType = 'enquiry.deleted'`), 1);
  });

  it('an unknown enquiry is 404', async () => {
    assert.equal((await m.unqualifyEnquiry(db, 'nope', REMARK, 'Asha')).status, 404);
  });

  it('leaves every list, queue and search; the others stay', async () => {
    const ids = (rows) => rows.map((r) => r.id).sort();
    const live = ['keep', 'no-capture', 'quoted'];
    assert.deepEqual(ids(await store.listEnquiries()), live);
    const q = await store.listSalesQueue();
    assert.deepEqual(ids([...q.pending, ...q.quoted]), live);
    const paged = await store.listEnquiriesPaged(0, 50);
    assert.deepEqual([ids(paged.rows), paged.total], [live, 3]);
    assert.deepEqual(ids((await store.listEnquiriesCursor(null, 50)).rows), live);
    assert.deepEqual(ids((await store.listEnquiriesCursor({ createdAt: '2027-01-01', id: 'z' }, 50)).rows), live);
    assert.deepEqual(ids((await store.searchEnquiries('acme', 50)).rows), live);
    // "1" matches dailyNo through the OR branch: it must not leak the deleted row.
    assert.deepEqual(ids((await store.searchEnquiries('1', 50)).rows), live);
  });

  it('a stale tab cannot reopen or overwrite it', async () => {
    assert.equal(await store.getEnquiry('gone'), null);
    assert.equal(await store.updateEnquiry('gone', { title: 'changed' }), null);
    assert.equal(sql.prepare(`SELECT title t FROM Enquiry WHERE id = 'gone'`).get().t, 'Belt');
  });

  it('its open queries leave the inbox and badges', async () => {
    assert.deepEqual((await m.listInbox(db, 'management', 'open')).map((t) => t.id), ['t2']);
    assert.deepEqual((await m.countOpenByEnquiry(db, 'management')).map((t) => t.enquiryId), ['keep']);
    assert.equal((await m.readItemName(db, 'gone', 0)).exists, false);
  });

  it('Quick Capture shows it Unqualified with the remark, and the counts agree', async () => {
    const rows = await m.withUnqualifiedStage(db, await m.listCaptureLeads(db, { stage: 'all' }));
    const gone = rows.find((r) => r.enquiryId === 'gone');
    assert.deepEqual([gone.stage, gone.reasonDetail, gone.unqualifiedBy, gone.outcome], ['unqualified', REMARK, 'Asha', 'dropped']);
    assert.equal(rows.find((r) => r.enquiryId === 'keep').stage, 'qualified');
    const counts = await m.withUnqualifiedCounts(db, await m.captureCounts(db));
    for (const stage of ['qualified', 'unqualified']) {
      assert.equal(counts[stage], rows.filter((r) => r.stage === stage).length, stage);
    }
  });

  it('an enquiry with no Quick Capture gets one first', async () => {
    assert.equal((await m.unqualifyEnquiry(db, 'no-capture', REMARK, 'Asha')).status, 200);
    const rows = await m.withUnqualifiedStage(db, await m.listCaptureLeads(db, { stage: 'all' }));
    assert.equal(rows.find((r) => r.enquiryId === 'no-capture').stage, 'unqualified');
  });

  it('hides nothing when the audit row cannot be written', async () => {
    sql.exec('ALTER TABLE core_log RENAME TO core_log_off');
    await assert.rejects(m.unqualifyEnquiry(db, 'quoted', REMARK, 'Asha'));
    sql.exec('ALTER TABLE core_log_off RENAME TO core_log');
    assert.ok(await store.getEnquiry('quoted'), 'the enquiry must still be visible');
    assert.equal((await m.unqualifyEnquiry(db, 'quoted', REMARK, 'Asha')).status, 200, 'and a retry must finish it');
  });
});

describe('no hard delete', () => {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);

  it('no backend code deletes an Enquiry row', () => {
    const bad = walk(SRC).filter((f) => {
      const s = readFileSync(f, 'utf8');
      return /DELETE\s+FROM\s+"?Enquiry"?(?!\w)/i.test(s) || /\.enquiry\.delete(Many)?\(/.test(s);
    });
    assert.deepEqual(bad, []);
  });

  it('the delete dialog sends the remark', () => {
    const fe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');
    assert.match(fe('components/EnquiryDetail.tsx'), /<DeleteEnquiryDialog/);
    assert.match(fe('hooks/useEnquiryData.ts'), /persist\('DELETE', `\/api\/enquiries\/\$\{id\}`, \{ remark \}\)/);
  });
});
