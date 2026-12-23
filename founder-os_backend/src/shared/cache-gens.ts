/**
 * cache-gens.ts — database-backed invalidation for the shared KV cache.
 *
 * WHY (2026-12-17, "saves undo themselves on screen", every dashboard):
 * `cacheDel` / `cacheDelPrefix` / `bumpRev` used to clear only THIS isolate's
 * memory copy plus KV. Every other Worker isolate kept serving its own memory
 * copy until TTL, KV deletes/puts propagate late, and rev reads were memoised
 * 10s — so the reload a save triggers was routinely answered with the payload
 * from before the save, and the screen showed the change vanishing.
 *
 * Now every invalidation bumps a generation row in D1 (`CacheGen`, mig 0252 —
 * strongly consistent, one row per invalidated key or prefix). A cached value
 * records the generations of every key/prefix that covers it, read BEFORE it
 * was computed; a reader compares them with the current rows (one indexed
 * D1 read) and recomputes on any difference. A stale copy can therefore never
 * be served after its invalidation, in any isolate.
 *
 * Coverage rule: a key K is covered by an invalidation of K itself, or of any
 * prefix of K that ends on a non-alphanumeric character (`telecalling:`,
 * `accounts:data:`, `product-line:rates:v1:`). `cacheDelPrefix` normalises a
 * prefix to that boundary (over-invalidating slightly, never under).
 *
 * Without a D1 binding (Express/local) every function degrades to a no-op and
 * the cache keeps its plain TTL semantics.
 */
import { logger } from './logger';
import { pollUntil } from './single-flight';

export type Gens = Record<string, number>;

interface D1Like {
  prepare(sql: string): { bind(...v: unknown[]): { all(): Promise<{ results?: any[] }>; run(): Promise<unknown> } };
}

let db: D1Like | null = null;
/** Bumps in progress, as plain records: another request's promise may never
 *  settle once that request is cancelled, so nobody awaits it. */
const pending = new Set<{ startedAt: number; done: boolean }>();
const SETTLE_MAX_MS = 5000;
const MAX_CANDIDATES = 90; // D1 bound-parameter cap is 100 per statement

export function initCacheGens(binding: unknown): void {
  db = binding && typeof (binding as any).prepare === 'function' ? (binding as D1Like) : null;
}

const isBoundary = (ch: string): boolean => !/[A-Za-z0-9]/.test(ch);

/** Every generation key that covers `key` ('' = global, boundary prefixes, key). */
export function coveringKeys(key: string): string[] {
  const out = [''];
  for (let i = 0; i < key.length - 1; i++) {
    if (isBoundary(key[i])) out.push(key.slice(0, i + 1));
  }
  out.push(key);
  return [...new Set(out)].slice(-MAX_CANDIDATES);
}

/** The generation key `cacheDelPrefix(prefix)` bumps: the prefix cut back to
 *  its last boundary character, so it is always among coveringKeys(K). */
export function genKeyForPrefix(prefix: string): string {
  const p = String(prefix ?? '');
  if (!p || isBoundary(p[p.length - 1])) return p;
  for (let i = p.length - 1; i >= 0; i--) if (isBoundary(p[i])) return p.slice(0, i + 1);
  return '';
}

/** Current generations covering `key` (or exactly `key` when `exact`); null
 *  when unavailable — callers then fall back to TTL semantics. */
export async function readGens(key: string, exact = false): Promise<Gens | null> {
  if (!db) return null;
  const keys = exact ? [key] : coveringKeys(key);
  try {
    const { results } = await db
      .prepare(`SELECT k, gen FROM CacheGen WHERE k IN (${keys.map(() => '?').join(',')})`)
      .bind(...keys)
      .all();
    const out: Gens = {};
    for (const r of results ?? []) out[String(r.k)] = Number(r.gen) || 0;
    return out;
  } catch (e: any) {
    logger.warn({ err: e?.message }, 'cache generation read failed');
    return null;
  }
}

/** Equal when every generation matches (absent = 0). */
export function sameGens(a: Gens, b: Gens | null): boolean {
  if (!b) return true; // no database answer: plain TTL semantics
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if ((a[k] ?? 0) !== (b[k] ?? 0)) return false;
  }
  return true;
}

/** Bump one generation key. Awaitable, and tracked so live broadcasts and
 *  write responses can wait for it (settleInvalidations). Never throws. */
export function bumpGen(k: string): Promise<void> {
  if (!db) return Promise.resolve();
  const entry = { startedAt: Date.now(), done: false };
  pending.add(entry);
  return db
    .prepare('INSERT INTO CacheGen (k, gen) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET gen = gen + 1')
    .bind(k)
    .run()
    .then(() => undefined)
    .catch((e: any) => { logger.warn({ err: e?.message, k }, 'cache generation bump failed'); })
    .finally(() => { entry.done = true; pending.delete(entry); });
}

/** Wait for every invalidation started in this isolate. Called before a live
 *  broadcast is sent and before a write's response is returned, so no client
 *  can reload before the invalidation is visible. */
export async function settleInvalidations(): Promise<void> {
  const waitFor = [...pending];
  const live = () => waitFor.filter((e) => !e.done && Date.now() - e.startedAt < SETTLE_MAX_MS);
  if (live().length) await pollUntil(() => live().length === 0, SETTLE_MAX_MS, 5);
  for (const e of waitFor) if (!e.done && Date.now() - e.startedAt >= SETTLE_MAX_MS) pending.delete(e);
}
