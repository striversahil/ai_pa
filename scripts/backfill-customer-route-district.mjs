#!/usr/bin/env node
/**
 * backfill-customer-route-district.mjs — fill core_customer.district from each
 * row's City (`cityVerified`, else `cityZoho`) using the field route map.
 *
 * The resolver is founder-os_backend/src/modules/campaigns/route.ts (bundled
 * here, never re-implemented): exact route spelling → "(alias)" in brackets →
 * the alias table → the same name on another zone's route. A city the route
 * map cannot place is LEFT BLANK and listed in the report — never guessed.
 * Lead Generation campaigns order clients by this district's first stop on
 * their zone's route (unplaced clients are called last).
 *
 * Usage:
 *   node scripts/backfill-customer-route-district.mjs                  # dry run
 *   node scripts/backfill-customer-route-district.mjs --apply          # fill blank districts only
 *   node scripts/backfill-customer-route-district.mjs --apply --force  # also overwrite a stored district
 *   node scripts/backfill-customer-route-district.mjs --out=/tmp/route-report.json
 *
 * Needs CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID in the environment.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BACKEND = join(ROOT, 'founder-os_backend');
const DB = 'waba-worker';
const args = new Set(process.argv.slice(2));
const APPLY = args.has('--apply');
const FORCE = args.has('--force');
const outArg = process.argv.slice(2).find((a) => a.startsWith('--out='));
const REPORT_PATH = outArg ? outArg.slice('--out='.length) : '';

const sqlString = (v) => "'" + String(v ?? '').replace(/'/g, "''") + "'";

function wrangler(argv) {
  return execFileSync('npx', ['wrangler', ...argv], {
    cwd: BACKEND, encoding: 'utf8', maxBuffer: 100 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function rowsOf(output) {
  const start = output.indexOf('[');
  if (start < 0) throw new Error('Wrangler returned no JSON rows');
  const out = [];
  for (const part of JSON.parse(output.slice(start))) if (Array.isArray(part?.results)) out.push(...part.results);
  return out;
}

async function loadResolver() {
  const { build } = createRequire(join(BACKEND, 'package.json'))('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'route-district-'));
  const outfile = join(dir, 'route.mjs');
  await build({
    entryPoints: [join(BACKEND, 'src', 'modules', 'campaigns', 'route.ts')],
    bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outfile).href);
  rmSync(dir, { recursive: true, force: true });
  return mod.resolveRouteDistrict;
}

async function main() {
  const resolve = await loadResolver();
  process.stderr.write('Reading core_customer from D1 (remote)…\n');
  const rows = rowsOf(wrangler(['d1', 'execute', DB, '--remote', '--json', '--command',
    `SELECT id, zone, state, district, COALESCE(NULLIF(TRIM(cityVerified), ''), TRIM(cityZoho), '') AS city FROM core_customer ORDER BY id`]));
  if (rows.length === 0) throw new Error('No customer rows returned — refusing to report success');

  const byDistrict = new Map();
  const stats = { scanned: rows.length, onRoute: 0, otherZone: 0, unplaced: 0, noCity: 0, preserved: 0, unchanged: 0 };
  const unplaced = new Map();
  for (const row of rows) {
    const city = String(row.city ?? '').trim();
    if (!city) { stats.noCity++; continue; }
    const match = resolve(row.zone, city);
    if (!match.district) {
      stats.unplaced++;
      const key = `${row.zone} · ${row.state} · ${city}`;
      unplaced.set(key, (unplaced.get(key) ?? 0) + 1);
      continue;
    }
    if (Number.isFinite(match.rank)) stats.onRoute++; else stats.otherZone++;
    const existing = String(row.district ?? '').trim();
    if (existing === match.district) { stats.unchanged++; continue; }
    if (existing && !FORCE) { stats.preserved++; continue; }
    if (!byDistrict.has(match.district)) byDistrict.set(match.district, []);
    byDistrict.get(match.district).push(String(row.id));
  }
  const changed = [...byDistrict.values()].reduce((n, ids) => n + ids.length, 0);
  const summary = {
    generatedAt: new Date().toISOString(), applied: APPLY, force: FORCE, ...stats, changed,
    districts: byDistrict.size,
    unplacedCities: [...unplaced.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n}\t${k}`),
  };
  process.stdout.write(JSON.stringify({ ...summary, unplacedCities: summary.unplacedCities.slice(0, 25) }, null, 2) + '\n');
  if (REPORT_PATH) writeFileSync(REPORT_PATH, JSON.stringify(summary, null, 2) + '\n');
  if (!APPLY) { process.stderr.write('Dry run only — pass --apply to write.\n'); return; }
  if (changed === 0) { process.stderr.write('Nothing to write.\n'); return; }

  const lines = [];
  for (const [district, ids] of byDistrict) {
    for (let i = 0; i < ids.length; i += 200) {
      const slice = ids.slice(i, i + 200).map(sqlString).join(',');
      const guard = FORCE ? '' : ` AND TRIM(COALESCE(district, '')) = ''`;
      lines.push(`UPDATE core_customer SET district = ${sqlString(district)} WHERE id IN (${slice})${guard};`);
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'route-district-sql-'));
  const file = join(dir, 'backfill.sql');
  writeFileSync(file, lines.join('\n') + '\n');
  process.stderr.write(`Writing ${changed} district rows (${lines.length} statements) to D1…\n`);
  try {
    execFileSync('npx', ['wrangler', 'd1', 'execute', DB, '--remote', '--file', file], { cwd: BACKEND, stdio: 'inherit' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  process.stderr.write(`Backfill applied: ${changed} rows.\n`);
}

main().catch((e) => {
  process.stderr.write('Route district backfill failed: ' + (e?.message || e) + '\n');
  process.exit(1);
});
