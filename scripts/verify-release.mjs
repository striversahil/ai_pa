#!/usr/bin/env node
// verify-release.mjs — prove a deployed frontend/worker pair is healthy.
// Checks deep-link SPA shell, /api/status, /api/app-version buildId,
// auth redirect + gating, and optional staging Worker lock.
//
// Env: BASE_URL, EXPECTED_BUILD_ID, EXPECT_AUTH=1, WORKER_URL,
//      STAGING_PROXY_SECRET, CF_ACCESS_CLIENT_ID/CF_ACCESS_CLIENT_SECRET.
const BASE = (process.env.BASE_URL || '').replace(/\/$/, '');
const EXPECTED = process.env.EXPECTED_BUILD_ID || '';
const EXPECT_AUTH = process.env.EXPECT_AUTH === '1';
const WORKER = (process.env.WORKER_URL || '').replace(/\/$/, '');
const STAGING_SECRET = process.env.STAGING_PROXY_SECRET || '';
const ACCESS_HEADERS = process.env.CF_ACCESS_CLIENT_ID && process.env.CF_ACCESS_CLIENT_SECRET
  ? { 'CF-Access-Client-Id': process.env.CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': process.env.CF_ACCESS_CLIENT_SECRET }
  : {};
const DEEP_LINKS = ['/', '/automations', '/leave', '/session/leaderboard', '/crm'];
const SHELL_MARK = 'app/page-';

if (!BASE) {
  console.error('verify-release: BASE_URL is required');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path, init = {}) {
  const res = await fetch(BASE + path, {
    redirect: 'manual',
    headers: { 'cache-control': 'no-cache', ...ACCESS_HEADERS, ...(init.headers || {}) },
    ...init,
  });
  return { status: res.status, headers: res.headers, body: await res.text() };
}

async function verify() {
  const failures = [];
  let root = null;
  try {
    root = await get('/');
    if (root.status !== 200 || !root.body.includes(SHELL_MARK)) {
      failures.push(`/ → ${root.status} (not the app shell)`);
      root = null;
    }
  } catch (e) { failures.push(`/ → ${e.message || e}`); }
  if (root) {
    for (const path of DEEP_LINKS.filter((p) => p !== '/')) {
      try {
        const r = await get(path);
        if (r.status !== 200) failures.push(`${path} → ${r.status}`);
        else if (r.body !== root.body) failures.push(`${path} → not the app shell (${r.body.length} vs ${root.body.length} bytes)`);
      } catch (e) { failures.push(`${path} → ${e.message || e}`); }
    }
    try {
      const nf = await get('/404.html');
      if (nf.body !== root.body) failures.push('/404.html → its own page (SPA fallback OFF)');
    } catch (e) { failures.push(`/404.html → ${e.message || e}`); }
  }
  try {
    const status = await get('/api/status');
    if (status.status !== 200 || !status.body.includes('"success":true')) failures.push(`/api/status → ${status.status}`);
  } catch (e) { failures.push(`/api/status → ${e.message || e}`); }
  try {
    const v = await get('/api/app-version');
    if (v.status !== 200) failures.push(`/api/app-version → ${v.status}`);
    else {
      const json = JSON.parse(v.body);
      if (!json.buildId) failures.push('/api/app-version → missing buildId');
      if (json.buildId && EXPECTED && json.buildId !== EXPECTED) {
        failures.push(`/api/app-version → buildId ${json.buildId}, expected ${EXPECTED}`);
      }
      if (!/no-store|no-cache/i.test(v.headers.get('cache-control') || '')) failures.push('/api/app-version → not no-store');
    }
  } catch (e) { failures.push(`/api/app-version → ${e.message || e}`); }
  try {
    const me = await get('/api/auth/me');
    if (me.status !== 401) failures.push(`/api/auth/me unauthenticated → ${me.status} (expected 401)`);
  } catch (e) { failures.push(`/api/auth/me → ${e.message || e}`); }
  if (EXPECT_AUTH) {
    try {
      const login = await get('/api/auth/google');
      const loc = login.headers.get('location') || '';
      if (login.status !== 302 || !loc.includes('accounts.google.com') || !loc.includes(encodeURIComponent(BASE + '/api/auth/google/callback'))) {
        failures.push(`/api/auth/google → ${login.status} ${loc.slice(0, 120)}`);
      }
    } catch (e) { failures.push(`/api/auth/google → ${e.message || e}`); }
  }
  if (WORKER && STAGING_SECRET) {
    try {
      const direct = await fetch(WORKER + '/api/status', { cache: 'no-store' });
      if (direct.status !== 403) failures.push(`staging Worker direct /api/status → ${direct.status} (expected 403 without proxy secret)`);
    } catch (e) { failures.push(`staging Worker direct → ${e.message || e}`); }
  }
  return failures;
}

for (let attempt = 1; attempt <= 12; attempt++) {
  const failures = await verify();
  if (!failures.length) {
    console.log(`verify-release: ${BASE} verified — ${DEEP_LINKS.join(', ')} + /api/status + /api/app-version${EXPECTED ? ` (${EXPECTED})` : ''}`);
    process.exit(0);
  }
  if (attempt === 12) {
    console.error(`verify-release: FAILED\n  ${failures.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`verify-release: waiting for ${BASE} (${failures.join('; ')})`);
  await sleep(5000);
}
