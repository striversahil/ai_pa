#!/usr/bin/env node
// staging-clone.mjs — refresh the staging D1 from production's latest verified
// backup (R2 founder-os-db-backups/latest.sql.gz), then apply pending branch
// migrations and sanitize staging-only side effects.
//
// Login survives: AuthUser / AuthRole* / AuthScope tables are cloned. Sessions
// are cleared so old production session ids are not valid on staging; a fresh
// Google login on the staging origin recreates the session (same OAuth client,
// staging redirect URI).
//
// Usage: node scripts/staging-clone.mjs --db waba-worker-staging [--from <key>]
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createReadStream, createWriteStream, mkdirSync, rmSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPendingMigrations } from './apply-migrations.mjs';

const require = createRequire(import.meta.url);
const { reorderDump } = require('./db-restore-sql.js');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BACKEND = join(ROOT, 'founder-os_backend');
const BUCKET = 'founder-os-db-backups';
const WRANGLER = ['npx', '--yes', 'wrangler@4'];
const MAX_SQL_BYTES = 95_000;

function arg(flag, fallback = '') {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? (process.argv[i + 1] || fallback) : fallback;
}

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { cwd: BACKEND, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...opts });
}
const wrangler = (args, opts = {}) => sh(WRANGLER[0], [...WRANGLER.slice(1), ...args], opts);
const esc = (s) => String(s).replace(/'/g, "''");
const ident = (s) => '"' + String(s).replace(/"/g, '""') + '"';

function sqlJson(db, sql) {
  const parsed = JSON.parse(wrangler(['d1', 'execute', db, '--remote', '--json', '--command', sql]));
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  const rows = [];
  for (const item of arr) if (Array.isArray(item?.results)) rows.push(...item.results);
  return rows;
}

function execSql(db, sql, { allowFail = false, label = '' } = {}) {
  try {
    return wrangler(['d1', 'execute', db, '--remote', '--command', sql]);
  } catch (e) {
    if (allowFail) {
      console.log(`staging-clone: optional sanitize skipped${label ? ` (${label})` : ''}`);
      return '';
    }
    throw e;
  }
}

function migrationBaselineForBackup(backupTime) {
  const baselinePath = join(BACKEND, 'migrations', 'ledger-baseline.txt');
  let names = [];
  try { names = readFileSync(baselinePath, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean); } catch { return null; }
  const cutoff = Date.parse(backupTime || '');
  if (!Number.isFinite(cutoff)) return null;
  const keep = [];
  for (const name of names) {
    let committed = NaN;
    try {
      committed = Date.parse(execFileSync('git', ['log', '-1', '--format=%cI', '--', join('founder-os_backend', 'migrations', name)], {
        cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      }).trim());
    } catch { /* git unavailable */ }
    if (!Number.isFinite(committed) || committed <= cutoff) keep.push(name);
  }
  console.log(`staging-clone: backup ${backupTime} predates ledger; seeding ${keep.length}/${names.length} baseline migrations`);
  return keep;
}

async function main() {
  const db = arg('--db', process.env.STAGING_D1 || 'waba-worker-staging');
  const key = arg('--from', 'latest.sql.gz');
  const work = arg('--workdir', process.env.RUNNER_TEMP || '/tmp/opencode') + `/staging-clone-${Date.now()}`;
  mkdirSync(work, { recursive: true });
  try {
    const gzPath = join(work, 'dump.sql.gz');
    const dumpPath = join(work, 'dump.sql');
    const orderedPath = join(work, 'ordered.sql');
    const manifestPath = join(work, 'manifest.json');

    console.log(`staging-clone: downloading ${BUCKET}/${key}…`);
    wrangler(['r2', 'object', 'get', `${BUCKET}/${key}`, '--file', gzPath, '--remote']);
    let manifest = null;
    if (key === 'latest.sql.gz') {
      try {
        wrangler(['r2', 'object', 'get', `${BUCKET}/latest.json`, '--file', manifestPath, '--remote']);
        manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      } catch { /* manifest is informational */ }
    }
    console.log(`staging-clone: backup ${gzPath} (${Math.round(statSync(gzPath).size / 1048576)} MB)${manifest ? ` date=${manifest.date}` : ''}`);
    await pipeline(createReadStream(gzPath), createGunzip(), createWriteStream(dumpPath));

    console.log('staging-clone: reordering dump for D1 import…');
    const ordered = await reorderDump(dumpPath, orderedPath, { maxSqlBytes: MAX_SQL_BYTES });
    console.log(`staging-clone: ordered dump data lines=${ordered.data || 0} skippedOversized=${ordered.oversized?.rows || 0}`);
    if (manifest?.drill?.oversized?.rows != null) {
      console.log(`staging-clone: backup manifest oversized rows=${manifest.drill.oversized.rows} (D1 100KB statement cap)`);
    }

    console.log(`staging-clone: clearing ${db} schema…`);
    const objects = sqlJson(db, "SELECT type, name, sql FROM sqlite_master WHERE type IN ('view','trigger','table') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'");
    const viewNames = objects.filter((o) => o.type === 'view').map((o) => o.name);
    const triggerNames = objects.filter((o) => o.type === 'trigger').map((o) => o.name);
    // D1 refuses PRAGMA foreign_keys=OFF; drop child tables before parents
    // (SQLite schema validation fails if a FK parent disappears first).
    const tableRows = objects.filter((o) => o.type === 'table');
    const tableNames = tableRows.map((o) => o.name);
    const nameSet = new Set(tableNames);
    const deps = new Map();
    for (const row of tableRows) {
      const refs = new Set([...String(row.sql || '').matchAll(/REFERENCES\s+"?([A-Za-z0-9_]+)"?/gi)].map((m) => m[1]));
      deps.set(row.name, new Set([...refs].filter((x) => nameSet.has(x) && x !== row.name)));
    }
    const dropOrder = [];
    const remaining = new Set(tableNames);
    while (remaining.size) {
      const ready = [...remaining].filter((n) => ![...remaining].some((m) => m !== n && deps.get(m)?.has(n)));
      const batch = ready.length ? ready : [remaining.values().next().value];
      for (const n of batch) { dropOrder.push(n); remaining.delete(n); }
    }
    const dropSql = [
      ...viewNames.map((n) => `DROP VIEW IF EXISTS ${ident(n)};`),
      ...triggerNames.map((n) => `DROP TRIGGER IF EXISTS ${ident(n)};`),
      ...dropOrder.map((n) => `DROP TABLE IF EXISTS ${ident(n)};`),
    ].join('\n');
    if (dropSql) {
      const dropPath = join(work, 'drop.sql');
      writeFileSync(dropPath, dropSql);
      wrangler(['d1', 'execute', db, '--remote', '--file', dropPath]);
    }

    console.log(`staging-clone: importing dump into ${db}…`);
    wrangler(['d1', 'execute', db, '--remote', '--file', orderedPath]);

    const tables = sqlJson(db, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")[0]?.n;
    const users = sqlJson(db, 'SELECT COUNT(*) AS n FROM "auth_user"')[0]?.n;
    console.log(`staging-clone: imported tables=${tables} authUsers=${users}`);

    // Branch migrations newer than the backup (checkout being tested).
    // If the backup predates the ledger table, seed it with only the baseline
    // migrations that existed when the backup was taken (commit time <= the
    // backup's finishedAt); newer migration files are then applied below.
    const seedNames = migrationBaselineForBackup(manifest?.finishedAt || manifest?.date || '');
    applyPendingMigrations({ db, seedNames, log: console.log });

    // Sanitize staging-only side effects; keep auth users/roles/scopes.
    console.log('staging-clone: sanitizing staging sessions + outbound credentials…');
    execSql(db, 'DELETE FROM "auth_session"', { allowFail: true, label: 'auth_session' });
    execSql(db, `UPDATE "Setting" SET "value" = '' WHERE "key" = 'ai:providers' OR lower("key") LIKE '%token%' OR lower("key") LIKE '%secret%'`, { allowFail: true, label: 'Setting' });
    execSql(db, `UPDATE "hlp_integration_instance" SET "enabled" = 0, "encryptedSecrets" = '', "configJson" = '{}'`, { allowFail: true, label: 'integration instances' });
    execSql(db, `UPDATE "Token" SET "token" = ''`, { allowFail: true, label: 'Token' });
    execSql(db, `UPDATE "MarketingCampaign" SET "enabled" = 0, "status" = 'paused' WHERE "status" = 'active'`, { allowFail: true, label: 'MarketingCampaign' });
    execSql(db, `DELETE FROM "auth_session"`, { allowFail: true, label: 'auth_session cleanup' });

    console.log(`staging-clone: done db=${db} backupDate=${manifest?.date || 'unknown'}`);
  } finally {
    try { rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

main().catch((e) => {
  console.error(`staging-clone: FAILED: ${String(e?.message || e).slice(0, 500)}`);
  process.exit(1);
});
