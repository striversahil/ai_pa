#!/usr/bin/env node
/**
 * seed-sales-region-districts.mjs — initial fill for SalesRegion.districts.
 *
 * Seeds each region's ordered district list from the bundled zone routes
 * (R1 North, R2 Central, R3 East, R4 West & South), resolving the few
 * districts that appear on two legacy routes by existing Customer Master
 * region majority, then appends any book-only districts to their majority
 * region. Dry-run by default; --apply writes to remote D1.
 *
 * Usage:
 *   node scripts/seed-sales-region-districts.mjs
 *   node scripts/seed-sales-region-districts.mjs --apply
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BACKEND = join(ROOT, 'founder-os_backend');
const DB = 'waba-worker';
const APPLY = process.argv.includes('--apply');
const ROUTE = JSON.parse(readFileSync(join(BACKEND, 'src/modules/campaigns/route-districts.json'), 'utf8'));
const ZONE_BY_REGION = { R1: 'North', R2: 'Central', R3: 'East', R4: 'West & South' };
const CODES = ['R1', 'R2', 'R3', 'R4'];
const key = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

function wrangler(argv) {
  return execFileSync('npx', ['wrangler', ...argv], {
    cwd: BACKEND, encoding: 'utf8', maxBuffer: 200 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
}
function rowsOf(output) {
  const start = output.indexOf('[');
  if (start < 0) return [];
  const out = [];
  for (const part of JSON.parse(output.slice(start))) if (Array.isArray(part?.results)) out.push(...part.results);
  return out;
}
const readRows = (sql) => rowsOf(wrangler(['d1', 'execute', DB, '--remote', '--json', '--command', sql]));
const sqlString = (v) => "'" + String(v ?? '').replace(/'/g, "''") + "'";

function main() {
  const customers = readRows(`SELECT TRIM(district) AS d, TRIM(COALESCE(region, '')) AS r FROM core_customer WHERE ("status" IS NULL OR "status" <> 'DELETED') AND TRIM(COALESCE(district, '')) <> ''`);
  const votes = new Map();
  for (const row of customers) {
    const d = String(row.d ?? '').trim();
    const r = String(row.r ?? '').trim().toUpperCase();
    if (!d) continue;
    const k = key(d);
    if (!votes.has(k)) votes.set(k, { name: d, counts: {}, total: 0 });
    const v = votes.get(k);
    v.total += 1;
    if (CODES.includes(r)) v.counts[r] = (v.counts[r] ?? 0) + 1;
  }

  // 1. Zone route sequences, first-seen unique.
  const zoneLists = new Map();
  const zoneOf = new Map();
  for (const [region, zone] of Object.entries(ZONE_BY_REGION)) {
    const list = [];
    const seen = new Set();
    for (const d of ROUTE[zone] ?? []) {
      const k = key(d);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      list.push(d);
      if (!zoneOf.has(k)) zoneOf.set(k, []);
      zoneOf.get(k).push(region);
    }
    zoneLists.set(region, list);
  }

  const assigned = new Map(); // key -> region
  const overlaps = [];
  for (const [k, regions] of zoneOf) {
    if (regions.length === 1) { assigned.set(k, regions[0]); continue; }
    const v = votes.get(k);
    const counts = v?.counts ?? {};
    const best = CODES.map((code) => ({ code, n: counts[code] ?? 0 })).sort((a, b) => b.n - a.n)[0];
    const pick = best.n > 0 ? best.code : regions[0];
    overlaps.push({ district: v?.name ?? k, zones: regions.join(','), votes: JSON.stringify(counts), picked: pick });
    assigned.set(k, pick);
  }

  // 2. Ordered lists from each region's own zone route, filtered by owner.
  const lists = {};
  for (const code of CODES) {
    lists[code] = (zoneLists.get(code) ?? []).filter((d) => assigned.get(key(d)) === code);
  }
  // Overlap districts assigned to a region they did not belong to in that zone's list:
  for (const [k, code] of assigned) {
    if (!ROUTE[ZONE_BY_REGION[code]]?.some((d) => key(d) === k)) {
      const name = votes.get(k)?.name ?? k;
      if (!lists[code].some((d) => key(d) === k)) lists[code].push(name);
    }
  }

  // 3. Book-only districts (not on any route) → majority region, appended.
  const unassigned = [];
  for (const [k, v] of votes) {
    if (zoneOf.has(k)) continue;
    if (Object.keys(v.counts).length === 0) { unassigned.push({ district: v.name, count: v.total }); continue; }
    const best = CODES.map((code) => ({ code, n: v.counts[code] ?? 0 })).sort((a, b) => b.n - a.n)[0];
    if (!lists[best.code].some((d) => key(d) === k)) lists[best.code].push(v.name);
  }

  const before = readRows(`SELECT code, districts FROM "SalesRegion" ORDER BY "order"`);
  const existing = new Map(before.map((r) => [String(r.code), String(r.districts ?? '[]')]));
  const report = {
    generatedAt: new Date().toISOString(), applied: APPLY,
    regions: Object.fromEntries(CODES.map((c) => [c, { count: lists[c].length, preview: lists[c].slice(0, 8) }])),
    overlaps, unassigned,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!APPLY) { console.error('Dry run only — pass --apply to write.'); return; }

  const statements = CODES.map((code) => {
    const next = JSON.stringify(lists[code]);
    if (existing.get(code) === next) return '';
    return `UPDATE "SalesRegion" SET districts = ${sqlString(next)}, updatedAt = ${sqlString(new Date().toISOString())} WHERE code = ${sqlString(code)};`;
  }).filter(Boolean);
  if (!statements.length) { console.error('Nothing to write.'); return; }
  statements.push(`INSERT INTO "CacheGen" (k, gen) VALUES ('', 1) ON CONFLICT(k) DO UPDATE SET gen = gen + 1;`);
  execFileSync('npx', ['wrangler', 'd1', 'execute', DB, '--remote', '--command', statements.join('\n')], { cwd: BACKEND, stdio: 'inherit' });
  console.error(`Seeded ${CODES.length} regions.`);
}
main();
