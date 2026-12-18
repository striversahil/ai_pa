/**
 * Reusable KV-backed cache with TTL + invalidation for network calls and
 * expensive D1/Postgres reads.
 *
 * Why KV: D1 row-reads are billed and the dashboards + GitHub Actions runner
 * refetch on every WebSocket broadcast (every 5–15 min). Serving those payloads
 * from a KV snapshot (a) cuts D1 reads by ~100×, (b) is faster than a DB read,
 * and (c) survives across worker isolates.
 *
 * Semantics are shared across the app:
 *   - `cacheGet<T>(key, ttlMs)` returns null when the key is absent OR stale.
 *   - `cacheSet<T>(key, value, ttlMs)` writes the payload + computedAt and an
 *     expiry TTL (ttl + GRACE so stale-on-error fallback still works).
 *   - `cached(key, ttlMs, compute)` is the read-through helper every route
 *     should use: fresh → serve; stale/absent → compute, store, return; compute
 *     fails → serve stale if present, else rethrow (graceful degradation).
 *   - `cacheDel(key)` / `cacheDelPrefix(prefix)` for explicit invalidation the
 *     moment underlying data changes (runner writes, status transitions…).
 *
 * Local (non-Worker) runtimes have no KV binding — we fall back to a small
 * in-memory map with the same TTL contract, so the code paths are identical.
 */
import { logger } from './logger';
import {
  initCacheGens, readGens, sameGens, bumpGen, genKeyForPrefix, type Gens,
} from './cache-gens';
export { settleInvalidations } from './cache-gens';

const NS = 'kvx'; // namespace prefix so cache keys can't collide with chat files
const GRACE_MS = 5 * 60 * 1000; // keep stale entries around for stale-on-error

// Structural KV type (matches Cloudflare's KVNamespace) so this shared module
// typechecks on BOTH runtimes without importing @cloudflare/workers-types.
interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; cursor?: string }): Promise<{ keys: { name: string }[]; list_complete: boolean; cursor: string }>;
}

let kv: KvLike | null = null;

const memory = new Map<string, { payload: unknown; computedAt: number; gens?: Gens }>();

export function initCache(env?: { CACHE_KV?: KvLike; DB?: unknown } | null): void {
  kv = env?.CACHE_KV ?? null;
  initCacheGens((env as any)?.DB ?? null);
}

export function hasKvCache(): boolean {
  return kv !== null;
}

interface CacheEntry<T> {
  value: T;
  computedAt: string;
  /** Invalidation generations read BEFORE the value was computed (see
   *  cache-gens.ts). Absent on plain cacheSet values (counters, sessions). */
  gens?: Gens;
}

function isFresh(computedAt: string, ttlMs: number): boolean {
  if (!computedAt) return false;
  const t = Date.parse(computedAt);
  return Number.isFinite(t) && Date.now() - t < ttlMs;
}

/** Raw fresh-by-TTL entry (memory first, then KV), or null. */
async function readEntry<T>(key: string, ttlMs: number): Promise<{ value: T; gens?: Gens } | null> {
  const fullKey = `${NS}:${key}`;
  // Fast path: per-isolate memory first — avoids KV read latency/throttling
  // entirely once this isolate has computed the value.
  const mem = memory.get(fullKey);
  if (mem) {
    if (Date.now() - mem.computedAt < ttlMs) return { value: mem.payload as T, gens: mem.gens };
    memory.delete(fullKey);
  }
  if (kv) {
    try {
      const raw = await kv.get(fullKey);
      if (raw) {
        const entry = JSON.parse(raw) as CacheEntry<T>;
        if (isFresh(entry.computedAt, ttlMs)) return { value: entry.value, gens: entry.gens };
      }
    } catch (e: any) {
      logger.warn({ err: e?.message, key }, 'kv cache read failed');
    }
  }
  return null;
}

/** Read a cached value; null when absent, stale, or invalidated since it was
 *  computed (an entry carrying `gens` is checked against the database — so a
 *  cacheDel/cacheDelPrefix/bumpRev anywhere is seen by every isolate at once). */
export async function cacheGet<T>(key: string, ttlMs: number): Promise<T | null> {
  const e = await readEntry<T>(key, ttlMs);
  if (!e) return null;
  if (e.gens && !sameGens(e.gens, await readGens(key))) return null;
  return e.value;
}

/** Write a value with a TTL. Keeps an extra GRACE window for stale fallback.
 *  Always writes the in-memory copy too — so when KV hits the free-tier daily
 *  put quota (write errors are swallowed), the cache still works per-isolate.
 *  `gens` = the invalidation generations read before computing `value`. */
export async function cacheSet<T>(key: string, value: T, ttlMs: number, gens?: Gens | null): Promise<void> {
  const fullKey = `${NS}:${key}`;
  const computedAt = new Date().toISOString();
  const entry: CacheEntry<T> = gens ? { value, computedAt, gens } : { value, computedAt };
  memory.set(fullKey, { payload: value, computedAt: Date.now(), ...(gens ? { gens } : {}) });
  if (kv) {
    try {
      await kv.put(fullKey, JSON.stringify(entry), { expirationTtl: Math.ceil((ttlMs + GRACE_MS) / 1000) });
    } catch (e: any) {
      // KV put quota exceeded (free tier) — the in-memory copy above keeps
      // this cache working for this isolate, so a quota hit is not an error.
      logger.debug({ err: e?.message, key }, 'kv cache write failed — serving from in-memory');
    }
    return;
  }
}

/** Explicitly invalidate a single cache key (call after underlying data changes). */
export async function cacheDel(key: string): Promise<void> {
  const fullKey = `${NS}:${key}`;
  // Always clear the in-memory copy: KV delete only affects the shared store,
  // but THIS isolate would keep serving its stale in-memory copy until TTL.
  // (Cross-isolate staleness up to TTL remains — writers should also broadcast
  // a live event so clients refetch, and readers re-check KV after TTL.)
  memory.delete(fullKey);
  // Cross-isolate: every reader checks this generation before serving.
  await bumpGen(key);
  if (kv) {
    try {
      await kv.delete(fullKey);
    } catch (e: any) {
      logger.warn({ err: e?.message, key }, 'kv cache delete failed');
    }
  }
}

/** Invalidate every key under a prefix (e.g. `telecalling:dashboard:`) in one pass. */
export async function cacheDelPrefix(prefix: string): Promise<number> {
  const fullPrefix = `${NS}:${prefix}`;
  // Same contract as cacheDel: always clear matching in-memory copies, even
  // when KV is bound — otherwise THIS isolate keeps serving stale data.
  let deleted = 0;
  for (const k of [...memory.keys()]) {
    if (k.startsWith(fullPrefix)) {
      memory.delete(k);
      deleted++;
    }
  }
  // Cross-isolate: readers of any key under this prefix see the bump at once.
  await bumpGen(genKeyForPrefix(prefix));
  if (kv) {
    try {
      // KV list() pages in chunks of 1000; loop until exhausted.
      let cursor: string | undefined;
      do {
        const page = await kv.list({ prefix: fullPrefix, cursor });
        for (const k of page.keys) {
          await kv.delete(k.name);
          deleted++;
        }
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);
    } catch (e: any) {
      logger.warn({ err: e?.message, prefix }, 'kv cache prefix delete failed');
    }
  }
  return deleted;
}

/**
 * ── Revision keys (single-key invalidation) ────────────────────────────────
 * A dashboard payload usually fans out into many cache variants (per period,
 * per user, per drill). Invalidating with `cacheDelPrefix` walks the whole
 * prefix — a KV `list()` plus one `delete()` per variant — and drops variants
 * the write cannot have affected. A revision key flips ONE value instead:
 * readers fold the current revisions into their cache key, so a write is a
 * single small put and stale variants simply stop being read (they expire by
 * their own TTL).
 *
 * Read cost is one KV get per name, memoised per isolate for REV_MEMO_MS —
 * a rev bump somewhere else becomes visible here within that window, which is
 * far inside the payload TTL it governs.
 */
const REV_PREFIX = 'rev:';
const REV_MEMO_MS = 10_000;
const revMemo = new Map<string, { value: string; at: number }>();

/** Current revision of a data family ('0' when it has never been bumped).
 *  With the database bound, the revision IS the database generation — read
 *  fresh every time, so a bump in any isolate moves every reader's key. */
export async function cacheRev(name: string): Promise<string> {
  const g = await readGens(`${REV_PREFIX}${name}`, true);
  if (g) return `g${g[`${REV_PREFIX}${name}`] ?? 0}`;
  const memo = revMemo.get(name);
  if (memo && Date.now() - memo.at < REV_MEMO_MS) return memo.value;
  const fullKey = `${NS}:${REV_PREFIX}${name}`;
  let value = '0';
  if (kv) {
    try {
      value = (await kv.get(fullKey)) ?? '0';
    } catch {
      /* KV hiccup → treat as un-bumped; the payload TTL still bounds staleness */
    }
  } else {
    const mem = memory.get(fullKey);
    if (mem) value = String(mem.payload ?? '0');
  }
  revMemo.set(name, { value, at: Date.now() });
  return value;
}

/** `cacheRevs(['a','b'])` → a compact key fragment (`a=1&b=7`). */
export async function cacheRevs(names: string[]): Promise<string> {
  const values = await Promise.all(names.map((n) => cacheRev(n)));
  return names.map((n, i) => `${n}=${values[i]}`).join('&');
}

/** Bump a data family so every cache key that folded it in is abandoned. */
export async function bumpRev(name: string): Promise<string> {
  await bumpGen(`${REV_PREFIX}${name}`);
  const next = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  revMemo.set(name, { value: next, at: Date.now() });
  memory.set(`${NS}:${REV_PREFIX}${name}`, { payload: next, computedAt: Date.now() });
  if (kv) {
    try {
      await kv.put(`${NS}:${REV_PREFIX}${name}`, next);
    } catch (e: any) {
      logger.warn({ err: e?.message, name }, 'kv rev write failed — local rev still advanced');
    }
  }
  return next;
}

/** List cache key names under a prefix (without the `kvx:` namespace).
 *  Paginates fully; capped at `cap` names. Read-only — for manager readouts. */
export async function cacheKeys(prefix: string, cap = 1000): Promise<string[]> {
  const fullPrefix = `${NS}:${prefix}`;
  const out: string[] = [];
  if (kv) {
    try {
      let cursor: string | undefined;
      do {
        const page = await kv.list({ prefix: fullPrefix, cursor });
        for (const k of page.keys) {
          out.push(String(k.name).startsWith(fullPrefix) ? String(k.name).slice(fullPrefix.length) : String(k.name));
          if (out.length >= cap) return out;
        }
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);
    } catch (e: any) {
      logger.warn({ err: e?.message, prefix }, 'kv cache key list failed');
    }
  }
  for (const k of [...memory.keys()]) {
    if (k.startsWith(fullPrefix)) {
      const short = k.slice(fullPrefix.length);
      if (!out.includes(short)) out.push(short);
    }
    if (out.length >= cap) break;
  }
  return out;
}

/**
 * Read-through cache helper. Every route that computes an expensive payload
 * should call `cached` — it serves fresh data, refreshes when stale, and falls
 * back to the stale copy when a refresh fails (never burns retries on D1).
 *
 * Single-flight: concurrent callers for the same key coalesce onto ONE compute
 * (in-memory promise map). When the TTL expires and several users hit at once,
 * only the first caller re-scans the DB; the rest await the same result. This
 * prevents cache stampedes on shared dashboards.
 */
const inFlight = new Map<string, Promise<unknown>>();

export async function cached<T>(key: string, ttlMs: number, compute: () => Promise<T>): Promise<T> {
  return (await cachedWithStatus(key, ttlMs, compute)).value;
}

/** `cached()` plus whether the value came from a fresh cache entry. Callers
 *  that have a cheap live overlay (e.g. call tags on top of cached estimate
 *  rows) can skip it when the value was just computed from the database. */
export async function cachedWithStatus<T>(
  key: string, ttlMs: number, compute: () => Promise<T>,
): Promise<{ value: T; hit: boolean }> {
  // Generations are read BEFORE the hit check and the compute: a write that
  // lands mid-compute bumps past this snapshot, so the stored copy is already
  // marked outdated and the next read recomputes (never serves pre-save data).
  const gens = await readGens(key);
  const e = await readEntry<T>(key, ttlMs);
  if (e && (!gens || (e.gens && sameGens(e.gens, gens)))) return { value: e.value, hit: true };

  // Single-flight per generation: a compute started before a write is never
  // shared with a reader that arrives after it.
  const flightKey = gens ? `${key}#${JSON.stringify(gens)}` : key;
  const existing = inFlight.get(flightKey);
  if (existing) return { value: (await existing) as T, hit: false };

  const job = (async (): Promise<T> => {
    try {
      const computed = await compute();
      await cacheSet(key, computed, ttlMs, gens);
      return computed;
    } catch (e: any) {
      // Graceful degradation: serve stale (even past TTL) rather than error out.
      const stale = await readStale<T>(key);
      if (stale !== null) {
        logger.warn({ err: e?.message, key }, 'cache refresh failed — serving stale copy');
        return stale;
      }
      throw e;
    } finally {
      inFlight.delete(flightKey);
    }
  })();

  inFlight.set(flightKey, job);
  return { value: await job, hit: false };
}

/** Upper bound for stale-on-error fallback: past this age the failure must
 *  surface instead of masking behind ever-older data. Without a bound, a
 *  persistently failing compute would pin clients to an old payload
 *  indefinitely (the in-memory copy has no TTL of its own). */
const STALE_MAX_MS = 15 * 60 * 1000;

function staleWithinBound(computedAt: string): boolean {
  const t = Date.parse(computedAt);
  return Number.isFinite(t) && Date.now() - t <= STALE_MAX_MS;
}

/** Read a cached value ignoring freshness (used only for stale-on-error). */
async function readStale<T>(key: string): Promise<T | null> {
  const fullKey = `${NS}:${key}`;
  if (kv) {
    try {
      const raw = await kv.get(fullKey);
      if (!raw) return null;
      const entry = JSON.parse(raw) as CacheEntry<T>;
      if (!staleWithinBound(entry.computedAt)) return null;
      return entry.value;
    } catch {
      return null;
    }
  }
  const mem = memory.get(fullKey);
  if (!mem) return null;
  if (Date.now() - mem.computedAt > STALE_MAX_MS) {
    memory.delete(fullKey);
    return null;
  }
  return (mem.payload as T) ?? null;
}