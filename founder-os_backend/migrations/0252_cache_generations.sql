-- 0252 — Cache generations (2026-12-17).
-- Database-backed invalidation for the shared KV cache (shared/cache-gens.ts):
-- every cacheDel / cacheDelPrefix / bumpRev bumps the generation of its key or
-- prefix here, and every cached read compares the generations it was built
-- from with these rows before serving. Strongly consistent across Worker
-- isolates, unlike per-isolate memory or KV.
CREATE TABLE IF NOT EXISTS CacheGen (k TEXT PRIMARY KEY, gen INTEGER NOT NULL DEFAULT 0);
