// setting-counter.test.mjs — Guard: numbering counters allocate atomically.
//
// The old read → compare-and-swap retry loop failed with
// "could not allocate a number for core_quote:monthly:<YYMM>" when parallel
// quote creations / a fresh month contended on the same Setting row. One
// atomic upsert must hand out unique consecutive values.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const counter = await import(pathToFileURL(await bundleWorkerToFile([
  ['initD1', 'shared/prisma-d1.ts'],
  ['allocateCounter', 'shared/setting-counter.ts'],
])).href);

const source = readFileSync(join(BACKEND_DIR, 'src', 'shared', 'setting-counter.ts'), 'utf8');

describe('setting counter (atomic allocation)', () => {
  it('allocates one atomic upsert instead of a CAS retry loop', () => {
    assert.match(source, /ON CONFLICT \("key"\) DO UPDATE/);
    assert.match(source, /RETURNING "value"/);
    assert.doesNotMatch(source, /attempt < 6/);
    assert.doesNotMatch(source, /where:\s*\{\s*key,\s*value:/);
  });

  it('hands out unique consecutive numbers under concurrent quote creates', async () => {
    const { sql, db } = sqliteD1(['Setting']);
    counter.initD1({ DB: db });
    const key = 'core_quote:monthly:2701';
    const values = await Promise.all(Array.from({ length: 40 }, () => counter.allocateCounter(key)));
    assert.deepEqual([...values].sort((a, b) => a - b), Array.from({ length: 40 }, (_, i) => i + 1));
    const row = sql.prepare('SELECT value FROM Setting WHERE key = ?').get(key);
    assert.equal(String(row.value), '40');
  });

  it('continues the existing monthly series without resetting it', async () => {
    const { sql, db } = sqliteD1(['Setting']);
    counter.initD1({ DB: db });
    insertRow(sql, 'Setting', { key: 'core_quote:monthly:2701', value: '2701', updatedAt: '2027-01-01T00:00:00.000Z' });
    assert.equal(await counter.allocateCounter('core_quote:monthly:2701'), 2702);
    // A fresh month starts its own series at 1.
    assert.equal(await counter.allocateCounter('core_quote:monthly:2702'), 1);
    const rows = sql.prepare('SELECT key, value FROM Setting ORDER BY key').all();
    assert.deepEqual(rows.map((r) => [r.key, String(r.value)]), [
      ['core_quote:monthly:2701', '2702'],
      ['core_quote:monthly:2702', '1'],
    ]);
  });
});
