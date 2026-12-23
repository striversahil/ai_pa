// Guard: a save re-reads only the enquiry it touched, and the refreshed lists
// are identical to a full rebuild (mig 0275, modules/enquiries/queues-cache.ts).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile, bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const read = (f) => readFileSync(join(BACKEND_DIR, f), 'utf8');
const mod = await import(await bundleWorkerToFile([
  ['getManagementQueues', 'modules/enquiries/queues-cache.ts'],
  ['createEnquiryStore', 'modules/enquiries/store.ts'],
  ['initCache, cacheDel', 'shared/cache.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
]));
const AT = (n) => new Date(Date.UTC(2026, 11, 1) + n * 3600e3).toISOString();

function setup(count = 30) {
  const d1 = sqliteD1(['Enquiry', 'core_quote', 'Estimate', 'EnquiryDataRev', 'EnquiryRowRev', 'CacheGen', 'core_customer', 'DeviceCall', 'Setting']);
  for (const f of ['0251_enquiry_data_revision.sql', '0275_enquiry_row_revision_and_read_indexes.sql']) d1.sql.exec(read(`migrations/${f}`));
  for (let i = 0; i < count; i++) {
    insertRow(d1.sql, 'Enquiry', {
      id: `e${i}`, createdAt: AT(i), updatedAt: AT(i), unqualifiedAt: '', status: '', sentRevisionAt: '', procurementSubmittedAt: '',
      rateStatus: i % 3 ? 'sent' : 'rates_received', items: JSON.stringify([{ name: 'A', qty: '1', rates: [{ vendor: 'V', rate: 5 }] }]),
    });
  }
  const sqls = [];
  const db = { ...d1.db, prepare: (q) => { sqls.push(q); return d1.db.prepare(q); } };
  mod.initCache({ DB: db });
  mod.initD1({ DB: db });
  return { ...d1, db, sqls, store: mod.createEnquiryStore({ DB: db }) };
}
const FULL = /SELECT \* FROM Enquiry WHERE unqualifiedAt = '' ORDER BY createdAt DESC/;
const lists = (q) => Object.fromEntries(Object.entries(q).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.map((e) => e.id)]));

describe('queue refresh', () => {
  it('matches a full rebuild after edits, a new enquiry, a deletion and a hard delete', async () => {
    const { sql, sqls, store } = setup();
    await mod.cacheDel('enquiries:queues:v6');
    const first = await mod.getManagementQueues(store);
    assert.equal(first.active.length, 10);
    sqls.length = 0;
    sql.exec(`UPDATE Enquiry SET rateStatus = 'sent', updatedAt = '${AT(99)}' WHERE id = 'e0'`);
    sql.exec(`UPDATE Enquiry SET unqualifiedAt = '${AT(99)}' WHERE id = 'e3'`);
    sql.exec(`DELETE FROM Enquiry WHERE id = 'e6'`);
    insertRow(sql, 'Enquiry', { id: 'new', createdAt: AT(200), updatedAt: AT(200), unqualifiedAt: '', status: '', sentRevisionAt: '', procurementSubmittedAt: '', rateStatus: '', items: '[]' });
    const refreshed = lists(await mod.getManagementQueues(store));
    assert.equal(sqls.filter((q) => FULL.test(q)).length, 0, 'the table is not re-read');
    assert.equal(refreshed.empty[0], 'new');
    assert.ok(!refreshed.active.some((id) => ['e0', 'e3', 'e6'].includes(id)));
    await mod.cacheDel('enquiries:queues:v6');
    assert.deepEqual(refreshed, lists(await mod.getManagementQueues(store)), 'same as a full rebuild');
    assert.equal(sqls.filter((q) => FULL.test(q)).length, 1);
  });

  it('nothing changed = nothing read but the counter', async () => {
    const { sqls, store } = setup(6);
    await mod.cacheDel('enquiries:queues:v6');
    await mod.getManagementQueues(store);
    sqls.length = 0;
    await mod.getManagementQueues(store);
    assert.deepEqual(sqls.filter((q) => /FROM Enquiry\b|core_quote|EnquiryRowRev/.test(q)), []);
  });

  it('a quotation being declined counts as a change of its enquiry', () => {
    const { sql } = setup(3);
    insertRow(sql, 'core_quote', { id: 'q1', quoteNo: 'Q1', enquiryId: 'e1', status: 'sent' });
    const rev = () => sql.prepare(`SELECT rev FROM EnquiryRowRev WHERE enquiryId = 'e1'`).get().rev;
    const before = rev();
    sql.exec(`UPDATE core_quote SET status = 'declined' WHERE id = 'q1'`);
    assert.ok(rev() > before);
    assert.equal(rev(), sql.prepare('SELECT rev FROM EnquiryDataRev').get().rev);
  });
});

describe('read indexes', () => {
  const { sql } = setup(1);
  const plan = (q) => sql.prepare(`EXPLAIN QUERY PLAN ${q}`).all().map((r) => r.detail).join(' | ');
  it('the queries the code runs use them', () => {
    const quoted = read('src/modules/enquiries/store-parts/io.ts').match(/AND (TRIM\(COALESCE\(sentRevisionAt, ''\)\) = '' AND rateStatus = 'sent' ORDER BY updatedAt DESC, id DESC LIMIT) \?/)[1];
    assert.match(plan(`SELECT * FROM Enquiry WHERE ${quoted} 100`), /idx_enquiry_ratestatus_updated/);
    assert.doesNotMatch(plan(`SELECT * FROM Enquiry WHERE ${quoted} 100`), /TEMP B-TREE/);
    const mp3 = read('src/modules/device-calls/mp3.ts').match(/`(SELECT id, recordingKey[\s\S]*?LIMIT) \?`/)[1];
    assert.match(plan(`${mp3} 20`), /idx_device_call_mp3_pending/);
    const name = read('src/modules/sales-regions/region-sync.ts').match(/AND (LOWER\(TRIM\(COALESCE\(NULLIF[^`]*?\)\)) = LOWER/)[1];
    assert.match(plan(`SELECT id FROM core_customer WHERE status <> 'DELETED' AND ${name} = LOWER(TRIM('x')) LIMIT 4`), /idx_core_customer_match_name/);
    const base = read('src/modules/master-data/type-bases.ts').match(/`(SELECT customerTypeBase AS base[^`]*)`/)[1];
    assert.match(plan(base), /COVERING INDEX idx_core_customer_typebase_status/);
  });
});

describe('one team leaderboard, narrowed per person', async () => {
  const { scopeBoard } = await import(bundleToFile(join(BACKEND_DIR, 'src/automations/telecalling/service-parts/board-scope.ts')));
  const row = (region, risk = 'red', total = 5) => ({ region, risk, total });
  const board = {
    meta: { day: 'd' }, regions: ['all'], unmapped: { count: 3 }, risk: 'x', recent: [],
    _scope: { risk: [row('North'), row('South', 'ok'), row('')], recent: [{ region: 'North' }, { region: 'South' }], staff: { a: { name: 'A', region: 'North', regions: ['North'], tlLevel: null }, b: { name: 'B', region: '', regions: [], tlLevel: null } } },
  };
  it('managers see everything; staff see their own regions; nobody sees the raw lists', () => {
    const boss = scopeBoard(board, '');
    assert.equal(boss.meta.canManage, true); assert.equal(boss.risk.counts.open, 3); assert.deepEqual(boss.unmapped, { count: 3 });
    const a = scopeBoard(board, 'a');
    assert.equal(a.meta.canManage, false); assert.equal(a.meta.viewer.name, 'A');
    assert.deepEqual(a.risk.atRisk, [row('North')]); assert.deepEqual(a.recent, [{ region: 'North' }]);
    for (const who of ['b', 'unknown']) { const v = scopeBoard(board, who); assert.deepEqual(v.recent, []); assert.equal(v.risk.counts.open, 1); assert.equal('unmapped' in v, false); }
    for (const who of ['', 'a', 'unknown']) assert.equal('_scope' in scopeBoard(board, who), false);
    assert.ok(board._scope, 'the cached copy is not modified');
  });
  it('the only way out of the board cache is scopeBoard', () => {
    const src = read('src/automations/telecalling/service-parts/io.ts');
    assert.match(src, /const base = scopeBoard\(baseRes\.value, selfAgentId\);/);
    assert.equal((src.match(/baseRes\.value/g) ?? []).length, 1);
  });
});

