// auth-login-state — Google sign-in only completes in the browser that started
// it (2026-12-23): `state` is random, kept in an HttpOnly cookie, and checked.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, bundleToFile, bundleWorkerToFile } from './_bundle.mjs';

const s = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/auth/session.ts'))).href);
const io = await import(pathToFileURL(await bundleWorkerToFile([['authLogin, authCallback', 'modules/auth/routes-parts/io.ts']])).href);
const env = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'x', AUTH_PUBLIC_ORIGIN: 'https://app' };
const pair = (setCookie) => setCookie.split(';')[0];

it('login sends the state to Google and to the browser', async () => {
  const r = await io.authLogin(env, 'https://app', null, true);
  const state = new URL(r.redirect).searchParams.get('state');
  assert.match(state, /^[a-f0-9-]{36}$/);
  assert.match(r.setCookie, /HttpOnly/);
  assert.match(r.setCookie, /SameSite=Lax/);
  assert.match(r.setCookie, /Secure/);
  assert.ok(s.stateMatches(state, `other=1; ${pair(r.setCookie)}`));
  const again = await io.authLogin(env, 'https://app', pair(r.setCookie), true);
  assert.equal(new URL(again.redirect).searchParams.get('state'), state, 'a second tab does not cancel the first');
});

it('the callback refuses a missing or foreign state before touching Google', async () => {
  const mine = pair(s.stateCookieHeader('11111111-1111-1111-1111-111111111111', true));
  for (const [state, cookie] of [[null, mine], ['x', null], ['22222222-2222-2222-2222-222222222222', mine], ['', 'fos_oauth_state=']]) {
    const r = await io.authCallback(env, new Proxy({}, { get() { throw new Error('store touched'); } }), 'code', 'https://app', true, state, cookie);
    assert.equal(r.status, 400);
    assert.match(r.body.error, /expired/);
  }
});

it('the Worker passes state and cookie, and appends both cookies', () => {
  const route = readFileSync(join(BACKEND_DIR, 'src/worker/routes/auth.ts'), 'utf8');
  assert.match(route, /c\.req\.query\('state'\) \?\? null, c\.req\.header\('cookie'\)/);
  assert.match(route, /append: true/);
});
