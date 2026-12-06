#!/usr/bin/env node
/**
 * backfill-customer-country.mjs — fill core_customer.country from each row's
 * OWN evidence. This is deliberately a script, not a migration: the mapping can
 * be reviewed, re-run and audited without re-seeding the book.
 *
 * Evidence order (backend countries.ts is the single resolver; this script
 * bundles that exact module so there is no second implementation):
 *   1. domestic zone (North/Central/East/West & South) → India
 *   2. state/province or customer-type qualifier
 *   3. the first address naming exactly one country
 *   4. an unambiguous international calling code
 *   5. a country-code email TLD
 *   6. otherwise Unknown — never a guess
 *
 * Usage:
 *   node scripts/backfill-customer-country.mjs                       # dry run
 *   node scripts/backfill-customer-country.mjs --apply               # write (fills blanks + replaces Unknown)
 *   node scripts/backfill-customer-country.mjs --apply --force       # also overwrite a real stored country
 *   node scripts/backfill-customer-country.mjs --out=/tmp/report.json
 *
 * Requires the normal Cloudflare credentials in the environment. The DDL
 * migration (0215_customer_country.sql) must have been applied first.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DB = 'waba-worker';
const args = new Set(process.argv.slice(2));
const APPLY = args.has('--apply');
const FORCE = args.has('--force');
const outArg = process.argv.slice(2).find((arg) => arg.startsWith('--out='));
const REPORT_PATH = outArg ? outArg.slice('--out='.length) : '';

function sqlString(value) {
  return "'" + String(value ?? '').replace(/'/g, "''") + "'";
}

function parseWranglerJson(output) {
  const start = output.indexOf('[');
  if (start < 0) throw new Error('Wrangler returned no JSON rows');
  const parsed = JSON.parse(output.slice(start));
  const rows = [];
  for (const part of parsed) {
    if (Array.isArray(part?.results)) rows.push(...part.results);
    else if (Array.isArray(part)) rows.push(...part);
  }
  return rows;
}

function runWrangler(args) {
  return execFileSync('npx', ['wrangler', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 100 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function listOf(value) {
  try {
    const parsed = JSON.parse(String(value ?? '[]') || '[]');
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

async function loadResolver() {
  // esbuild lives in the backend workspace, not at the repo root.
  const backendRequire = createRequire(join(ROOT, 'founder-os_backend', 'package.json'));
  const { build } = backendRequire('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'customer-country-'));
  const outfile = join(dir, 'resolver.mjs');
  await build({
    entryPoints: [join(ROOT, 'founder-os_backend', 'src', 'modules', 'master-data', 'countries.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outfile).href);
  rmSync(dir, { recursive: true, force: true });
  return mod.resolveCustomerCountry;
}

async function main() {
  const resolveCustomerCountry = await loadResolver();
  const query = [
    'SELECT "id", "companyName", "status", "zone", "state", "country", "customerTypeTag",',
    '"billingAddress", "shippingAddress", "officeAddress", "factoryAddress",',
    '"phonesJson", "emailsJson"',
    'FROM "core_customer" WHERE "status" <> \'DELETED\' ORDER BY "id"',
  ].join(' ');
  process.stderr.write('Reading core_customer from D1 (remote)…\n');
  const rows = parseWranglerJson(runWrangler([
    'd1', 'execute', DB, '--remote', '--json', '--command', query,
  ]));
  if (rows.length === 0) throw new Error('No live customer rows returned — refusing to report success');

  const byCountry = {};
  const bySource = {};
  const updates = [];
  const preserved = [];
  const unknown = [];
  const samples = [];

  for (const row of rows) {
    const existing = String(row.country ?? '').trim();
    const phones = listOf(row.phonesJson);
    const emails = listOf(row.emailsJson);
    const addresses = [row.billingAddress, row.shippingAddress, row.officeAddress, row.factoryAddress];
    const resolution = resolveCustomerCountry({
      zone: row.zone,
      state: row.state,
      typeTag: row.customerTypeTag,
      addresses,
      phones,
      emails,
    });
    byCountry[resolution.country] = (byCountry[resolution.country] ?? 0) + 1;
    bySource[resolution.source] = (bySource[resolution.source] ?? 0) + 1;

    const isKnown = existing && existing !== 'Unknown';
    if (isKnown && !FORCE) {
      preserved.push(row.id);
      continue;
    }
    if (existing === resolution.country) continue;
    updates.push({ id: row.id, country: resolution.country, previous: existing });
    if (resolution.country === 'Unknown') {
      const sample = {
        id: row.id,
        company: row.companyName,
        zone: row.zone,
        state: row.state,
        typeTag: row.customerTypeTag,
        phone: phones[0] ?? '',
        email: emails[0] ?? '',
      };
      unknown.push(sample);
      if (samples.length < 15) samples.push(sample);
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    applied: APPLY,
    force: FORCE,
    scanned: rows.length,
    changed: updates.length,
    preservedKnown: preserved.length,
    unknown: unknown.length,
    byCountry: Object.fromEntries(Object.entries(byCountry).sort((a, b) => b[1] - a[1])),
    bySource: Object.fromEntries(Object.entries(bySource).sort((a, b) => b[1] - a[1])),
    unknownRows: unknown,
  };

  process.stdout.write(JSON.stringify({
    ...summary,
    unknownRows: undefined,
    unknownSamples: samples,
  }, null, 2) + '\n');

  if (REPORT_PATH) {
    writeFileSync(REPORT_PATH, JSON.stringify(summary, null, 2) + '\n');
    process.stderr.write('Report: ' + REPORT_PATH + '\n');
  }

  if (!APPLY) {
    process.stderr.write('Dry run only — pass --apply to write.\n');
    return;
  }
  if (updates.length === 0) {
    process.stderr.write('Nothing to write.\n');
    return;
  }

  const dir = mkdtempSync(join(tmpdir(), 'customer-country-sql-'));
  const file = join(dir, 'backfill.sql');
  const lines = updates.map((update) => {
    const guard = FORCE ? '' : ' AND (country IS NULL OR country = \'\' OR country = \'Unknown\')';
    return 'UPDATE "core_customer" SET "country" = ' + sqlString(update.country)
      + ' WHERE "id" = ' + sqlString(update.id) + guard + ';';
  });
  writeFileSync(file, lines.join('\n') + '\n');
  process.stderr.write('Writing ' + updates.length + ' country rows to D1…\n');
  try {
    execFileSync('npx', ['wrangler', 'd1', 'execute', DB, '--remote', '--file', file], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: 'inherit',
      maxBuffer: 100 * 1024 * 1024,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  process.stderr.write('Backfill applied: ' + updates.length + ' rows.\n');
}

main().catch((error) => {
  process.stderr.write('Country backfill failed: ' + (error?.message || error) + '\n');
  process.exit(1);
});
