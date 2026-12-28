#!/usr/bin/env node
// apply-migrations.mjs — ordered, recorded D1 migrations for staging/production.
//
// Production already has the historical migrations applied. The tracked
// ledger-baseline.txt pins that starting point: on first use a new
// `_applied_migrations` table is created and seeded with the baseline names;
// only migration files added after that are applied (in filename order) and
// recorded. Destructive statements are refused unless explicitly allowed.
//
//   node scripts/apply-migrations.mjs --db waba-worker-staging [--dry-run]
//   node scripts/apply-migrations.mjs --db waba-worker --allow-destructive
import { syncCapture } from '../founder-os_backend/scripts/event-capture.mjs';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BACKEND = join(ROOT, 'founder-os_backend');
const MIGRATIONS = join(BACKEND, 'migrations');
const BASELINE_FILE = join(MIGRATIONS, 'ledger-baseline.txt');
const WRANGLER = ['npx', '--yes', 'wrangler@4'];

const esc = (s) => String(s).replace(/'/g, "''");
const DESTRUCTIVE = /\bDROP\s+(?:TABLE|COLUMN)\b|\bDELETE\s+FROM\b(?![\s\S]*?\bWHERE\b)|\bTRUNCATE\b/i;

function wrangler(args, opts = {}) {
  return execFileSync(WRANGLER[0], [...WRANGLER.slice(1), ...args], {
    cwd: BACKEND,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
}

function sqlJson(db, sql) {
  const out = wrangler(['d1', 'execute', db, '--remote', '--json', '--command', sql]);
  const parsed = JSON.parse(out);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  const rows = [];
  for (const item of arr) if (Array.isArray(item?.results)) rows.push(...item.results);
  return rows;
}

function exec(db, sql) {
  wrangler(['d1', 'execute', db, '--remote', '--command', sql]);
}

function ensureCapture(db, dryRun, log) {
  syncCapture(sql => sqlJson(db, sql), sql => {
    const dir = mkdtempSync(join(tmpdir(), 'crm-capture-'));
    const file = join(dir, 'capture.sql');
    try {
      writeFileSync(file, sql);
      wrangler(['d1', 'execute', db, '--remote', '--file', file]);
    } finally {
      if (existsSync(file)) unlinkSync(file);
      rmdirSync(dir);
    }
  }, dryRun, log);
}

function baselineNames() {
  if (!existsSync(BASELINE_FILE)) return [];
  return readFileSync(BASELINE_FILE, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.endsWith('.sql'));
}

export function applyPendingMigrations({
  db,
  dryRun = false,
  allowDestructive = process.env.ALLOW_DESTRUCTIVE_MIGRATIONS === '1',
  /** Seed ledger entries when the restored backup has no ledger table yet.
   *  Defaults to ledger-baseline.txt (production bootstrap). */
  seedNames = null,
  log = console.log,
} = {}) {
  if (!db) throw new Error('apply-migrations: --db <database> is required');
  // Production migrations are human-only through Deployment Manager (GitHub
  // Actions). Local/agent shells must never apply them.
  if (db === 'waba-worker' && process.env.GITHUB_ACTIONS !== 'true') {
    throw new Error('apply-migrations: production DB migrations are human-only through Deployment Manager; local production migration is disabled');
  }
  const localFiles = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  const localSet = new Set(localFiles);

  const hasLedger = sqlJson(db, "SELECT name FROM sqlite_master WHERE type='table' AND name='_applied_migrations'").length > 0;
  if (!dryRun && !hasLedger) {
    exec(db, 'CREATE TABLE IF NOT EXISTS "_applied_migrations" ("name" TEXT PRIMARY KEY, "appliedAt" TEXT NOT NULL)');
    const seed = (seedNames || baselineNames()).filter((n) => localSet.has(n));
    if (seed.length) {
      // One statement for the whole baseline (D1 execute has no multi-call API).
      const values = seed.map((name) => `('${esc(name)}', datetime('now'))`).join(',');
      exec(db, `INSERT OR IGNORE INTO "_applied_migrations" ("name","appliedAt") VALUES ${values}`);
    }
    log(`apply-migrations: created ledger, seeded ${seed.length} baseline migration(s)`);
  }
  const applied = new Set(
    hasLedger || !dryRun
      ? sqlJson(db, 'SELECT name FROM "_applied_migrations"').map((r) => String(r.name))
      : baselineNames(),
  );
  const pending = localFiles.filter((f) => !applied.has(f));
  if (!pending.length) {
    log(`apply-migrations: ${db} up to date (${applied.size} recorded, ${localFiles.length} local)`);
    ensureCapture(db, dryRun, log);
    return { applied: [], pending: [] };
  }
  const done = [];
  for (const name of pending) {
    const file = join(MIGRATIONS, name);
    const sql = readFileSync(file, 'utf8');
    if (DESTRUCTIVE.test(sql) && !allowDestructive) {
      throw new Error(`apply-migrations: ${name} contains destructive SQL (DROP/DELETE without WHERE); re-run with --allow-destructive after review`);
    }
    if (dryRun) {
      log(`apply-migrations: would apply ${name}`);
      continue;
    }
    log(`apply-migrations: applying ${name} → ${db}`);
    wrangler(['d1', 'execute', db, '--remote', '--file', file]);
    exec(db, `INSERT OR REPLACE INTO "_applied_migrations" ("name","appliedAt") VALUES ('${esc(name)}', datetime('now'))`);
    done.push(name);
  }
  log(`apply-migrations: ${dryRun ? 'dry-run' : 'applied'} ${dryRun ? pending.length : done.length} migration(s) on ${db}`);
  ensureCapture(db, dryRun, log);
  return { applied: done, pending };
}

function arg(flag, fallback = '') {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? (process.argv[i + 1] || fallback) : fallback;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    applyPendingMigrations({
      db: arg('--db', process.env.MIGRATION_DB || ''),
      dryRun: process.argv.includes('--dry-run'),
      allowDestructive: process.argv.includes('--allow-destructive'),
    });
  } catch (e) {
    console.error(String(e?.message || e));
    process.exit(1);
  }
}
