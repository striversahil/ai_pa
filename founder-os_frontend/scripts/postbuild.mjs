/**
 * postbuild.mjs — static-export cleanup + PWA service-worker generation.
 *
 * 1. Remove out/404.html so Cloudflare Pages enables SPA fallback (deep links
 *    like /enquiries resolve to the app shell).
 * 2. Scan out/ for built assets and emit out/sw.js with a precache manifest of
 *    the app shell, so the PWA works offline after first load.
 */
import { rm, readdir, writeFile, stat, readFile, mkdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBuildMeta } from './build-meta.mjs';

const OUT = new URL('../out/', import.meta.url);
const OUT_PATH = fileURLToPath(OUT);

const NOT_FOUND = new URL('../out/404.html', import.meta.url);
const exists = async (p) => {
  try { await stat(p); return true; } catch (e) { if (e && e.code === 'ENOENT') return false; throw e; }
};

await rm(NOT_FOUND, { force: true });
if (await exists(NOT_FOUND)) {
  throw new Error('postbuild: out/404.html survived removal — Cloudflare Pages would disable the SPA fallback and every deep link would 404');
}
console.log('postbuild: removed out/404.html → Cloudflare Pages SPA fallback enabled');

// A 404 page INSIDE the hashed-asset tree makes Pages answer a missing
// /_next/static/* request with a real 404 instead of the SPA index.html.
// Without it, a stale chunk URL gets 200 text/html + the immutable header from
// public/_headers, and that HTML response poisons the URL for a year.
const ASSET_404_DIR = new URL('../out/_next/static/', import.meta.url);
await mkdir(ASSET_404_DIR, { recursive: true });
await writeFile(
  new URL('404.html', ASSET_404_DIR),
  '<!doctype html><meta charset="utf-8"><title>Asset not found</title><p>Asset not found</p>\n',
  'utf8',
);

// This build must really have produced a static export: a `next build` that
// skipped the export leaves the previous out/ in place, which is what a stale
// deploy ships.
const indexHtml = await readFile(new URL('../out/index.html', import.meta.url), 'utf8').catch(() => '');
if (!indexHtml) {
  throw new Error('postbuild: out/index.html is missing — the build did not produce a static export (check output: "export" in next.config.ts)');
}
const referenced = [...indexHtml.matchAll(/(?:src|href)="(\/_next\/[^"]+)"/g)]
  .map((m) => m[1].split('?')[0])
  .filter((v, i, a) => a.indexOf(v) === i);

// ── collect built assets (relative paths, no leading slash) ─────────────────
const ASSET_EXT = new Set(['.js', '.css', '.png', '.svg', '.ico', '.webp', '.avif', '.woff', '.woff2', '.ttf', '.webmanifest', '.txt']);
const SKIP = new Set(['sw.js', 'icons']);
const assets = [];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    if (SKIP.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) await walk(full);
    else if (ASSET_EXT.has(e.name.slice(e.name.lastIndexOf('.')))) {
      assets.push('/' + relative(OUT_PATH, full).split('\\').join('/'));
    }
  }
}
await walk(OUT_PATH);

// Everything index.html references must exist in THIS out/.
const assetSet = new Set(assets);
const missing = referenced.filter((r) => !assetSet.has(r));
if (missing.length) {
  throw new Error('postbuild: out/index.html references ' + missing.length + ' asset(s) this build did not produce — stale out/, run the prebuild clean:\n  ' + missing.join('\n  '));
}
// Exactly one webpack runtime may exist (production served two: index.html and
// sw.js came from different builds).
const runtimes = assets.filter((a) => /\/webpack-[^/]+\.js$/.test(a));
const usedRuntime = referenced.filter((r) => /\/webpack-[^/]+\.js$/.test(r));
if (runtimes.length !== 1 || usedRuntime.length !== 1 || runtimes[0] !== usedRuntime[0]) {
  throw new Error('postbuild: out/ carries ' + runtimes.length + ' webpack runtime(s) but index.html uses ' + (usedRuntime.join(', ') || 'none') + ' — mixed builds in out/');
}

// Precache ONLY the app shell (the entry HTML + the JS/CSS/font assets that
// index.html itself references). The previous manifest cached every lazy
// chunk, editor/PDF/chart library and font in the build (~215 files / 9 MB)
// on install, competing with the first screen's network and storage. Lazy
// chunks and fonts are cached at runtime the first time a view asks for them.
const precache = [...new Set(['/', '/manifest.webmanifest', ...referenced])].filter((p) => p === '/' || assetSet.has(p));

// Release identity comes from prebuild/build-meta.mjs (same id the client
// bundle inlined as NEXT_PUBLIC_BUILD_ID). version.json is deployed beside the
// assets and read by the Pages Function GET /api/app-version.
const meta = readBuildMeta();
const BUILD_ID = String(meta.buildId);
const SAFE_ID = BUILD_ID.replace(/[^a-zA-Z0-9_-]/g, '_');
const BUILD_EPOCH = Number.isFinite(Date.parse(meta.builtAt)) ? Date.parse(meta.builtAt) : Date.now();
const VERSION = `fos-${BUILD_EPOCH}-${SAFE_ID}`;

const versionInfo = {
  version: meta.version || '0.0.0',
  buildId: BUILD_ID,
  builtAt: meta.builtAt,
  commit: meta.commit || '',
  ...(process.env.APP_UPDATE_MANDATORY === '1' || process.env.APP_UPDATE_MANDATORY === 'true' ? { mandatory: true } : {}),
  ...(process.env.APP_MIN_VERSION ? { minVersion: String(process.env.APP_MIN_VERSION) } : {}),
};
await writeFile(new URL('../out/version.json', import.meta.url), JSON.stringify(versionInfo, null, 2) + '\n', 'utf8');

const sw = `/* PWA service worker — generated at build time by scripts/postbuild.mjs */
const VERSION = ${JSON.stringify(VERSION)};
const BUILD_EPOCH = ${BUILD_EPOCH};
const PRECACHE = ${JSON.stringify(precache)};
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_AGE_MS = 7 * DAY_MS;
const MAX_OLD_CACHES = 4;

self.addEventListener('install', (event) => {
  // Never skipWaiting here: a new worker waits until the deployment manager
  // asks it to take over. Existing tabs are not yanked out from under users.
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Keep recent previous build caches so tabs still running an older bundle
    // (or another window) can keep loading their chunks during the grace
    // window. Legacy fos-v* caches stay untouched (bounded, one scheme).
    const keys = await caches.keys();
    const timed = keys
      .map((k) => {
        const m = /^fos-(\\d+)-/.exec(k);
        return m ? { k, ts: Number(m[1]) } : null;
      })
      .filter(Boolean)
      .filter((x) => x.k !== VERSION)
      .sort((a, b) => b.ts - a.ts);
    const drop = new Set();
    timed.forEach((x, i) => {
      if (BUILD_EPOCH - x.ts > MAX_CACHE_AGE_MS || i >= MAX_OLD_CACHES) drop.add(x.k);
    });
    if (drop.size) await Promise.all([...drop].map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function cacheableAsset(res, pathname) {
  if (!res || !res.ok) return false;
  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) return false;
  if (pathname.endsWith('.js') && !ct.includes('javascript')) return false;
  if (pathname.endsWith('.css') && !ct.includes('text/css')) return false;
  return true;
}

async function matchValidAsset(request, pathname) {
  const keys = await caches.keys();
  for (const key of keys) {
    const cache = await caches.open(key);
    const cached = await cache.match(request);
    if (!cached) continue;
    if (cacheableAsset(cached, pathname)) return cached;
    // Drop a poisoned text/html fallback cached by an older worker.
    await cache.delete(request);
  }
  return null;
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Never intercept non-GET, same-origin API/auth/live events (cookies + realtime).
  if (url.origin !== self.location.origin) return;
  if (event.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname === '/version.json') return;

  // Navigations: network-first, fall back to cached shell when offline.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put('/', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('/').then((r) => r || caches.match(event.request)))
    );
    return;
  }

  // Hashed Next.js assets are immutable: serve a cache hit immediately and
  // only touch the network on a miss. Never cache a Pages SPA-fallback HTML
  // response under a chunk URL (it breaks module loading permanently).
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith((async () => {
      const cached = await matchValidAsset(event.request, url.pathname);
      if (cached) return cached;
      // Bypass a poisoned HTTP/CDN cache entry for this exact asset URL by
      // fetching a versioned query (Pages serves the same static file for it)
      // and storing the bytes under the real URL in the current cache.
      const bust = new URL(event.request.url);
      bust.searchParams.set('__fos_v', VERSION);
      const res = await fetch(bust.toString(), { cache: 'no-store' });
      if (cacheableAsset(res, url.pathname)) {
        const copy = res.clone();
        const cache = await caches.open(VERSION);
        await cache.put(event.request, copy);
        return res;
      }
      if (res && res.ok) {
        return new Response('', { status: 504, statusText: 'Chunk missing' });
      }
      return res;
    })());
    return;
  }

  // Other same-origin static files (icons, vendor maps, logos): stale-while-revalidate.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request)
        .then((res) => {
          if (cacheableAsset(res, url.pathname)) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(event.request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      if (cached) {
        event.waitUntil(network.catch(() => undefined));
        return cached;
      }
      return network;
    })
  );
});
`;

await writeFile(new URL('../out/sw.js', import.meta.url), sw, 'utf8');
console.log(`postbuild: wrote version.json buildId=${BUILD_ID} and sw.js (precaching ${precache.length} assets)`);
