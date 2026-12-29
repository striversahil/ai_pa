// Extracted verbatim from client-segments.ts by scripts/refactor/split-module.mjs.
// client-segments.ts re-exports everything public here, so existing imports keep working.
import { shareFlight, type Flight } from '../../../shared/single-flight';
import { getD1Database } from "../../../shared/prisma-d1";
import { logger } from "../../../shared/logger";
import { getAllowedTypeBases } from "../../../modules/master-data/type-bases";
import { cacheDelPrefix } from "../../../shared/cache";
import type { ClientSegmentKind, MasterEntry, ClientClass, ClientQueueRow } from "./types";
import { isValidSegment, normalizeClientKey, buildMasterIndex, defaultSegmentFor, segmentForTypes, resolveExactMasterHits, toCandidate, tokensOf } from "./pure";
import { logInBatch } from "../../../shared/core-log";
import { typeRuleEntry, manualSegmentEntry } from "./audit";

// ── Reads (fail-open: no DB → empty maps, dashboard still renders) ──────────

export async function loadTypeRules(): Promise<Map<string, ClientSegmentKind>> {
  const out = new Map<string, ClientSegmentKind>();
  try {
    const db = getD1Database() as any;
    if (!db) return out;
    const res = await db.prepare('SELECT typeBase, segment FROM ClientTypeRule').all();
    for (const r of (res?.results ?? []) as any[]) {
      const base = String(r?.typeBase ?? '').trim();
      if (!base) continue;
      out.set(base, isValidSegment(r?.segment) ? (r.segment as ClientSegmentKind) : '');
    }
  } catch (e: any) {
    logger.warn({ err: e?.message }, 'client-segments: type rules read failed');
  }
  return out;
}

export async function loadManuals(): Promise<Map<string, any>> {
  const out = new Map<string, any>();
  try {
    const db = getD1Database() as any;
    if (!db) return out;
    const res = await db.prepare('SELECT clientKey, displayName, segment, masterCustomerId, masterName, matchKind FROM ClientSegment').all();
    for (const r of (res?.results ?? []) as any[]) {
      const key = String(r?.clientKey ?? '').trim();
      if (!key) continue;
      out.set(key, r);
    }
  } catch (e: any) {
    logger.warn({ err: e?.message }, 'client-segments: manual overrides read failed');
  }
  return out;
}

// The matcher reads only these six columns. It used to page the whole book
// through listAllCustomers (every list column, 500 rows per call): at 8.7k
// clients that is ~18 sequential D1 calls and ~11 MB per classify, run up to
// twice per leaderboard compute — 9 s per board, 84 s for the sales-head view
// (2026-12-08). One lean query is 35 ms / 1.5 MB, and parallel computes in the
// same isolate share it for MASTER_MEMO_MS.
const MASTER_MEMO_MS = 60_000;
let masterMemo: { at: number; rows: MasterEntry[] } | null = null;
const masterFlights = new Map<string, Flight>();

async function readMasterEntries(): Promise<MasterEntry[]> {
  const db = getD1Database() as any;
  if (!db) return [];
  const res = await db.prepare(
    `SELECT id, displayName, companyName, customerTypeBase, customerTypesJson, region, state FROM core_customer
     WHERE ("status" IS NULL OR "status" <> 'DELETED')`,
  ).all();
  return ((res?.results ?? []) as any[]).map((r) => {
    const typeBase = String(r?.customerTypeBase ?? '').trim();
    let parsed: string[] = [];
    try { const v = JSON.parse(String(r?.customerTypesJson ?? '[]')); parsed = Array.isArray(v) ? v.map(String).filter(Boolean) : []; } catch { parsed = []; }
    const types = [...new Set([...(typeBase ? [typeBase] : []), ...parsed])];
    return {
      id: String(r?.id ?? ''),
      displayName: String(r?.displayName ?? ''),
      companyName: String(r?.companyName ?? ''),
      typeBase,
      types,
      region: String(r?.region ?? ''),
      state: String(r?.state ?? ''),
    };
  }).filter((r) => r.id && (r.displayName || r.companyName));
}

export async function loadMasterEntries(): Promise<MasterEntry[]> {
  if (masterMemo && Date.now() - masterMemo.at < MASTER_MEMO_MS) return masterMemo.rows;
  try {
    const at = Date.now();
    const rows = await shareFlight(masterFlights, 'master', readMasterEntries);
    masterMemo = { at, rows };
    return rows;
  } catch (e: any) {
    logger.warn({ err: e?.message }, 'client-segments: master list read failed');
    return [];
  }
}

/** Classify distinct client names. Pure apart from the three reads above. */
export async function classifyClients(names: string[]): Promise<Map<string, ClientClass>> {
  const out = new Map<string, ClientClass>();
  const keys = [...new Set(names.map((n) => ({ raw: n, key: normalizeClientKey(n) })).filter((x) => x.key).map((x) => x.key))];
  if (keys.length === 0) return out;
  const [rules, master] = await Promise.all([loadTypeRules(), loadMasterEntries()]);
  const idx = buildMasterIndex(master);
  const rawByKey = new Map<string, string>();
  for (const n of names) {
    const k = normalizeClientKey(n);
    if (k && !rawByKey.has(k)) rawByKey.set(k, String(n ?? '').trim());
  }

  for (const key of keys) {
    const displayName = rawByKey.get(key) ?? key;
    // Classification is by CLIENT TYPE only (Sales Controller category
    // mapper). Legacy per-client marks are not consulted; per-estimate pins
    // still override at the estimate layer.
    const exactHit = idx.exact.get(key) ?? [];
    if (exactHit.length > 0) {
      const resolved = resolveExactMasterHits(master, exactHit, rules);
      if (resolved.matchKind === 'ambiguous') {
        out.set(key, {
          key, displayName,
          segment: resolved.segment, source: resolved.segment ? 'auto' : 'none',
          masterCustomerId: '', masterName: '', masterRegion: '',
          matchKind: 'ambiguous',
          candidates: exactHit.slice(0, 5).map((i) => toCandidate(master[i])),
        });
        continue;
      }
      const m = resolved.master ?? master[exactHit[0]];
      const seg = resolved.segment;
      out.set(key, {
        key, displayName,
        segment: seg, source: seg ? 'auto' : 'none',
        masterCustomerId: seg ? m.id : '',
        masterName: seg ? (m.displayName || m.companyName) : '',
        masterRegion: m ? String(m.region ?? '') : '',
        matchKind: 'exact',
        candidates: seg ? [] : exactHit.slice(0, 5).map((i) => toCandidate(master[i])),
      });
      continue;
    }
    // Token-overlap fuzzy: candidates sharing any long token, score =
    // shared ÷ estimate tokens, bar at 0.6.
    const estToks = tokensOf(key);
    const candSet = new Set<number>();
    for (const t of estToks) {
      if (t.length <= 2) continue;
      for (const i of idx.tokenIdx.get(t) ?? []) candSet.add(i);
    }
    const scored: Array<{ i: number; score: number }> = [];
    for (const i of candSet) {
      const mt = new Set(idx.tokenSets[i]);
      let shared = 0;
      for (const t of estToks) if (mt.has(t)) shared++;
      const score = estToks.length > 0 ? shared / estToks.length : 0;
      if (score >= 0.6) scored.push({ i, score });
    }
    scored.sort((a, b) => b.score - a.score);
    if (scored.length === 0) {
      out.set(key, {
        key, displayName, segment: '', source: 'none',
        masterCustomerId: '', masterName: '', masterRegion: '', matchKind: 'none', candidates: [],
      });
      continue;
    }
    const top = scored[0].score;
    const best = scored.filter((s) => s.score === top);
    if (best.length === 1) {
      const m = master[best[0].i];
      const seg = segmentForTypes(m.types.length ? m.types : [m.typeBase], rules);
      out.set(key, {
        key, displayName,
        segment: seg, source: seg ? 'auto' : 'none',
        masterCustomerId: seg ? m.id : '',
        masterName: seg ? (m.displayName || m.companyName) : '',
        masterRegion: m ? String(m.region ?? '') : '',
        matchKind: scored.length === 1 ? 'fuzzy-unique' : 'fuzzy-best',
        candidates: seg ? [] : scored.slice(0, 5).map((s) => toCandidate(master[s.i])),
      });
      continue;
    }
    out.set(key, {
      key, displayName, segment: '', source: 'none',
      masterCustomerId: '', masterName: '', masterRegion: '', matchKind: 'ambiguous',
      candidates: best.slice(0, 5).map((s) => toCandidate(master[s.i])),
    });
  }
  return out;
}

/** Controller queue: accepted + declined estimates in [from, to] grouped by
 *  client, with the match candidates for every unclear row. */
export async function loadClientQueue(from: string, to: string): Promise<{ clients: ClientQueueRow[]; typeBases: Array<{ base: string; count: number; segment: string }> }> {
  const { prisma } = await import('../../../shared/prisma');
  let rows: any[] = [];
  try {
    rows = (await prisma.estimate.findMany({
      where: {
        status: { in: ['accepted', 'confirmed', 'declined'] },
        OR: [
          { acceptedAt: { gte: from, lte: to } },
          { declinedAt: { gte: from, lte: to } },
          { acceptedAt: null, declinedAt: null, date: { gte: from, lte: to } },
        ],
      },
      select: {
        estimateId: true, estimateNumber: true, customerName: true, total: true,
        region: true, status: true, acceptedAt: true, declinedAt: true, date: true,
      },
      orderBy: { total: 'desc' },
    })) as any[];
  } catch (e: any) {
    logger.warn({ err: e?.message }, 'client-segments: queue estimate read failed');
  }
  const names = rows.map((r) => String(r?.customerName ?? ''));
  const classes = await classifyClients(names);
  // (Collapse 0136: MasterCustomer IS core_customer — single table, no shadow.
  // The locked shadowCompareCustomers stays defined until a human re-signs
  // the core lock, but nothing calls it anymore.)
  const [rules, pins] = await Promise.all([loadTypeRules(), loadEstimatePins()]);
  // Every configured client type (including zero-client registry types) for
  // the category mapper; fall back to the master book if the registry is down.
  let typeBases: Array<{ base: string; count: number; segment: string }> = [];
  try {
    const allowed = await getAllowedTypeBases();
    typeBases = allowed.map((a) => ({
      base: a.base, count: a.count,
      segment: rules.has(a.base) ? String(rules.get(a.base) ?? '') : defaultSegmentFor(a.base),
    }));
  } catch { /* fall through */ }
  if (!typeBases.length) {
    let master: MasterEntry[] = [];
    try { master = await loadMasterEntries(); } catch { /* already warned */ }
    const baseCount = new Map<string, number>();
    for (const m of master) baseCount.set(m.typeBase || 'Unspecified', (baseCount.get(m.typeBase || 'Unspecified') ?? 0) + 1);
    typeBases = [...baseCount.entries()]
      .map(([base, count]) => ({ base, count, segment: rules.get(base) ?? defaultSegmentFor(base) ?? '' }))
      .sort((a, b) => b.count - a.count);
  }

  const groups = new Map<string, ClientQueueRow>();
  for (const r of rows) {
    const key = normalizeClientKey(r?.customerName);
    if (!key) continue;
    const cls = classes.get(key);
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        displayName: String(r?.customerName ?? '').trim(),
        segment: cls?.segment ?? '',
        source: cls?.source ?? 'none',
        masterName: cls?.masterName ?? '',
        matchKind: cls?.matchKind ?? 'none',
        candidates: cls?.candidates ?? [],
        regions: [],
        estimateCount: 0,
        acceptedCount: 0,
        acceptedValue: 0,
        declinedCount: 0,
        declinedValue: 0,
        estimates: [],
      };
      groups.set(key, g);
    }
    const total = Number(r?.total ?? 0) || 0;
    const status = String(r?.status ?? '');
    g.estimateCount += 1;
    if (status === 'declined') { g.declinedCount += 1; g.declinedValue += total; }
    else { g.acceptedCount += 1; g.acceptedValue += total; }
    const region = String(r?.region ?? '').trim();
    if (region && !g.regions.includes(region)) g.regions.push(region);
    if (g.estimates.length < 10) {
      const estimateId = String(r?.estimateId ?? '');
      g.estimates.push({
        estimateId,
        estimateNumber: String(r?.estimateNumber ?? ''),
        customerName: String(r?.customerName ?? ''),
        total,
        region,
        status,
        day: String(r?.acceptedAt ?? r?.declinedAt ?? r?.date ?? '').slice(0, 10),
        segment: cls?.segment ?? '',
        override: pins.get(estimateId) ?? '',
      });
    }
  }
  const clients = [...groups.values()].sort((a, b) =>
    (b.acceptedValue + b.declinedValue) - (a.acceptedValue + a.declinedValue),
  );
  return { clients, typeBases };
}

/** Per-ESTIMATE pins (Controller: one deal that is not its client's type).
 *  Stored by segment-override.ts in this same table under `EST:<estimateId>`,
 *  which never collides with a normalised client name — see that module for
 *  why an estimate-level decision needs its own namespace. */
async function loadEstimatePins(): Promise<Map<string, ClientSegmentKind>> {
  const out = new Map<string, ClientSegmentKind>();
  try {
    const db = getD1Database() as any;
    if (!db) return out;
    const res = await db.prepare("SELECT clientKey, segment FROM ClientSegment WHERE clientKey LIKE 'EST:%'").all();
    for (const r of (res?.results ?? []) as any[]) {
      const id = String(r?.clientKey ?? '').slice(4);
      if (id && isValidSegment(r?.segment) && r.segment) out.set(id, r.segment as ClientSegmentKind);
    }
  } catch (e: any) {
    logger.warn({ err: e?.message }, 'client-segments: estimate pins read failed');
  }
  return out;
}
// ── Writes (sales-head / root only — routes enforce the gate) ────────────────

export async function setTypeRule(
  typeBase: unknown, segment: unknown, by: string, byName: string,
): Promise<{ base: string; segment: ClientSegmentKind }> {
  const base = String(typeBase ?? '').trim().slice(0, 80);
  if (!base) throw new Error('typeBase is required');
  if (!isValidSegment(segment)) throw new Error("segment must be 'consumer', 'reseller' or '' (unset)");
  const db = getD1Database() as any;
  if (!db) throw new Error('database not ready');
  let previous = '';
  try {
    const old: any = await db.prepare('SELECT segment FROM ClientTypeRule WHERE typeBase = ? COLLATE NOCASE LIMIT 1').bind(base).first();
    previous = String(old?.segment ?? '');
  } catch { /* table may be fresh */ }
  const iso = new Date().toISOString();
  const stmt = db
    .prepare(
      `INSERT INTO ClientTypeRule (typeBase, segment, updatedBy, updatedByName, updatedAt)
       VALUES (?,?,?,?,?)
       ON CONFLICT(typeBase) DO UPDATE SET segment = excluded.segment, updatedBy = excluded.updatedBy,
         updatedByName = excluded.updatedByName, updatedAt = excluded.updatedAt`,
    )
    .bind(base, segment, String(by ?? ''), String(byName ?? ''), iso);
  await db.batch(logInBatch(db, [stmt], typeRuleEntry(base, previous, String(segment || ''), String(by ?? ''), String(byName ?? ''))));
  await cacheDelPrefix('telecalling:dashboard:');
  await cacheDelPrefix('zoho:segments');
  return { base, segment: segment as ClientSegmentKind };
}

export async function setManualSegment(
  clientKey: unknown, segment: unknown, opts: { masterCustomerId?: unknown; masterName?: unknown; decidedBy?: string; decidedByName?: string },
): Promise<{ key: string; segment: ClientSegmentKind; cleared: boolean }> {
  const rawKey = String(clientKey ?? '').trim();
  const key = /^[A-Z0-9 ]{2,120}$/.test(rawKey) ? rawKey : normalizeClientKey(rawKey);
  if (!key) throw new Error('clientKey is required');
  if (!isValidSegment(segment)) throw new Error("segment must be 'consumer', 'reseller' or '' (clear)");
  const db = getD1Database() as any;
  if (!db) throw new Error('database not ready');
  let previous: any = null;
  try { previous = await db.prepare('SELECT segment, masterCustomerId FROM ClientSegment WHERE clientKey = ? LIMIT 1').bind(key).first(); } catch { previous = null; }
  if (!segment) {
    const stmt = db.prepare('DELETE FROM ClientSegment WHERE clientKey = ?').bind(key);
    await db.batch(logInBatch(db, [stmt], manualSegmentEntry({
      key, displayName: key, segment: '', masterId: String(previous?.masterCustomerId ?? ''),
      previous, by: String(opts.decidedBy ?? ''), byName: String(opts.decidedByName ?? ''),
    })));
    await cacheDelPrefix('telecalling:dashboard:');
    await cacheDelPrefix('zoho:segments');
    return { key, segment: '', cleared: true };
  }
  // Display/master names are looked up server-side — the client only sends the
  // key + segment (+ optional master pick), so a crafted display name can
  // never be injected into the ledger.
  const iso = new Date().toISOString();
  let displayName = key;
  let masterId = String(opts.masterCustomerId ?? '');
  let masterName = String(opts.masterName ?? '');
  if (masterId) {
    try {
      const row: any = await db.prepare('SELECT displayName, companyName FROM core_customer WHERE id = ?').bind(masterId).first();
      if (row) {
        masterName = String(row.displayName || row.companyName || '');
        if (!masterName) throw new Error('unknown master customer');
      } else {
        throw new Error('unknown master customer');
      }
    } catch (e: any) {
      if (String(e?.message ?? '').includes('unknown master')) throw e;
      // Master table not applied yet — store the link without validation.
    }
  }
  const stmt = db
    .prepare(
      `INSERT INTO ClientSegment (clientKey, displayName, segment, masterCustomerId, masterName, matchKind, decidedBy, decidedByName, createdAt, updatedAt)
       VALUES (?,?,?,?,?,'manual',?,?,?,?)
       ON CONFLICT(clientKey) DO UPDATE SET displayName = excluded.displayName, segment = excluded.segment,
         masterCustomerId = excluded.masterCustomerId, masterName = excluded.masterName, matchKind = 'manual',
         decidedBy = excluded.decidedBy, decidedByName = excluded.decidedByName, updatedAt = excluded.updatedAt`,
    )
    .bind(key, displayName, segment, masterId, masterName, String(opts.decidedBy ?? ''), String(opts.decidedByName ?? ''), iso, iso);
  await db.batch(logInBatch(db, [stmt], manualSegmentEntry({
    key, displayName: displayName || key, segment: segment as ClientSegmentKind, masterId,
    previous, by: String(opts.decidedBy ?? ''), byName: String(opts.decidedByName ?? ''),
  })));
  await cacheDelPrefix('telecalling:dashboard:');
  await cacheDelPrefix('zoho:segments');
  return { key, segment: segment as ClientSegmentKind, cleared: false };
}