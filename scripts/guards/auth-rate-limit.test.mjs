// auth-rate-limit.test.mjs — guard sales-academy login limiter isolation and
// production read-capture toggle (login 429 + D1 write-amplification fix).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = (...p) => readFileSync(join(BACKEND_DIR, ...p), 'utf8');
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const rate = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'worker', 'auth-rate-limit.ts'))).href);

function makeContext(path, ip = '203.0.113.10', extraHeaders = {}) {
  const headers = {};
  const reqHeaders = new Map([['cf-connecting-ip', ip]]);
  for (const [k, v] of Object.entries(extraHeaders)) reqHeaders.set(String(k).toLowerCase(), v);
  return {
    headers,
    c: {
      req: { url: `https://founder-os.test${path}`, header: (name) => reqHeaders.get(String(name).toLowerCase()) ?? null },
      header: (name, value) => { headers[String(name).toLowerCase()] = String(value); },
      json: (body, status = 200) => ({ status, body, headers }),
    },
  };
}

describe('auth rate limiter is scoped per route family', () => {
  it('never charges /api/auth/me or admin endpoints to the login bucket', async () => {
    const mw = rate.authRateLimit();
    const ip = '198.51.100.7';
    for (let i = 0; i < 200; i++) {
      const { c } = makeContext('/api/auth/me', ip);
      let passed = false;
      await mw(c, async () => { passed = true; });
      assert.equal(passed, true, '/me must stay open');
    }
    const login = makeContext('/api/auth/google', ip);
    let passed = false;
    await mw(login.c, async () => { passed = true; });
    assert.equal(passed, true, 'login bucket is independent of /me');
    assert.deepEqual(rate.authLimitFor('/api/auth/me'), { key: 'me', max: 1200, windowMs: 60_000 });
    assert.deepEqual(rate.authLimitFor('/api/auth/google'), { key: 'login-start', max: 120, windowMs: 60_000 });
    assert.deepEqual(rate.authLimitFor('/api/auth/google/callback'), { key: 'login-callback', max: 120, windowMs: 60_000 });
    assert.equal(rate.authLimitFor('/api/auth/users').key, 'other');
  });

  it('returns Retry-After and keeps other IPs separate when a bucket is exceeded', async () => {
    const mw = rate.authRateLimit();
    const ip = '198.51.100.8';
    for (let i = 0; i < 120; i++) {
      const { c } = makeContext('/api/auth/google', ip);
      let passed = false;
      await mw(c, async () => { passed = true; });
      assert.equal(passed, true);
    }
    const blocked = makeContext('/api/auth/google', ip);
    let passed = false;
    const out = await mw(blocked.c, async () => { passed = true; });
    assert.equal(passed, false);
    assert.equal(out.status, 429);
    assert.equal(out.body.code, 'RATE_LIMITED');
    assert.match(out.body.error, /^Too many requests/);
    assert.ok(Number(blocked.headers['retry-after']) >= 1);
    assert.equal(blocked.headers['retry-after'], String(out.body.retryAfter));

    const other = makeContext('/api/auth/google', '198.51.100.9');
    await mw(other.c, async () => { passed = true; });
    assert.equal(passed, true, 'another IP has its own bucket');
  });

  it('keys /api/auth/me by session so shared office IPs and tabs do not lock each other out', async () => {
    const mw = rate.authRateLimit();
    const sharedIp = '198.51.100.21';
    for (let i = 0; i < 1200; i++) {
      const { c } = makeContext('/api/auth/me', sharedIp, { cookie: 'fos_session=session-a' });
      let passed = false;
      await mw(c, async () => { passed = true; });
      assert.equal(passed, true);
    }
    const blocked = makeContext('/api/auth/me', sharedIp, { cookie: 'fos_session=session-a' });
    let passed = false;
    const out = await mw(blocked.c, async () => { passed = true; });
    assert.equal(passed, false);
    assert.equal(out.status, 429);

    const other = makeContext('/api/auth/me', sharedIp, { cookie: 'fos_session=session-b' });
    let otherPassed = false;
    await mw(other.c, async () => { otherPassed = true; });
    assert.equal(otherPassed, true, 'another session on the same office IP has its own /me bucket');
  });

  it('prefers the Pages-forwarded x-fos-client-ip over a rewritten cf-connecting-ip', async () => {
    const mw = rate.authRateLimit();
    const proxyIp = '10.0.0.9';
    for (let i = 0; i < 120; i++) {
      const { c } = makeContext('/api/auth/google', proxyIp, { 'x-fos-client-ip': '203.0.113.30' });
      let passed = false;
      await mw(c, async () => { passed = true; });
      assert.equal(passed, true);
    }
    const blocked = makeContext('/api/auth/google', proxyIp, { 'x-fos-client-ip': '203.0.113.30' });
    const out = await mw(blocked.c, async () => {});
    assert.equal(out.status, 429, 'real client exceeded its own login bucket');

    const other = makeContext('/api/auth/google', proxyIp, { 'x-fos-client-ip': '203.0.113.31' });
    let passed = false;
    await mw(other.c, async () => { passed = true; });
    assert.equal(passed, true, 'another real client behind the same proxy IP still logs in');
  });
});

describe('auth + read-capture wiring', () => {
  it('Worker uses the scoped limiter and Pages proxy forwards the real client IP', () => {
    const ctx = be('src', 'worker', 'context.ts');
    assert.match(ctx, /authRateLimit\(\)/);
    assert.doesNotMatch(ctx, /authHits/);
    assert.match(ctx, /withEventDatabase\(\{ \.\.\.c\.env \}\)/);
    assert.match(ctx, /readCaptureEnabled\(c\.env\)/);
    const proxy = readFileSync(join(FRONTEND_SRC, '..', 'functions', 'api', '[[path]].ts'), 'utf8');
    assert.match(proxy, /x-fos-client-ip/);
    assert.match(proxy, /cf-connecting-ip/);
  });

  it('read observations are toggleable and production ships with them off', () => {
    const db = be('src', 'shared', 'event-database.ts');
    assert.match(db, /readCaptureEnabled/);
    assert.match(db, /EVENT_READ_CAPTURE/);
    assert.match(be('src', 'worker', 'cron.ts'), /withEventDatabase/);
    const toml = be('wrangler.toml');
    assert.match(toml, /\[vars\][\s\S]*?EVENT_READ_CAPTURE = "off"[\s\S]*?\[triggers\]/);
    assert.match(toml, /\[env\.staging\.vars\][\s\S]*?EVENT_READ_CAPTURE = "on"/);
  });

  it('frontend auth probe reuses its status (no duplicate /me) and surfaces 429 notices', () => {
    const layout = fe('app', 'layout.tsx');
    assert.match(layout, /ok:r\.ok,status:r\.status,body:b/);
    assert.match(layout, /__fosPreload\.auth\.then/);
    const auth = fe('auth', 'AuthContext.tsx');
    assert.match(auth, /preloaded\.status === 401/);
    assert.match(auth, /preloaded\.status === 429/);
    assert.match(auth, /authNotice/);
    const login = fe('components', 'LoginScreen.tsx');
    assert.match(login, /authNotice/);
    assert.match(login, /Retry session check/);
  });

  it('getMe propagates infrastructure errors instead of returning a false 401', () => {
    const service = be('src/modules/auth/service.ts');
    assert.doesNotMatch(service, /const me = await cached<MeResponse \| null>\([\s\S]*?\)\.catch\(\(\) => null\)/);
    assert.match(service, /const me = await cached<MeResponse \| null>/);
  });

  it('AuthContext clears me only on 401, throttles access-change refreshes and ignores non-access HR events', () => {
    const auth = fe('auth', 'AuthContext.tsx');
    assert.match(auth, /BACKGROUND_REFRESH_MS = 30_000/);
    assert.match(auth, /e\?\.type !== "human-resources" \|\| e\?\.accessChanged !== true/);
    assert.match(auth, /if \(preloaded\.status === 401\)/);
    assert.match(auth, /if \(res\.status === 401\)/);
    assert.match(auth, /keep an existing session/);
    assert.doesNotMatch(auth, /catch\s*\{\s*setMe\(null\)/, 'network errors must not log the user out');
    assert.match(auth, /inFlight/);
    const hrRoute = be('src/worker/routes/human-resources.ts');
    assert.ok((hrRoute.match(/accessChanged: true/g) || []).length >= 3, 'member create/update/delete tag accessChanged');
    assert.match(be('src/worker/routes/delegation.ts'), /accessChanged: true/);
    assert.match(be('src/worker/routes/org.ts'), /accessChanged: true/);
  });
});
