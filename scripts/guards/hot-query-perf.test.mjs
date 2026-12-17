// Guard: the 2026-12-17 slowness fixes stay in place (D1 runs one query at a
// time, so one heavy scan delays every screen):
//   1. Legacy inline photos move out of Enquiry rows into EnquiryFile, and a
//      concurrent save always wins over the move.
//   2. The hot lookups keep their indexes (mig 0253).
//   3. The auth role-table check runs once per isolate, not per auth read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const read = (p) => readFileSync(join(BACKEND_DIR, p), 'utf8');
const mod = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'media-externalize.ts')));

const PNG = 'data:image/png;base64,' + Buffer.from('fake-png-bytes').toString('base64');

/** Minimal D1 double: one Enquiry row, records EnquiryFile inserts/deletes. */
function fakeDb(row, { conflict = false } = {}) {
  const files = new Map();
  const updates = [];
  const settings = new Map();
  return {
    files, updates, settings,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind: (...a) => { args = a; return stmt; },
        all: async () => ({ results: sql.includes('FROM Enquiry') && args[0] < row.id && /;base64,/.test(row.items + row.imageUrls) ? [row] : [] }),
        first: async () => {
          if (sql.includes('FROM Setting')) return settings.has(args[0]) ? { value: settings.get(args[0]) } : null;
          if (sql.includes('FROM EnquiryFile')) return files.has(args[0]) ? { n: files.get(args[0]).length } : null;
          if (sql.includes('AS mine')) return { mine: row.items === args[0] && row.imageUrls === args[1] ? 1 : 0 };
          return null;
        },
        run: async () => {
          if (sql.startsWith('INSERT INTO Setting')) settings.set(args[0], args[1]);
          if (sql.startsWith('INSERT INTO EnquiryFile')) files.set(args[0], args[4]);
          if (sql.startsWith('DELETE FROM EnquiryFile')) files.delete(args[0]);
          if (sql.startsWith('UPDATE Enquiry')) {
            updates.push(args);
            if (!conflict) { row.items = args[0]; row.imageUrls = args[1]; }
            // Live D1 counts the mig 0251 trigger's write too: a success is 2.
            return { meta: { changes: conflict ? 0 : 2 } };
          }
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };
}

test('media: every data-URI in items and imageUrls becomes a locker URL', async () => {
  const row = {
    id: 'e1', updatedAt: '2026-11-01T00:00:00Z',
    items: JSON.stringify([{ name: 'Valve', media: [{ url: PNG, type: 'image' }], photo: PNG, note: 'data: is fine as text?' }]),
    imageUrls: JSON.stringify([PNG, '/api/enquiries/files/enq/already.jpg']),
  };
  const db = fakeDb(row);
  const r = await mod.externalizeInlineMedia(db, {});
  assert.equal(r.updated, 1);
  assert.equal(r.moved, 3);
  assert.equal(db.files.size, 3);
  const [itemsJson, imagesJson, id, stamp] = db.updates[0];
  assert.equal(id, 'e1');
  assert.equal(stamp, row.updatedAt, 'only rewrites the row it read');
  assert.doesNotMatch(itemsJson + imagesJson, /;base64,/);
  const items = JSON.parse(itemsJson);
  assert.match(items[0].photo, /^\/api\/enquiries\/files\/enq\/[0-9a-f-]+\.png$/);
  assert.equal(items[0].note, 'data: is fine as text?', 'text that is not a data-URI is untouched');
  assert.equal(JSON.parse(imagesJson)[1], '/api/enquiries/files/enq/already.jpg');
});

test('media: success is judged by the row, not meta.changes (trigger counts too)', async () => {
  const row = { id: 'e4', updatedAt: 'x', items: JSON.stringify([{ photo: PNG }]), imageUrls: '[]' };
  const db = fakeDb(row);
  const r = await mod.externalizeInlineMedia(db, {});
  assert.equal(r.updated, 1);
  assert.equal(r.conflicts, 0);
  const key = JSON.parse(row.items)[0].photo.replace('/api/enquiries/files/', '');
  assert.ok(db.files.has(key), 'every linked file still exists');
});

test('media: a save that lands mid-move wins and the copies are dropped', async () => {
  const row = { id: 'e2', updatedAt: 'x', items: JSON.stringify([{ photo: PNG }]), imageUrls: '[]' };
  const db = fakeDb(row, { conflict: true });
  const r = await mod.externalizeInlineMedia(db, {});
  assert.equal(r.updated, 0);
  assert.equal(r.conflicts, 1);
  assert.equal(db.files.size, 0);
});

test('media: the cron driver stops itself once a full pass moves nothing', async () => {
  const row = { id: 'e3', updatedAt: 'x', items: JSON.stringify([{ photo: PNG }]), imageUrls: '[]' };
  const db = fakeDb(row);
  const first = await mod.externalizeTick(db);
  assert.equal(first.updated, 1);
  await mod.externalizeTick(db); // empty pass → done
  assert.equal(JSON.parse(db.settings.get('enquiries:inline-media-move')).done, true);
  assert.equal(await mod.externalizeTick(db), null, 'done = no scan at all');
});

test('media: the move never touches updatedAt (not a user edit)', () => {
  const src = read('src/modules/enquiries/media-externalize.ts');
  assert.match(src, /UPDATE Enquiry SET items = \?, imageUrls = \? WHERE id = \? AND updatedAt = \?/);
});

test('indexes: hot lookups are indexed (mig 0253)', () => {
  const sql = read('migrations/0253_hot_query_indexes.sql');
  for (const ix of [
    'ON core_customer(companyName)',
    'ON core_log(entityId, createdAt)', 'ON core_log(refId, createdAt)', 'ON Email(createdAt)',
  ]) assert.ok(sql.includes(ix), ix);
});

test('auth: role-table check is memoised per isolate', () => {
  const src = read('src/modules/auth/store-parts/io.ts');
  assert.match(src, /if \(roleTablesReady\) return true;/);
  assert.match(src, /let roleTablesReady = false;/);
});
