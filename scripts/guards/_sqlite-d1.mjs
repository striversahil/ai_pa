// _sqlite-d1.mjs — a D1 stand-in over node:sqlite for guards that run the real
// persistence code. Tables come from the real migrations, so a guard sees the
// columns production has. (Leading underscore: helper, not a test.)
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BACKEND_DIR } from './_bundle.mjs';

export function createTables(sql, names) {
  const dir = join(BACKEND_DIR, 'migrations');
  const wanted = new RegExp(`^(CREATE TABLE( IF NOT EXISTS)?|ALTER TABLE)\\s+"?(${names.join('|')})"?[\\s(]`, 'i');
  const migrations = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => join(dir, f));
  for (const file of [join(BACKEND_DIR, 'd1', 'schema.sql'), ...migrations]) {
    const body = readFileSync(file, 'utf8').replace(/--.*$/gm, '');
    for (const st of body.split(';').map((x) => x.trim())) {
      if (!wanted.test(st)) continue;
      try { sql.exec(st); } catch (e) { if (!/duplicate column|already exists|no such/i.test(e.message)) throw e; }
    }
  }
}

/** Insert a row; required columns the test does not care about become ''. */
export function insertRow(sql, table, row) {
  const full = { ...Object.fromEntries(sql.prepare(`PRAGMA table_info("${table}")`).all()
    .filter((c) => c.notnull && c.dflt_value === null).map((c) => [c.name, ''])), ...row };
  const cols = Object.keys(full);
  sql.prepare(`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...Object.values(full));
}

/** `hooks.failOn` (RegExp) makes a matching write throw; `hooks.before(query)`
 *  runs ahead of each write, e.g. to slip somebody else's save in between. */
export function sqliteD1(tables) {
  const sql = new DatabaseSync(':memory:');
  createTables(sql, tables);
  const hooks = { failOn: null, before: null };
  const write = (q, args) => {
    if (hooks.failOn?.test(q)) throw new Error(`injected failure: ${q.slice(0, 40)}`);
    const r = sql.prepare(q).run(...args);
    return { meta: { changes: Number(r.changes) } };
  };
  const prepare = (q, args = []) => ({
    q, args,
    bind: (...a) => prepare(q, a),
    async first() { return sql.prepare(q).get(...args) ?? null; },
    async all() { return { results: sql.prepare(q).all(...args) }; },
    async run() { await hooks.before?.(q); return write(q, args); },
  });
  const db = {
    prepare: (q) => prepare(q),
    async batch(stmts) {
      for (const s of stmts) await hooks.before?.(s.q);
      sql.exec('BEGIN');
      try { const out = stmts.map((s) => write(s.q, s.args)); sql.exec('COMMIT'); return out; }
      catch (e) { sql.exec('ROLLBACK'); throw e; }
    },
  };
  return { sql, db, hooks };
}
