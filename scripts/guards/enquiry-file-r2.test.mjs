// EnquiryFile R2 store: uploads prefer R2 with D1 fallback, reads stream R2
// (or the D1 row), and the runner backfill moves a D1 blob only after the R2
// object is verified at the exact byte size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const mod = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'file-store.ts')));

function fakeDb() {
  const rows = new Map();
  const settings = new Map();
  return {
    rows, settings,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) { args = a; return stmt; },
        async run() {
          if (sql.startsWith('INSERT INTO EnquiryFile')) {
            rows.set(args[0], {
              key: args[0], mime: args[1], name: args[2], size: args[3],
              data: args[4], createdAt: args[5], storage: args[6],
            });
          } else if (sql.startsWith('UPDATE EnquiryFile SET storage')) {
            const row = rows.get(args[1]);
            if (row && row.storage === 'd1') { row.storage = 'r2'; row.data = args[0]; }
          } else if (sql.startsWith('DELETE FROM EnquiryFile')) {
            rows.delete(args[0]);
          } else if (sql.startsWith('INSERT INTO Setting')) {
            settings.set(args[0], args[1]);
          }
          return { meta: { changes: 1 } };
        },
        async first() {
          if (sql.includes('length(data) AS n') && sql.includes('SELECT storage')) {
            const r = rows.get(args[0]);
            return r ? { storage: r.storage, n: r.data.length } : null;
          }
          if (sql.includes('length(data) AS n')) {
            const r = rows.get(args[0]);
            return r ? { n: r.data.length } : null;
          }
          if (sql.includes('SELECT storage FROM EnquiryFile')) {
            const r = rows.get(args[0]);
            return r ? { storage: r.storage } : null;
          }
          if (sql.includes('SELECT mime, name, size, data, storage')) {
            const r = rows.get(args[0]);
            return r ? { ...r } : null;
          }
          if (sql.includes('SELECT key, mime, name, size, data FROM EnquiryFile')) {
            const r = rows.get(args[0]);
            return r && r.storage === 'd1' ? { ...r } : null;
          }
          if (sql.includes('FROM Setting WHERE key')) {
            return settings.has(args[0]) ? { value: settings.get(args[0]) } : null;
          }
          return null;
        },
        async all() {
          if (sql.includes("WHERE storage = 'd1'")) {
            const [cursor, limit] = args;
            const out = [...rows.values()]
              .filter((r) => r.storage === 'd1' && r.data.length > 0 && r.key > cursor)
              .sort((a, b) => a.key.localeCompare(b.key))
              .slice(0, Number(limit))
              .map((r) => ({ key: r.key }));
            return { results: out };
          }
          return { results: [] };
        },
      };
      return stmt;
    },
  };
}

function fakeR2({ failPut = false } = {}) {
  const objects = new Map();
  return {
    objects, failPut,
    async put(k, v) {
      if (this.failPut) throw new Error('r2 down');
      objects.set(k, new Uint8Array(v));
    },
    async head(k) { return objects.has(k) ? { size: objects.get(k).length } : null; },
    async get(k) {
      return objects.has(k) ? { body: objects.get(k), size: objects.get(k).length } : null;
    },
    async delete(k) { objects.delete(k); },
  };
}

test('upload stores in R2 and leaves an empty D1 blob', async () => {
  const db = fakeDb(); const r2 = fakeR2();
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const out = await mod.storeEnquiryFile(db, r2, { key: 'enq/a.jpg', mime: 'image/jpeg', name: 'a.jpg', bytes, createdAt: 'now' });
  assert.equal(out.storage, 'r2');
  assert.deepEqual([...r2.objects.get('enq/a.jpg')], [1, 2, 3, 4]);
  assert.equal(db.rows.get('enq/a.jpg').storage, 'r2');
  assert.equal(db.rows.get('enq/a.jpg').data.length, 0);
});

test('upload falls back to D1 when R2 fails', async () => {
  const db = fakeDb(); const r2 = fakeR2({ failPut: true });
  const out = await mod.storeEnquiryFile(db, r2, { key: 'enq/b.jpg', mime: 'image/jpeg', name: 'b.jpg', bytes: new Uint8Array([9, 8]), createdAt: 'now' });
  assert.equal(out.storage, 'd1');
  assert.equal(db.rows.get('enq/b.jpg').storage, 'd1');
  assert.deepEqual([...db.rows.get('enq/b.jpg').data], [9, 8]);
  assert.equal(r2.objects.size, 0);
});

test('read streams R2 for migrated rows and returns D1 bytes for legacy rows', async () => {
  const db = fakeDb(); const r2 = fakeR2();
  await mod.storeEnquiryFile(db, r2, { key: 'enq/c.jpg', mime: 'image/jpeg', name: 'c.jpg', bytes: new Uint8Array([5, 6]), createdAt: 'now' });
  const fromR2 = await mod.readEnquiryFile(db, r2, 'enq/c.jpg');
  assert.equal(fromR2.storage, 'r2');
  assert.ok(fromR2.stream);
  await mod.storeEnquiryFile(db, null, { key: 'enq/d.jpg', mime: 'image/jpeg', name: 'd.jpg', bytes: new Uint8Array([7]), createdAt: 'now' });
  const fromD1 = await mod.readEnquiryFile(db, r2, 'enq/d.jpg');
  assert.equal(fromD1.storage, 'd1');
  assert.deepEqual([...fromD1.bytes], [7]);
});

test('backfill moves D1 blobs to R2, clears D1 data, and resumes by cursor', async () => {
  const db = fakeDb(); const r2 = fakeR2();
  for (const [i, key] of ['enq/k1.jpg', 'enq/k2.jpg', 'enq/k3.jpg'].entries()) {
    db.rows.set(key, { key, mime: 'image/jpeg', name: key, size: i + 1, data: new Uint8Array(i + 1).fill(i + 1), createdAt: 'now', storage: 'd1' });
  }
  const first = await mod.moveEnquiryFilesToR2(db, r2, { limit: 2 });
  assert.equal(first.moved, 2);
  assert.equal(first.movedBytes, 1 + 2);
  assert.equal(first.nextCursor, 'enq/k2.jpg');
  assert.equal(db.rows.get('enq/k1.jpg').storage, 'r2');
  assert.equal(db.rows.get('enq/k1.jpg').data.length, 0);
  assert.deepEqual([...r2.objects.get('enq/k2.jpg')], [2, 2]);
  const second = await mod.moveEnquiryFilesToR2(db, r2, { cursor: first.nextCursor, limit: 2 });
  assert.equal(second.moved, 1);
  assert.equal(second.nextCursor, null);
  assert.deepEqual([...r2.objects.get('enq/k3.jpg')], [3, 3, 3]);
});


test('cron tick is dormant without the Setting and finishes by marking done', async () => {
  const db = fakeDb(); const r2 = fakeR2();
  db.rows.set('enq/z.jpg', { key: 'enq/z.jpg', mime: 'image/jpeg', name: 'z.jpg', size: 2, data: new Uint8Array([1, 2]), createdAt: 'now', storage: 'd1' });
  assert.equal(await mod.filesToR2Tick(db, r2), null, 'no Setting row = no scan/work');
  assert.equal(db.rows.get('enq/z.jpg').storage, 'd1');
  db.settings.set('enquiries:files-to-r2', JSON.stringify({ cursor: '' }));
  const r = await mod.filesToR2Tick(db, r2);
  assert.equal(r.moved, 1);
  assert.equal(db.rows.get('enq/z.jpg').storage, 'r2');
  assert.equal(JSON.parse(db.settings.get('enquiries:files-to-r2')).done, true);
  assert.equal(await mod.filesToR2Tick(db, r2), null, 'done = no further work');
});
