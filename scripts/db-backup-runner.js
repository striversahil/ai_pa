#!/usr/bin/env node

/**
 * db-backup-runner.js — daily D1 backup to the private R2 bucket
 * `founder-os-db-backups` (single home for database backups).
 *
 * Dispatched ONLY by the Worker cron router at 22:00 UTC (03:30 IST),
 * after the 03:00 IST retention run — or manually via workflow_dispatch.
 *
 * Pipeline: `wrangler d1 export` (remote) → verify → gzip → R2
 * `daily/YYYY-MM-DD.sql.gz` + `latest.sql.gz` (+ `monthly/YYYY-MM-01.sql.gz`
 * on the 1st) + a JSON manifest beside each dump. Verification is two daily
 * gates plus a monthly drill:
 *   1. structure — trailer present, dump table count EQUAL to the live
 *      database, INSERT floor (scripts/db-restore-sql.js#dumpStats, 1 s);
 *   2. replay — the dump is rebuilt in dependency order and replayed into a
 *      scratch SQLite file, `PRAGMA integrity_check` must be ok (needs the
 *      `sqlite3` CLI; skipped when absent, e.g. a dev box);
 *   3. drill (1st of month) — the ordered SQL is imported into a scratch D1
 *      database, counted, and deleted.
 *
 * MEMORY: every step streams. The dump is never read into a JS string, gzip
 * is a stream, and the scratch dir falls back to disk when os.tmpdir() is a
 * RAM-backed tmpfs (workdirFor). A 400 MB dump must not need 400 MB of RAM.
 *
 * Sundays also snapshot KV CHAT_FILES values to one tarball (165 keys ≈ a few
 * MB). R2 call recordings are excluded by design (90-day lifecycle).
 *
 * RETENTION — a configurable GFS ladder, enforced by server-side R2 lifecycle
 * (this script NEVER deletes an object). Setting `db:backup:retention` holds
 * {dailyDays, weeklyWeeks, monthlyMonths, yearlyYears}. On its cadence the
 * runner also promotes a copy into `weekly/YYYY-MM-DD.sql.gz` (Sundays),
 * `monthly/YYYY-MM.sql.gz` (1st) and `yearly/YYYY.sql.gz` (Jan 1), then writes
 * the matching R2 lifecycle policy (one age rule per prefix + the multipart
 * abort rule). A tier set to 0 writes no new copies and drains its prefix
 * within a day. The ladder is read from the Worker (`/api/runner/backup-config`)
 * so manual and cron runs agree; unreachable = compiled defaults, never a fail.
 *
 * The run result lands in Setting `db:backup:latest` (+ `db:backup:<date>`),
 * which GET /api/settings surfaces as preview.backup for the Settings
 * dashboard. Any failure exits non-zero (red run + Slack).
 *
 * Env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID (GH secrets of the same
 * name; never in .env). Flags: --kv=yes|no|auto (default auto = Sundays IST),
 * --drill=yes|no|auto (default auto = 1st of month), --replay=yes|no|auto
 * (default auto = run when sqlite3 exists).
 */

'use strict';

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createReadStream, createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { createGzip } = require('node:zlib');
const { dumpStats, reorderDump, replayVerify, hasSqlite3, workdirFor } = require('./db-restore-sql');

const DB_NAME = 'waba-worker';
const BUCKET = 'founder-os-db-backups';
const KV_NAMESPACE_ID = '233eb9aa540f48a9a2e21b993252f1aa'; // CHAT_FILES
const MIN_TABLES = 200; // live DB has 241; floor tolerates drift, catches truncation
const MIN_INSERTS = 1000;
const MIN_FREE_BYTES = 800 * 1024 * 1024; // dump (~450 MB) + gz (~100 MB)
// D1 hard-caps one SQL statement at 100,000 bytes (Cloudflare limit). The drill
// imports an ordered copy with a margin under that cap and reports the rows it
// had to skip — an export can contain rows no D1 import can re-insert.
const DRILL_MAX_SQL_BYTES = 95_000;
const DRILL_FREE_BYTES = 1400 * 1024 * 1024; // + ordered.sql (~450 MB)
const WRANGLER = ['npx', '--yes', 'wrangler@4'];

// GFS ladder defaults + bounds. Mirror of founder-os_backend/src/shared/
// app-settings.ts#DEFAULT_BACKUP_RETENTION / BACKUP_RETENTION_LIMITS; the
// Worker validates on write, and we re-clamp here so a bad endpoint response
// can never widen retention.
const DEFAULT_RETENTION = { dailyDays: 14, weeklyWeeks: 8, monthlyMonths: 12, yearlyYears: 5 };
const RETENTION_LIMITS = {
  dailyDays: [1, 365],
  weeklyWeeks: [0, 520],
  monthlyMonths: [0, 120],
  yearlyYears: [0, 100],
};
const DAY_SECONDS = 86_400;

const root = path.join(__dirname, '..');
const backendDir = path.join(root, 'founder-os_backend');

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
}

function wrangler(args, opts = {}) {
  return sh(WRANGLER[0], [...WRANGLER.slice(1), ...args], { cwd: backendDir, ...opts });
}

/** IST calendar parts (never the runner's local TZ). */
function istParts() {
  const d = new Date();
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' }).format(d);
  return {
    date,
    isSunday: weekday === 'Sun',
    isFirstOfMonth: date.endsWith('-01'),
    isFirstOfYear: date.endsWith('-01-01'),
    month: date.slice(0, 7),
    year: date.slice(0, 4),
  };
}

/**
 * Read the GFS ladder from the Worker (Setting db:backup:retention). Any
 * failure — missing env, timeout, bad body — falls back to the compiled
 * defaults: retention must never be able to block a backup.
 */
async function loadRetention() {
  const url = process.env.WORKER_URL || '';
  const secret = process.env.SHARED_SECRET || '';
  if (!url || !secret) return { ...DEFAULT_RETENTION, source: 'defaults' };
  try {
    const res = await fetch(`${url}/api/runner/backup-config`, {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const cfg = body?.retention && typeof body.retention === 'object' ? body.retention : {};
    const out = { ...DEFAULT_RETENTION };
    for (const key of Object.keys(RETENTION_LIMITS)) {
      const n = Number(cfg[key]);
      const [min, max] = RETENTION_LIMITS[key];
      if (Number.isInteger(n) && n >= min && n <= max) out[key] = n;
    }
    return { ...out, source: 'setting' };
  } catch (e) {
    console.error(`db-backup: retention config unavailable (${String((e && e.message) || e).slice(0, 120)}), using defaults`);
    return { ...DEFAULT_RETENTION, source: 'defaults' };
  }
}

/** R2 lifecycle policy for the ladder. One age rule per prefix; a disabled
 *  tier (0) expires within a day so its remaining copies drain. `latest.*`
 *  has no prefix and is never expired; a 7-day multipart-abort rule keeps
 *  aborted uploads from lingering. This REPLACES the whole bucket policy. */
function buildLifecycle(retention) {
  const expire = (id, prefix, days) => ({
    id,
    enabled: true,
    conditions: { prefix },
    deleteObjectsTransition: { condition: { type: 'Age', maxAge: Math.max(1, days) * DAY_SECONDS } },
  });
  return {
    rules: [
      expire('daily', 'daily/', retention.dailyDays),
      expire('weekly', 'weekly/', retention.weeklyWeeks > 0 ? retention.weeklyWeeks * 7 : 1),
      expire('monthly', 'monthly/', retention.monthlyMonths > 0 ? retention.monthlyMonths * 30 : 1),
      expire('yearly', 'yearly/', retention.yearlyYears > 0 ? retention.yearlyYears * 365 : 1),
      {
        id: 'abort-multipart',
        enabled: true,
        conditions: {},
        abortMultipartUploadsTransition: { condition: { type: 'Age', maxAge: 7 * DAY_SECONDS } },
      },
    ],
  };
}

function freeBytes(dir) {
  try {
    const st = fs.statfsSync(dir);
    return Number(st.bsize) * Number(st.bavail);
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

/** Live table count — the dump must carry every table the database has. */
function liveTableCount() {
  const out = wrangler(['d1', 'execute', DB_NAME, '--remote', '--json', '--command', "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"]);
  const parsed = JSON.parse(out);
  const rows = parsed?.[0]?.results ?? parsed?.results ?? [];
  const n = Number(rows?.[0]?.n ?? NaN);
  if (!Number.isFinite(n)) throw new Error('could not read live table count');
  return n;
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject);
  });
}

/** Monthly restore drill: import the ordered SQL into a scratch D1, count its
 *  tables, then delete the database. Proves the documented restore path works
 *  against D1 itself, not just local SQLite. */
async function restoreDrill(dumpPath, workdir) {
  const scratch = `waba-worker-drill-${Date.now()}`;
  const orderedPath = path.join(workdir, 'ordered.sql');
  const ordered = await reorderDump(dumpPath, orderedPath, { maxSqlBytes: DRILL_MAX_SQL_BYTES });
  let created = false;
  try {
    wrangler(['d1', 'create', scratch]);
    created = true;
    wrangler(['d1', 'execute', scratch, '--remote', '--file', orderedPath]);
    const out = wrangler(['d1', 'execute', scratch, '--remote', '--json', '--command', "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"]);
    const parsed = JSON.parse(out);
    const rows = parsed?.[0]?.results ?? parsed?.results ?? [];
    return { tables: Number(rows?.[0]?.n ?? NaN), oversized: ordered.oversized };
  } finally {
    try { fs.unlinkSync(orderedPath); } catch { /* ignore */ }
    if (created) {
      try { wrangler(['d1', 'delete', scratch, '-y'], { stdio: 'ignore' }); } catch { /* best-effort cleanup */ }
    }
  }
}

async function backupKv(workdir, token, account) {
  const api = `https://api.cloudflare.com/client/v4/accounts/${account}/storage/kv/namespaces/${KV_NAMESPACE_ID}`;
  const headers = { Authorization: `Bearer ${token}` };
  const listRes = await fetch(`${api}/keys?limit=1000`, { headers });
  if (!listRes.ok) throw new Error(`KV key list HTTP ${listRes.status}`);
  const list = await listRes.json();
  const names = (list.result || []).map((k) => k.name).filter(Boolean);
  const kvDir = path.join(workdir, 'kv');
  fs.mkdirSync(kvDir, { recursive: true });
  let bytes = 0;
  for (const name of names) {
    const r = await fetch(`${api}/values/${encodeURIComponent(name)}`, { headers });
    if (!r.ok) throw new Error(`KV value HTTP ${r.status} for ${name.slice(0, 60)}`);
    const buf = Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(path.join(kvDir, encodeURIComponent(name)), buf);
    bytes += buf.length;
  }
  fs.writeFileSync(path.join(kvDir, 'keys.json'), JSON.stringify({ keys: names }, null, 2));
  return { keys: names.length, bytes };
}

async function main() {
  const t0 = Date.now();
  const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [a.replace(/^--/, ''), 'yes']; }));
  const { date: istDate, isSunday, isFirstOfMonth, isFirstOfYear, month, year } = istParts();
  const kvMode = String(argv.kv || process.env.BACKUP_KV || 'auto').toLowerCase(); // '' = auto (cron dispatch sends no inputs)
  const drillMode = String(argv.drill || process.env.BACKUP_DRILL || 'auto').toLowerCase();
  const replayMode = String(argv['no-replay'] !== undefined ? 'no' : argv.replay || process.env.BACKUP_REPLAY || 'auto').toLowerCase();
  const wantKv = kvMode === 'yes' || (kvMode === 'auto' && isSunday);
  const wantDrill = drillMode === 'yes' || (drillMode === 'auto' && isFirstOfMonth);
  const canReplay = hasSqlite3();
  if (replayMode === 'yes' && !canReplay) throw new Error('replay=yes but the sqlite3 CLI is not installed');
  const wantReplay = replayMode === 'yes' || (replayMode === 'auto' && canReplay);
  const token = process.env.CLOUDFLARE_API_TOKEN || '';
  const account = process.env.CLOUDFLARE_ACCOUNT_ID || '';
  if (!token || !account) throw new Error('CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID env required (GH secrets)');
  const retention = await loadRetention();
  console.log(`db-backup: date=${istDate} kv=${wantKv ? 'yes' : 'no'} drill=${wantDrill ? 'yes' : 'no'} replay=${wantReplay ? 'yes' : 'no'} retention=${retention.source} daily=${retention.dailyDays}d weekly=${retention.weeklyWeeks}w monthly=${retention.monthlyMonths}m yearly=${retention.yearlyYears}y`);

  const workdir = workdirFor('db-backup-');
  const need = wantDrill ? DRILL_FREE_BYTES : MIN_FREE_BYTES;
  const free = freeBytes(workdir);
  if (free < need) throw new Error(`workdir ${workdir} has ${(free / 1048576).toFixed(0)} MB free, need ${(need / 1048576).toFixed(0)} MB`);
  const dumpPath = path.join(workdir, 'dump.sql');
  console.log(`db-backup: workdir=${workdir} exporting D1 (remote)…`);
  // D1 export takes a read snapshot; the live DB is written every minute, so
  // a concurrent write can fail it with SQLITE_LOCKED. Transient — retry.
  let exported = false;
  for (let attempt = 1; attempt <= 5 && !exported; attempt++) {
    try {
      wrangler(['d1', 'export', DB_NAME, '--remote', '--output', dumpPath]);
      exported = true;
    } catch (e) {
      console.error(`db-backup: export attempt ${attempt}/5 failed: ${String((e && e.message) || e).slice(0, 160)}`);
      if (attempt === 5) throw new Error('D1 export failed 5x (last error above) — refusing to publish');
      await new Promise((r) => setTimeout(r, 60_000));
    }
  }
  if (fs.statSync(dumpPath).size < 1024 * 1024) throw new Error('dump suspiciously small — refusing to publish');

  // Gate 1 — structure vs the live database.
  console.log('db-backup: verifying structure…');
  const stats = dumpStats(dumpPath);
  const live = liveTableCount();
  if (!stats.hasTrailer) throw new Error('dump has no closing statement (truncated)');
  if (stats.tables < MIN_TABLES) throw new Error(`dump has ${stats.tables} tables, floor ${MIN_TABLES}`);
  if (stats.tables !== live) throw new Error(`dump has ${stats.tables} tables, live database has ${live}`);
  if (stats.inserts < MIN_INSERTS) throw new Error(`dump has ${stats.inserts} INSERTs, floor ${MIN_INSERTS}`);
  console.log(`db-backup: structure ok tables=${stats.tables}/${live} inserts=${stats.inserts}`);

  // Gate 2 — replay into scratch SQLite; integrity must be ok.
  let replay = null;
  if (wantReplay) {
    console.log('db-backup: replaying dump into scratch SQLite…');
    replay = await replayVerify(dumpPath, workdir);
    if (replay.integrity !== 'ok') throw new Error(`integrity_check failed: ${String(replay.integrity).slice(0, 120)}`);
    if (replay.tables !== stats.tables) throw new Error(`replay holds ${replay.tables} tables, dump has ${stats.tables}`);
    console.log(`db-backup: replay ok integrity=${replay.integrity} tables=${replay.tables}`);
  } else {
    console.log('db-backup: replay skipped (sqlite3 CLI absent or replay=no)');
  }

  // gzip + sha256, streamed (never readFileSync on a 400 MB dump).
  const gzPath = path.join(workdir, 'dump.sql.gz');
  await pipeline(createReadStream(dumpPath), createGzip({ level: 9 }), createWriteStream(gzPath));
  const sha = await hashFile(gzPath);

  const put = (key, file, contentType) => wrangler(['r2', 'object', 'put', `${BUCKET}/${key}`, '--file', file, '--remote', '--content-type', contentType]);
  console.log('db-backup: uploading dump…');
  put(`daily/${istDate}.sql.gz`, gzPath, 'application/gzip');
  put('latest.sql.gz', gzPath, 'application/gzip');
  // GFS promotions: a tier only receives a copy when it is enabled (> 0).
  let weeklyKey = null;
  let monthlyKey = null;
  let yearlyKey = null;
  if (retention.weeklyWeeks > 0 && isSunday) {
    weeklyKey = `weekly/${istDate}.sql.gz`;
    put(weeklyKey, gzPath, 'application/gzip');
  }
  if (retention.monthlyMonths > 0 && isFirstOfMonth) {
    monthlyKey = `monthly/${month}-01.sql.gz`;
    put(monthlyKey, gzPath, 'application/gzip');
  }
  if (retention.yearlyYears > 0 && isFirstOfYear) {
    yearlyKey = `yearly/${year}.sql.gz`;
    put(yearlyKey, gzPath, 'application/gzip');
  }

  // KV weekly snapshot (values tarball; key manifest inside).
  let kv = { backedUp: false, keys: 0, bytes: 0, key: null };
  if (wantKv) {
    console.log('db-backup: snapshotting KV CHAT_FILES…');
    const k = await backupKv(workdir, token, account);
    const tarPath = path.join(workdir, 'kv.tar.gz');
    sh('tar', ['-czf', tarPath, '-C', path.join(workdir, 'kv'), '.']);
    kv = { backedUp: true, keys: k.keys, bytes: k.bytes, key: `kv/${istDate}.tar.gz` };
    put(kv.key, tarPath, 'application/gzip');
    console.log(`db-backup: KV keys=${k.keys} bytes=${k.bytes}`);
  }

  // Retention: replace the bucket lifecycle policy to match the ladder. This
  // is the ONLY thing that expires objects — the script never deletes one.
  // Non-fatal: a policy failure leaves the previous (safer) rules in place.
  let lifecycle = { applied: false, error: null };
  try {
    const lcPath = path.join(workdir, 'lifecycle.json');
    fs.writeFileSync(lcPath, JSON.stringify(buildLifecycle(retention), null, 2));
    wrangler(['r2', 'bucket', 'lifecycle', 'set', BUCKET, '--file', lcPath, '--force']);
    lifecycle = { applied: true, error: null };
    console.log('db-backup: lifecycle policy applied');
  } catch (e) {
    lifecycle = { applied: false, error: String((e && e.message) || e).slice(0, 200) };
    console.error(`db-backup: lifecycle policy FAILED (backup still valid): ${lifecycle.error}`);
  }

  // Gate 3 (monthly) — import into a scratch D1 and count tables. The dump is
  // already published if this fails: record the error, finish the log, and
  // exit non-zero so the restore path gets attention.
  let drill = { ran: false, tables: null, error: null };
  if (wantDrill) {
    console.log('db-backup: monthly restore drill (scratch D1)…');
    try {
      const r = await restoreDrill(dumpPath, workdir);
      if (r.tables !== stats.tables) throw new Error(`drill imported ${r.tables} tables, dump has ${stats.tables}`);
      drill = { ran: true, tables: r.tables, oversized: r.oversized, error: null };
      console.log(`db-backup: drill ok tables=${r.tables} skippedRows=${r.oversized.rows} (over D1's 100 KB statement cap)`);
    } catch (e) {
      drill = { ran: true, tables: null, error: String((e && e.message) || e).slice(0, 300) };
      console.error(`db-backup: drill FAILED: ${drill.error}`);
    }
  }

  // Manifest beside every dump + latest pointer (plain overwrite, never deletes).
  const manifest = {
    date: istDate, status: 'ok', db: DB_NAME,
    dumpBytes: stats.bytes, bytes: fs.statSync(gzPath).size, sha256: sha,
    tables: stats.tables, inserts: stats.inserts,
    integrity: replay ? replay.integrity : 'skipped',
    retention, lifecycle, weeklyKey, monthlyKey, yearlyKey, kv, drill,
    finishedAt: new Date().toISOString(), ms: Date.now() - t0,
  };
  const manifestPath = path.join(workdir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  put(`daily/${istDate}.json`, manifestPath, 'application/json');
  put('latest.json', manifestPath, 'application/json');

  // Backup log in D1 Setting — GET /api/settings surfaces it as preview.backup.
  const updatedAt = new Date().toISOString();
  const sqlEscape = (s) => String(s).replace(/'/g, "''");
  const compact = JSON.stringify(manifest);
  const sqlPath = path.join(workdir, 'backup-log.sql');
  fs.writeFileSync(sqlPath, [
    `INSERT INTO Setting(key, value, updatedAt) VALUES('db:backup:latest', '${sqlEscape(compact)}', '${updatedAt}') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt;`,
    `INSERT INTO Setting(key, value, updatedAt) VALUES('db:backup:${istDate}', '${sqlEscape(compact)}', '${updatedAt}') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt;`,
  ].join('\n'));
  wrangler(['d1', 'execute', DB_NAME, '--remote', '--file', sqlPath]);

  fs.rmSync(workdir, { recursive: true, force: true });
  console.log(`db-backup: OK date=${istDate} tables=${stats.tables} inserts=${stats.inserts} bytes=${manifest.bytes} sha=${sha.slice(0, 12)} weekly=${weeklyKey ? 'yes' : 'no'} monthly=${monthlyKey ? 'yes' : 'no'} yearly=${yearlyKey ? 'yes' : 'no'} lifecycle=${lifecycle.applied ? 'applied' : 'failed'} kv=${kv.backedUp ? kv.keys : 'no'} drill=${drill.ran ? (drill.error ? 'failed' : 'yes') : 'no'} ms=${Date.now() - t0}`);

  if (drill.error) throw new Error(`backup published but the monthly restore drill failed: ${drill.error}`);
}

main().catch((e) => {
  console.error(`db-backup: FAILED: ${String((e && e.message) || e).slice(0, 500)}`);
  process.exit(1);
});
