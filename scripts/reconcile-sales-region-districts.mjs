#!/usr/bin/env node
/**
 * reconcile-sales-region-districts.mjs — reconcile the Sales Head district
 * travel sequence + state fallback lists against the live India geography map.
 *
 * Keeps the existing travel order, moves misplaced districts to their
 * geography region (e.g. Daman R2 → R4), fixes old spellings, removes duplicate
 * aliases, syncs SalesRegion.states, audits the change and updates affected
 * customer regions. Linked quotes/estimates/orders are propagated afterwards by
 * `scripts/backfill-region-from-customer.mjs --apply`.
 *
 * Usage:
 *   node scripts/reconcile-sales-region-districts.mjs            # dry run
 *   node scripts/reconcile-sales-region-districts.mjs --apply    # write to D1
 *   node scripts/reconcile-sales-region-districts.mjs --out=/tmp/report.json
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
const APPLY = process.argv.includes('--apply');
const outArg = process.argv.find((a) => a.startsWith('--out='));
const REPORT_PATH = outArg ? outArg.slice('--out='.length) : '';
const ACTOR = { id: '', name: 'District geography reconciliation' };

function wrangler(argv) {
  return execFileSync('npx', ['wrangler', ...argv], {
    cwd: BACKEND, encoding: 'utf8', maxBuffer: 200 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
}
function rowsOf(output) {
  const start = output.indexOf('[');
  if (start < 0) throw new Error('Wrangler returned no JSON rows');
  const out = [];
  for (const part of JSON.parse(output.slice(start))) if (Array.isArray(part?.results)) out.push(...part.results);
  return out;
}
const readRows = (sql) => rowsOf(wrangler(['d1', 'execute', DB, '--remote', '--json', '--command', sql]));
const parseList = (raw) => {
  try { const v = JSON.parse(String(raw ?? '[]')); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
};
const sqlString = (v) => "'" + String(v ?? '').replace(/'/g, "''") + "'";

async function bundleModule(rel) {
  const { build } = createRequire(join(BACKEND, 'package.json'))('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'district-reconcile-'));
  const outfile = join(dir, 'mod.mjs');
  await build({ entryPoints: [join(BACKEND, rel)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  const mod = await import(pathToFileURL(outfile).href);
  rmSync(dir, { recursive: true, force: true });
  return mod;
}

function sqlLiteral(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  return sqlString(v);
}
function bindSql(sql, args) {
  let i = 0;
  return String(sql).replace(/\?/g, () => sqlLiteral(args[i++]));
}
/** Render one core-log entry to SQL through the ONE shared core-log writer. */
function logSql(logStatement, entry) {
  let captured = null;
  const db = {
    prepare(sql) {
      return { bind(...args) { captured = { sql, args }; return {}; } };
    },
  };
  logStatement(db, entry);
  if (!captured) throw new Error('core_log statement was not built');
  return bindSql(captured.sql, captured.args) + ';';
}

const chunk = (list, n) => { const out = []; for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; };

async function main() {
  const geoModule = await bundleModule('src/modules/sales-regions/district-geography.ts');
  const policy = await bundleModule('src/modules/sales-regions/region-policy.ts');
  const coreLog = await bundleModule('src/shared/core-log.ts');

  process.stderr.write('Reading remote D1 (SalesRegion, SalesGeoState, core_customer)…\n');
  const regionRows = readRows(`SELECT code, states, districts, active, "order" FROM "SalesRegion" ORDER BY "order"`);
  const geoRows = readRows(`SELECT stateKey, state, rawState, isUniqueAmongRegion, regions, cityCount, pincodeCount, payload, updatedAt, updatedBy FROM "SalesGeoState" ORDER BY state`);
  const customers = readRows(`SELECT id, COALESCE(NULLIF(TRIM(displayName), ''), companyName, '') AS label, country, state, district, pincode, region FROM core_customer WHERE ("status" IS NULL OR "status" <> 'DELETED')`);
  if (!regionRows.length) throw new Error('No SalesRegion rows found');
  if (!geoRows.length) throw new Error('No SalesGeoState rows found — save the geography map first');

  const geoStates = geoRows.map((row) => ({
    stateKey: String(row.stateKey ?? ''),
    state: String(row.state ?? ''),
    rawState: String(row.rawState ?? row.state ?? ''),
    isUniqueAmongRegion: row.isUniqueAmongRegion === 1 || row.isUniqueAmongRegion === true,
    regions: parseList(row.regions),
    payload: (() => { try { const v = JSON.parse(String(row.payload ?? '[]')); return Array.isArray(v) ? v : []; } catch { return []; } })(),
    cityCount: Number(row.cityCount ?? 0) || 0,
    pincodeCount: Number(row.pincodeCount ?? 0) || 0,
    updatedAt: String(row.updatedAt ?? ''),
    updatedBy: String(row.updatedBy ?? ''),
  }));
  const input = regionRows.map((row) => ({
    code: String(row.code),
    districts: parseList(row.districts),
    states: parseList(row.states),
  }));
  const result = geoModule.reconcileDistrictCatalog(input, geoStates);
  const nextCatalog = input.map((r, i) => ({
    code: r.code,
    states: result.states[r.code] ?? r.states,
    districts: result.regions[r.code] ?? r.districts,
    active: regionRows[i]?.active !== 0 && regionRows[i]?.active !== false,
  }));

  const customerUpdates = [];
  for (const c of customers) {
    const next = policy.regionForCustomer(
      { country: c.country, state: c.state, district: c.district, pincode: c.pincode },
      nextCatalog,
      geoStates,
    );
    if (String(c.region ?? '') !== next) {
      customerUpdates.push({
        id: String(c.id), label: String(c.label ?? ''),
        before: String(c.region ?? ''), after: next,
        district: String(c.district ?? ''), state: String(c.state ?? ''),
      });
    }
  }
  const byRegion = (districtsResult) => Object.fromEntries(input.map((r) => [r.code, (districtsResult[r.code] ?? []).length]));
  const summary = {
    generatedAt: new Date().toISOString(),
    applied: APPLY,
    counts: { before: byRegion(Object.fromEntries(input.map((r) => [r.code, r.districts]))), after: byRegion(result.regions) },
    changedRegions: result.changedRegions,
    changedStateRegions: result.changedStateRegions,
    moved: result.moved,
    renamed: result.renamed,
    duplicatesRemoved: result.duplicatesRemoved,
    unmatched: result.unmatched,
    states: Object.fromEntries(input.map((r) => [r.code, { before: r.states, after: result.states[r.code] ?? [] }])),
    customers: {
      total: customers.length,
      changed: customerUpdates.length,
      samples: customerUpdates.slice(0, 40),
      daman: customerUpdates.filter((u) => /daman/i.test(u.district)),
    },
  };
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  if (REPORT_PATH) writeFileSync(REPORT_PATH, JSON.stringify(summary, null, 2) + '\n');
  if (!APPLY) { process.stderr.write('Dry run only — pass --apply to write.\n'); return; }
  if (result.unmatched.length) {
    throw new Error(`Refusing to apply: ${result.unmatched.length} district(s) are not in the geography map`);
  }
  if (!result.changedRegions.length && !result.changedStateRegions.length && !customerUpdates.length) {
    process.stderr.write('Already reconciled — nothing to write.\n');
    return;
  }

  const iso = new Date().toISOString();
  const lines = [];
  const changedCodes = [...new Set([...result.changedRegions, ...result.changedStateRegions])];
  for (const code of changedCodes) {
    lines.push(
      `UPDATE "SalesRegion" SET districts = ${sqlString(JSON.stringify(result.regions[code] ?? []))}, ` +
      `states = ${sqlString(JSON.stringify(result.states[code] ?? []))}, ` +
      `updatedBy = ${sqlString(ACTOR.name)}, updatedAt = ${sqlString(iso)} WHERE code = ${sqlString(code)};`,
    );
  }
  lines.push(logSql(coreLog.logStatement, {
    domain: 'sales',
    entityType: 'sales-region',
    entityId: 'district-sequence',
    refLabel: 'Sales region district sequence',
    action: 'district-sequence-reconciled',
    eventType: 'sales.region_district_sequence_updated',
    actorId: ACTOR.id,
    actorName: ACTOR.name,
    actorType: 'SYSTEM',
    source: 'SYSTEM',
    note: 'Reconciled district sequence and fallback states against the India geography map',
    changes: {
      before: {
        districts: Object.fromEntries(input.map((r) => [r.code, r.districts])),
        states: Object.fromEntries(input.map((r) => [r.code, r.states])),
      },
      after: {
        districts: Object.fromEntries(input.map((r) => [r.code, result.regions[r.code] ?? []])),
        states: Object.fromEntries(input.map((r) => [r.code, result.states[r.code] ?? []])),
      },
      changedRegions: result.changedRegions,
      changedStateRegions: result.changedStateRegions,
      moved: result.moved,
      renamed: result.renamed,
      duplicatesRemoved: result.duplicatesRemoved,
    },
  }));
  for (const part of chunk(customerUpdates, 150)) {
    lines.push(
      'UPDATE core_customer SET region = CASE id ' +
      part.map((u) => `WHEN ${sqlString(u.id)} THEN ${sqlString(u.after)}`).join(' ') +
      ` END, updatedAt = ${sqlString(iso)} WHERE id IN (${part.map((u) => sqlString(u.id)).join(',')});`,
    );
  }
  for (const u of customerUpdates) {
    lines.push(logSql(coreLog.logStatement, {
      domain: 'master-data',
      entityType: 'customer',
      entityId: u.id,
      refLabel: u.label,
      action: 'region-derived',
      eventType: 'customer.region_updated',
      actorId: ACTOR.id,
      actorName: ACTOR.name,
      actorType: 'SYSTEM',
      source: 'SYSTEM',
      note: 'Sales region district sequence reconciled to geography',
      changes: {
        fields: ['region'],
        before: { region: u.before },
        after: { region: u.after },
        source: 'district-sequence',
      },
    }));
  }
  lines.push(`INSERT INTO "CacheGen" (k, gen) VALUES ('', 1) ON CONFLICT(k) DO UPDATE SET gen = gen + 1;`);

  const dir = mkdtempSync(join(tmpdir(), 'district-reconcile-sql-'));
  const file = join(dir, 'reconcile.sql');
  writeFileSync(file, lines.join('\n') + '\n');
  process.stderr.write(`Writing ${changedCodes.length} regions, ${customerUpdates.length} customers + audit rows to D1…\n`);
  try {
    execFileSync('npx', ['wrangler', 'd1', 'execute', DB, '--remote', '--file', file], { cwd: BACKEND, stdio: 'inherit' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  process.stderr.write('Reconciliation applied. Run scripts/backfill-region-from-customer.mjs --apply next.\n');
}

main().catch((e) => { process.stderr.write('District reconciliation failed: ' + (e?.message || e) + '\n'); process.exit(1); });
