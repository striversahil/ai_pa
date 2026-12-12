#!/usr/bin/env node

/**
 * db-restore-sql.js — verify / reorder a `wrangler d1 export` dump.
 *
 * D1's exporter emits objects in a flat order: a TRIGGER on the `MasterCustomer`
 * VIEW appears before the VIEW itself exists, so a naive replay (`sqlite3 db <
 * dump.sql`, `wrangler d1 execute --file dump.sql`) aborts with
 * "no such table: main.MasterCustomer". This helper re-emits a dump in
 * dependency order:
 *
 *   1. CREATE TABLE + every INSERT/UPDATE/DELETE (data)
 *   2. CREATE VIEW
 *   3. CREATE TRIGGER
 *   4. CREATE [UNIQUE] INDEX
 *
 * EVERY step streams the dump (1 MB chunks / readline) and never holds the
 * whole file in memory — a 400 MB dump must not cost 400 MB of RAM, and on a
 * dev box `/tmp` is often a RAM-backed tmpfs.
 *
 * Usage:
 *   node scripts/db-restore-sql.js --stats <dump.sql>          # fast structural check
 *   node scripts/db-restore-sql.js <dump.sql> <ordered.sql>   # reorder for D1 import
 *   node scripts/db-restore-sql.js --verify <dump.sql>         # replay + integrity_check
 *
 * `--stats` is the daily backup gate (seconds, flat memory). `--verify` needs
 * the `sqlite3` CLI (it streams statements; python's executescript would load
 * the whole dump) and is the deeper local gate where that CLI exists.
 */

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const CHUNK = 1 << 20; // 1 MB
const TMPFS_MAGIC = 0x01021994; // Linux statfs type for tmpfs

/** Return a work package dir: disk-backed when os.tmpdir() is a tmpfs.
 *  On a dev box `/tmp` is RAM (2.9 GB here) — a 400 MB dump plus a replayed
 *  copy would eat the WSL VM alive. `BACKUP_WORKDIR` overrides. */
function workdirFor(prefix) {
  const mk = (parent) => {
    fs.mkdirSync(parent, { recursive: true });
    return fs.mkdtempSync(path.join(parent, prefix));
  };
  if (process.env.BACKUP_WORKDIR) return mk(process.env.BACKUP_WORKDIR);
  const tmp = os.tmpdir();
  try {
    if (fs.statfsSync(tmp).type === TMPFS_MAGIC) {
      return mk(path.join(os.homedir(), '.cache', 'founder-os-backup-work'));
    }
  } catch { /* statfs unsupported — fall through */ }
  return mk(tmp);
}

/** Fast line-based structural stats — streams the file (flat memory). Table
 *  count, INSERT count, object counts and the export trailer are what a
 *  truncated or empty dump breaks. */
function dumpStats(dumpPath) {
  const fd = fs.openSync(dumpPath, 'r');
  const buf = Buffer.allocUnsafe(CHUNK);
  let carry = '';
  let last = '';
  let tables = 0;
  let indexes = 0;
  let triggers = 0;
  let views = 0;
  let inserts = 0;
  let lines = 0;
  const count = (raw) => {
    if (!raw) return;
    const line = raw.charCodeAt(raw.length - 1) === 13 ? raw.slice(0, -1) : raw; // \r
    if (line.startsWith('CREATE TABLE')) tables++;
    else if (line.startsWith('INSERT INTO')) inserts++;
    else if (line.startsWith('CREATE INDEX') || line.startsWith('CREATE UNIQUE INDEX')) indexes++;
    else if (line.startsWith('CREATE TRIGGER')) triggers++;
    else if (line.startsWith('CREATE VIEW')) views++;
    lines++;
  };
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, CHUNK, null)) > 0) {
      const text = carry + buf.toString('latin1', 0, n);
      let pos = 0;
      for (;;) {
        const nl = text.indexOf('\n', pos);
        if (nl === -1) { carry = text.slice(pos); break; }
        count(text.slice(pos, nl));
        pos = nl + 1;
      }
      last = text;
    }
  } finally {
    fs.closeSync(fd);
  }
  if (carry) count(carry);
  return {
    bytes: fs.statSync(dumpPath).size,
    lines,
    tables,
    inserts,
    indexes,
    triggers,
    views,
    hasTrailer: /;\s*$/.test(last + carry),
  };
}

/** Statement classification by its first tokens (checked once, at finish). */
const STMT_KIND = [
  [/^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i, 'index'],
  [/^CREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b/i, 'trigger'],
  [/^CREATE\s+(?:TEMP(?:ORARY)?\s+)?VIEW\b/i, 'view'],
  [/^CREATE\s+TABLE\b/i, 'table'],
];

/** Re-emit a dump in dependency order, streaming chunk by chunk. The scanner
 *  is quote/comment aware and tracks BEGIN/CASE/END depth so a trigger body
 *  (whose inner `;` must not split it) is kept whole — exactly the case a
 *  naive line-based reader gets wrong when an INSERT value contains a newline.
 *  Only the special statements (views/triggers/indexes — a few hundred) are
 *  buffered; data statements are written as they are found. Memory is flat. */
async function reorderDump(dumpPath, outPath, opts = {}) {
  const maxSqlBytes = Number(opts.maxSqlBytes || 0); // 0 = keep every statement
  const out = fs.createWriteStream(outPath);
  const write = (s) => new Promise((resolve) => { if (out.write(s)) resolve(); else out.once('drain', resolve); });
  const specials = { view: [], trigger: [], index: [] };
  const counts = { tables: 0, inserts: 0, indexes: 0, triggers: 0, views: 0, data: 0, total: 0, oversized: { rows: 0, bytes: 0, tables: {} } };
  let inS = false;
  let inD = false;
  let inB = false;
  let inLine = false;
  let inBlock = false;
  let beginDepth = 0;
  let caseDepth = 0;
  let word = '';
  let segments = [];
  const isWord = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
  const flushWord = () => {
    if (!word) return;
    if (word === 'BEGIN') beginDepth++;
    else if (word === 'CASE') caseDepth++;
    else if (word === 'END') { if (caseDepth > 0) caseDepth--; else if (beginDepth > 0) beginDepth--; }
    word = '';
  };
  const finish = async () => {
    const text = segments.join('').trim();
    segments = [];
    beginDepth = 0;
    caseDepth = 0;
    if (!text) return;
    const head = text.slice(0, 60);
    // D1 caps a single SQL statement at 100,000 bytes. `d1 export` emits rows
    // over that cap verbatim (a large BLOB becomes a ~2x hex literal), so an
    // import stop is unavoidable for those rows — the drill counts them.
    const tooBig = maxSqlBytes > 0 && (text.length > maxSqlBytes || (text.length > maxSqlBytes / 2 && Buffer.byteLength(text, 'utf8') > maxSqlBytes));
    let kind = 'data';
    for (const [re, k] of STMT_KIND) if (re.test(head)) { kind = k; break; }
    if (kind === 'view') { counts.views++; specials.view.push(text + ';'); }
    else if (kind === 'trigger') { counts.triggers++; specials.trigger.push(text + ';'); }
    else if (kind === 'index') { counts.indexes++; specials.index.push(text + ';'); }
    else {
      if (tooBig && /^INSERT\b/i.test(head)) {
        const m = head.match(/^INSERT\s+INTO\s+"?([A-Za-z0-9_]+)/i);
        const table = m ? m[1] : '?';
        counts.oversized.rows++;
        counts.oversized.bytes += text.length;
        counts.oversized.tables[table] = (counts.oversized.tables[table] || 0) + 1;
        return;
      }
      if (tooBig) throw new Error(`non-INSERT statement exceeds ${maxSqlBytes} bytes: ${head.slice(0, 60)}`);
      counts.data++;
      if (/^INSERT\b/i.test(head)) counts.inserts++;
      else if (/^CREATE\s+TABLE\b/i.test(head)) counts.tables++;
      await write(text + ';\n');
    }
  };
  // A capped copy (the monthly drill) drops rows over D1's statement limit;
  // children of a dropped row would fail FK checks, so the drill copy runs
  // with enforcement off. A full restore keeps FKs ON (the dump is complete).
  if (maxSqlBytes > 0) await write('PRAGMA foreign_keys=OFF;\n');
  const fd = fs.openSync(dumpPath, 'r');
  const buf = Buffer.allocUnsafe(CHUNK);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, CHUNK, null)) > 0) {
      const s = buf.toString('latin1', 0, n); // byte-preserving; SQL syntax is ASCII
      let i = 0;
      let segStart = 0;
      while (i < s.length) {
        const c = s.charCodeAt(i);
        if (inLine) {
          const e = s.indexOf('\n', i);
          if (e === -1) i = s.length; else { inLine = false; i = e + 1; }
          continue;
        }
        if (inBlock) {
          const e = s.indexOf('*/', i);
          if (e === -1) i = s.length; else { inBlock = false; i = e + 2; }
          continue;
        }
        if (inS) {
          if (c === 39) {
            if (s.charCodeAt(i + 1) === 39) { i += 2; continue; } // '' escape
            inS = false;
          }
          i++;
          continue;
        }
        if (inD) { if (c === 34) inD = false; i++; continue; }
        if (inB) { if (c === 96) inB = false; i++; continue; }
        if (c === 39) { flushWord(); inS = true; i++; continue; }
        if (c === 34) { flushWord(); inD = true; i++; continue; }
        if (c === 96) { flushWord(); inB = true; i++; continue; }
        if (c === 45 && s.charCodeAt(i + 1) === 45) { inLine = true; i += 2; continue; }
        if (c === 47 && s.charCodeAt(i + 1) === 42) { inBlock = true; i += 2; continue; }
        if (isWord(c)) {
          if (word.length < 8) word += s[i]; // keywords are short; long identifiers can't match
          i++;
          continue;
        }
        flushWord();
        if (c === 59 && beginDepth === 0 && caseDepth === 0) {
          segments.push(s.slice(segStart, i));
          await finish();
          segStart = i + 1;
        }
        i++;
      }
      segments.push(s.slice(segStart));
    }
    if (segments.join('').trim()) throw new Error('dump ends mid-statement');
    for (const kind of ['view', 'trigger', 'index']) {
      for (const st of specials[kind]) await write(st + '\n');
    }
  } finally {
    fs.closeSync(fd);
    await new Promise((resolve) => out.end(resolve));
  }
  counts.total = counts.data + counts.views + counts.triggers + counts.indexes;
  return counts;
}

function hasSqlite3() {
  try {
    execFileSync('sqlite3', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Replay the ordered dump into a scratch SQLite DB and integrity-check it.
 *  Requires the `sqlite3` CLI: its `.read` executes statements one by one
 *  (bounded memory). Never use python executescript here — it loads the whole
 *  dump into RAM (that is what once froze a 5.9 GB WSL box). */
async function replayVerify(dumpPath, workdir) {
  if (!hasSqlite3()) {
    const e = new Error('sqlite3 CLI not installed (needed for --verify / BACKUP_REPLAY=yes)');
    e.code = 'NO_SQLITE3';
    throw e;
  }
  const orderedPath = path.join(workdir, 'ordered.sql');
  const stats = await reorderDump(dumpPath, orderedPath);
  const dbPath = path.join(workdir, 'verify.db');
  try {
    execFileSync('sqlite3', [dbPath], {
      input: `PRAGMA journal_mode=OFF;\nPRAGMA synchronous=OFF;\n.read ${orderedPath}\n`,
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
    const integrity = execFileSync('sqlite3', [dbPath, 'PRAGMA integrity_check;'], { encoding: 'utf8' }).trim();
    const tables = Number(execFileSync('sqlite3', [dbPath, "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"], { encoding: 'utf8' }).trim());
    return { ...stats, integrity, tables };
  } finally {
    for (const f of [dbPath, orderedPath]) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
  }
}

module.exports = { dumpStats, reorderDump, replayVerify, hasSqlite3, workdirFor };

if (require.main === module) {
  const args = process.argv.slice(2);
  (async () => {
    if (args[0] === '--stats') {
      console.log(JSON.stringify(dumpStats(args[1])));
    } else if (args[0] === '--verify') {
      const wd = workdirFor('db-restore-');
      try {
        const r = await replayVerify(args[1], wd);
        console.log(JSON.stringify(r));
        if (r.integrity !== 'ok') process.exit(1);
      } finally {
        fs.rmSync(wd, { recursive: true, force: true });
      }
    } else if (args[0] && args[1]) {
      const cap = args.find((a) => a.startsWith('--max-bytes='));
      const maxSqlBytes = cap ? Number(cap.split('=')[1]) : 0;
      console.log(JSON.stringify(await reorderDump(args[0], args[1], { maxSqlBytes })));
    } else {
      console.error('usage: db-restore-sql.js --stats <dump> | --verify <dump> | <dump> <ordered.sql>');
      process.exit(2);
    }
  })().catch((e) => {
    console.error(`db-restore-sql: FAILED: ${String((e && e.message) || e).slice(0, 400)}`);
    process.exit(1);
  });
}
