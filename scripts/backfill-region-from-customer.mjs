#!/usr/bin/env node
/**
 * backfill-region-from-customer.mjs — derive every region from the Customer
 * Master (domestic client district → SalesRegion.districts, non-domestic state
 * fallback), fill core_quote.customerId and propagate to linked quotes,
 * estimates and dispatch orders.
 *
 * Decision 2026-12-18: a domestic client's region is its route-synced district
 * matched against the Sales Head's ordered SalesRegion.districts lists;
 * non-domestic clients fall back to SalesRegion.states. Rows that cannot be
 * linked / whose district is unassigned go to '' (Unmapped) and are reported —
 * the script never guesses a region.
 *
 * Usage:
 *   node scripts/backfill-region-from-customer.mjs                  # dry run
 *   node scripts/backfill-region-from-customer.mjs --apply          # write to D1
 *   node scripts/backfill-region-from-customer.mjs --out=/tmp/report.json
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
const sqlString = (v) => "'" + String(v ?? '').replace(/'/g, "''") + "'";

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

function readRows(sql) {
  return rowsOf(wrangler(['d1', 'execute', DB, '--remote', '--json', '--command', sql]));
}

async function bundleModule(rel) {
  const { build } = createRequire(join(BACKEND, 'package.json'))('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'region-backfill-'));
  const outfile = join(dir, 'mod.mjs');
  await build({ entryPoints: [join(BACKEND, rel)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  const mod = await import(pathToFileURL(outfile).href);
  rmSync(dir, { recursive: true, force: true });
  return mod;
}

async function loadResolver() {
  const policy = await bundleModule('src/modules/sales-regions/region-policy.ts');
  const matcher = await bundleModule('src/automations/debtors-tracker/region-map-parts/pure.ts');
  return { ...policy, ...matcher };
}

const chunk = (list, n) => { const out = []; for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; };
const groupBy = (list, keyOf) => { const m = new Map(); for (const it of list) { const k = keyOf(it); const a = m.get(k) ?? []; a.push(it); m.set(k, a); } return m; };
const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const digits = (v) => String(v ?? '').replace(/\D/g, '');
const parseList = (raw) => { try { const v = JSON.parse(String(raw ?? '[]')); return Array.isArray(v) ? v : []; } catch { return []; } };

async function main() {
  const policy = await loadResolver();
  process.stderr.write('Reading D1 (remote)…\n');
  const regions = readRows(`SELECT code, states, districts, active, "order" FROM "SalesRegion" ORDER BY "order"`);
  const geoRows = readRows(`SELECT stateKey, state, rawState, isUniqueAmongRegion, regions, cityCount, pincodeCount, payload, updatedAt, updatedBy FROM "SalesGeoState" ORDER BY state`);
  const parseArr = (raw) => { try { const v = JSON.parse(String(raw ?? '[]')); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
  const parseObjArr = (raw) => { try { const v = JSON.parse(String(raw ?? '[]')); return Array.isArray(v) ? v : []; } catch { return []; } };
  const geoStates = geoRows.map((row) => ({
    stateKey: String(row.stateKey ?? ''),
    state: String(row.state ?? ''),
    rawState: String(row.rawState ?? row.state ?? ''),
    isUniqueAmongRegion: row.isUniqueAmongRegion === 1 || row.isUniqueAmongRegion === true,
    regions: parseArr(row.regions),
    payload: parseObjArr(row.payload),
    cityCount: Number(row.cityCount ?? 0) || 0,
    pincodeCount: Number(row.pincodeCount ?? 0) || 0,
    updatedAt: String(row.updatedAt ?? ''),
    updatedBy: String(row.updatedBy ?? ''),
  }));
  const catalog = regions.length
    ? regions.map((r) => ({ code: String(r.code), states: parseArr(r.states), districts: parseArr(r.districts), active: r.active !== 0 }))
    : [];
  const customers = readRows(`SELECT id, zohoCustomerId, displayName, companyName, country, state, district, pincode, zone, region, phonesJson, emailsJson FROM core_customer WHERE ("status" IS NULL OR "status" <> 'DELETED')`);
  const links = readRows(`SELECT kind, refId, customerId FROM ClientLink WHERE customerId <> ''`);
  const enquiries = readRows(`SELECT id, estNumber FROM Enquiry`);
  const estimates = readRows(`SELECT estimateId, estimateNumber, customerName, contactPhone, contactEmail, region, status FROM "Estimate"`);
  const details = readRows(`SELECT estimateId, zohoCustomerId FROM "EstimateDetail" WHERE zohoCustomerId <> ''`);
  const quotes = readRows(`SELECT id, quoteNo, customerId, enquiryId, zohoEstimateId, clientName, contactPhone, contactEmail, region, status FROM core_quote`);
  const orders = readRows(`SELECT id, soNumber, customerId, referenceNumber, customerName, region, lifecycle, status FROM "CrmSalesOrder"`);

  // ── indexes ────────────────────────────────────────────────────────────────
  const customerById = new Map();
  const zohoToId = new Map();
  const byName = new Map();
  const byPhone = new Map();
  const byEmail = new Map();
  const addTo = (map, key, id) => { if (!key) return; const list = map.get(key) ?? []; if (!list.includes(id)) list.push(id); map.set(key, list); };
  for (const c of customers) {
    const id = String(c.id);
    const region = policy.regionForCustomer({ country: c.country, state: c.state, district: c.district, pincode: c.pincode }, catalog, geoStates);
    customerById.set(id, { ...c, region });
    if (c.zohoCustomerId) zohoToId.set(String(c.zohoCustomerId), id);
    addTo(byName, norm(c.displayName || c.companyName), id);
    addTo(byName, norm(c.companyName), id);
    for (const p of parseList(c.phonesJson)) { const d = digits(p); if (d.length >= 7) addTo(byPhone, d.slice(-10), id); }
    for (const e of parseList(c.emailsJson)) { const v = String(e || '').trim().toLowerCase(); if (v.includes('@')) addTo(byEmail, v, id); }
  }
  const unique = (set) => (set.size === 1 ? [...set][0] : '');
  const regionIndex = policy.buildRegionIndex(customers.map((c) => ({
    id: String(c.id),
    companyName: String(c.companyName ?? ''),
    displayName: String(c.displayName ?? ''),
    region: customerById.get(String(c.id))?.region ?? '',
    zone: String(c.zone ?? ''),
    state: String(c.state ?? ''),
    city: String(c.district ?? ''),
    phones: parseList(c.phonesJson).map(String),
    emails: parseList(c.emailsJson).map(String),
  })));
  const CONFIDENT = new Set(['exact', 'stripped', 'compact', 'phone', 'email', 'fuzzy', 'international']);
  const STATE_CODES = {
    UP: 'uttar pradesh', HR: 'haryana', HRY: 'haryana', CG: 'chhattisgarh', UK: 'uttarakhand', UA: 'uttarakhand',
    KL: 'kerala', RJ: 'rajasthan', MP: 'madhya pradesh', MH: 'maharashtra', WB: 'west bengal', BR: 'bihar',
    JH: 'jharkhand', OD: 'odisha', OR: 'odisha', GA: 'goa', HP: 'himachal pradesh', PB: 'punjab', KA: 'karnataka',
    TN: 'tamil nadu', TS: 'telangana', TG: 'telangana', AP: 'andhra pradesh', AS: 'assam', JK: 'jammu and kashmir',
    LA: 'ladakh', DL: 'delhi', GJ: 'gujarat', NE: 'northeast states', UT: 'uttarakhand',
  };
  const byStateName = new Map();
  for (const c of customers) {
    const id = String(c.id);
    const state = norm(c.state);
    addTo(byStateName, state + '|' + norm(c.displayName || c.companyName), id);
    addTo(byStateName, state + '|' + norm(c.companyName), id);
  }
  const matchByStateHint = (name) => {
    const m = String(name ?? '').trim().match(/^(.*?)\s*\(([A-Za-z.& ]{2,})\)\s*$/);
    if (!m) return '';
    const hint = m[2].replace(/[^A-Za-z]/g, '').toUpperCase();
    const state = STATE_CODES[hint];
    if (!state) return '';
    const base = m[1].replace(/[^a-z0-9 ]+/gi, ' ').toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|p|co|company)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const ids = new Set();
    for (const c of customers) {
      if (norm(c.state) !== state) continue;
      const raw = norm(c.displayName || c.companyName).replace(/\b(pvt|private|ltd|limited|llp|p|co|company)\b/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (raw === base) ids.add(String(c.id));
    }
    return ids.size === 1 ? [...ids][0] : '';
  };
  const matchCustomer = (name, phone, email) => {
    const ids = new Set();
    for (const id of byName.get(norm(name)) ?? []) ids.add(id);
    const d = digits(phone);
    if (d.length >= 7) for (const id of byPhone.get(d.slice(-10)) ?? []) ids.add(id);
    const e = String(email || '').trim().toLowerCase();
    if (e.includes('@')) for (const id of byEmail.get(e) ?? []) ids.add(id);
    const direct = unique(ids);
    if (direct) return direct;
    const hinted = matchByStateHint(name);
    if (hinted) return hinted;
    const hit = policy.resolveRegion({ customerName: String(name ?? ''), phone: String(phone ?? ''), email: String(email ?? '') }, regionIndex);
    if (hit && CONFIDENT.has(hit.kind) && hit.masterCustomerId && customerById.has(String(hit.masterCustomerId))) return String(hit.masterCustomerId);
    return '';
  };
  const liveCustomer = (id) => (id && customerById.has(String(id)) ? String(id) : '');

  const enquiryCustomer = new Map();
  const estimateLink = new Map();
  for (const l of links) {
    const cid = liveCustomer(l.customerId);
    if (!cid) continue;
    if (l.kind === 'enquiry') enquiryCustomer.set(String(l.refId), cid);
    if (l.kind === 'estimate') estimateLink.set(String(l.refId), cid);
  }
  const estNumberToCustomer = new Map();
  for (const e of enquiries) {
    const cid = enquiryCustomer.get(String(e.id));
    const num = String(e.estNumber ?? '').trim();
    if (cid && num && !estNumberToCustomer.has(num)) estNumberToCustomer.set(num, cid);
  }
  const detailZoho = new Map(details.map((d) => [String(d.estimateId), String(d.zohoCustomerId)]));

  // Estimate customer resolution.
  const estimateCustomer = new Map();
  for (const e of estimates) {
    const id = String(e.estimateId);
    let cid = estimateLink.get(id) || '';
    if (!cid && e.estimateNumber) cid = estNumberToCustomer.get(String(e.estimateNumber).trim()) || '';
    if (!cid && detailZoho.get(id)) cid = zohoToId.get(detailZoho.get(id)) || '';
    if (!cid) cid = matchCustomer(e.customerName, e.contactPhone, e.contactEmail);
    estimateCustomer.set(id, cid);
  }
  const estByNumber = new Map();
  for (const e of estimates) if (String(e.estimateNumber ?? '').trim()) estByNumber.set(String(e.estimateNumber).trim(), e);

  // Quote customer resolution.
  const quoteCustomer = new Map();
  const quoteByNo = new Map();
  for (const q of quotes) {
    let cid = liveCustomer(q.customerId);
    if (!cid && q.enquiryId) cid = enquiryCustomer.get(String(q.enquiryId)) || '';
    if (!cid && q.zohoEstimateId) cid = estimateCustomer.get(String(q.zohoEstimateId).replace(/^zq-/, '')) || '';
    if (!cid) cid = matchCustomer(q.clientName, q.contactPhone, q.contactEmail);
    quoteCustomer.set(String(q.id), cid);
    if (q.quoteNo) quoteByNo.set(String(q.quoteNo), cid);
  }

  // Order customer resolution.
  const orderCustomer = new Map();
  for (const o of orders) {
    let cid = liveCustomer(o.customerId);
    if (!cid && o.referenceNumber) {
      const ref = String(o.referenceNumber).trim();
      cid = quoteByNo.get(ref) || '';
      if (!cid) {
        const est = estByNumber.get(ref);
        if (est) cid = estimateCustomer.get(String(est.estimateId)) || '';
      }
    }
    if (!cid) cid = matchCustomer(o.customerName, '', '');
    orderCustomer.set(String(o.id), cid);
  }

  // ── diffs + reports ───────────────────────────────────────────────────────
  const regionOfCustomer = (cid) => (cid && customerById.get(cid) ? customerById.get(cid).region : '');
  const customerUpdates = [];
  for (const c of customers) {
    const id = String(c.id);
    const target = customerById.get(id).region;
    if (String(c.region ?? '') !== target) customerUpdates.push({ id, region: target });
  }
  const quoteUpdates = [];
  const unresolvedQuotes = [];
  for (const q of quotes) {
    const cid = quoteCustomer.get(String(q.id)) || '';
    const target = regionOfCustomer(cid);
    const nextCid = cid || String(q.customerId ?? '');
    if (String(q.region ?? '') !== target || String(q.customerId ?? '') !== nextCid) quoteUpdates.push({ id: String(q.id), region: target, customerId: nextCid, customerIdChanged: String(q.customerId ?? '') !== nextCid });
    if (['draft', 'issued', 'sent'].includes(String(q.status)) && !cid) unresolvedQuotes.push({ id: q.id, quoteNo: q.quoteNo, clientName: q.clientName, status: q.status });
  }
  const estimateUpdates = [];
  let unresolvedEstimates = 0;
  for (const e of estimates) {
    const cid = estimateCustomer.get(String(e.estimateId)) || '';
    const target = regionOfCustomer(cid);
    if (String(e.region ?? '') !== target) estimateUpdates.push({ id: String(e.estimateId), region: target });
    if (!cid) unresolvedEstimates += 1;
  }
  const orderUpdates = [];
  const unresolvedOrders = [];
  for (const o of orders) {
    const cid = orderCustomer.get(String(o.id)) || '';
    const target = regionOfCustomer(cid);
    const nextCid = cid || String(o.customerId ?? '');
    if (String(o.region ?? '') !== target || String(o.customerId ?? '') !== nextCid) orderUpdates.push({ id: String(o.id), region: target, customerId: nextCid, customerIdChanged: String(o.customerId ?? '') !== nextCid });
    const active = String(o.lifecycle) !== 'cancelled' && String(o.status).toLowerCase() !== 'cancelled';
    if (active && !cid) unresolvedOrders.push({ id: o.id, soNumber: o.soNumber, customerName: o.customerName, referenceNumber: o.referenceNumber });
  }
  const districtStats = new Map();
  for (const c of customers) {
    const st = String(c.district ?? '').trim() || '(blank)';
    const slot = districtStats.get(st) ?? { total: 0, mapped: 0 };
    slot.total += 1; if (customerById.get(String(c.id)).region) slot.mapped += 1;
    districtStats.set(st, slot);
  }
  const regionCounts = {};
  for (const c of customerById.values()) regionCounts[c.region || 'unmapped'] = (regionCounts[c.region || 'unmapped'] ?? 0) + 1;

  const summary = {
    generatedAt: new Date().toISOString(), applied: APPLY,
    catalog: catalog.map((r) => r.code),
    customers: { total: customers.length, regionChanged: customerUpdates.length, byRegion: regionCounts },
    quotes: {
      total: quotes.length, active: quotes.filter((q) => ['draft', 'issued', 'sent'].includes(String(q.status))).length,
      updated: quoteUpdates.length, customerIdFilled: quoteUpdates.filter((u) => u.customerIdChanged).length,
      unresolvedActive: unresolvedQuotes.length,
    },
    estimates: { total: estimates.length, updated: estimateUpdates.length, unresolved: unresolvedEstimates, samples: estimateUpdates.slice(0, 25) },
    orders: { total: orders.length, updated: orderUpdates.length, unresolvedActive: unresolvedOrders.length },
    unresolvedQuotes: unresolvedQuotes.slice(0, 100),
    unresolvedOrders: unresolvedOrders.slice(0, 100),
    unmappedDistricts: [...districtStats.entries()].filter(([, v]) => v.mapped === 0).sort((a, b) => b[1].total - a[1].total).slice(0, 60)
      .map(([district, v]) => `${v.total}\t${district}`),
  };
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  if (REPORT_PATH) writeFileSync(REPORT_PATH, JSON.stringify(summary, null, 2) + '\n');
  if (!APPLY) { process.stderr.write('Dry run only — pass --apply to write.\n'); return; }
  if (!quoteUpdates.length && !estimateUpdates.length && !orderUpdates.length && !customerUpdates.length) {
    process.stderr.write('Nothing to write.\n'); return;
  }

  // ── SQL statements ────────────────────────────────────────────────────────
  const lines = [];
  for (const [region, list] of groupBy(customerUpdates, (u) => u.region)) {
    for (const part of chunk(list, 150)) lines.push(`UPDATE core_customer SET region = ${sqlString(region)} WHERE id IN (${part.map((u) => sqlString(u.id)).join(',')});`);
  }
  for (const u of quoteUpdates) {
    const sets = [`region = ${sqlString(u.region)}`];
    if (u.customerIdChanged) sets.push(`customerId = ${sqlString(u.customerId)}`);
    lines.push(`UPDATE core_quote SET ${sets.join(', ')} WHERE id = ${sqlString(u.id)};`);
  }
  for (const [region, list] of groupBy(estimateUpdates, (u) => u.region)) {
    for (const part of chunk(list, 80)) lines.push(`UPDATE "Estimate" SET region = ${sqlString(region)} WHERE estimateId IN (${part.map((u) => sqlString(u.id)).join(',')});`);
  }
  for (const u of orderUpdates) {
    const sets = [`region = ${sqlString(u.region)}`];
    if (u.customerIdChanged) sets.push(`customerId = ${sqlString(u.customerId)}`);
    lines.push(`UPDATE "CrmSalesOrder" SET ${sets.join(', ')} WHERE id = ${sqlString(u.id)};`);
  }
  // Bust every cached dashboard payload (global generation '').
  lines.push(`INSERT INTO "CacheGen" (k, gen) VALUES ('', 1) ON CONFLICT(k) DO UPDATE SET gen = gen + 1;`);

  const dir = mkdtempSync(join(tmpdir(), 'region-backfill-sql-'));
  const file = join(dir, 'backfill.sql');
  writeFileSync(file, lines.join('\n') + '\n');
  process.stderr.write(`Writing ${customerUpdates.length} customers, ${quoteUpdates.length} quotes, ${estimateUpdates.length} estimates, ${orderUpdates.length} orders (${lines.length} statements) to D1…\n`);
  try {
    execFileSync('npx', ['wrangler', 'd1', 'execute', DB, '--remote', '--file', file], { cwd: BACKEND, stdio: 'inherit' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  process.stderr.write('Backfill applied.\n');
}

main().catch((e) => { process.stderr.write('Region backfill failed: ' + (e?.message || e) + '\n'); process.exit(1); });
