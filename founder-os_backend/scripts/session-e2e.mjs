// session-e2e.mjs — /api/session against the bundled worker with REAL signed-in
// viewers (auth enabled, sessions seeded into the fake D1). No network/LLM.
// Run after build-worker: node scripts/session-e2e.mjs   (exit 1 on failure)
import { fakeD1 } from './d1-mock.mjs';
const app = (await import('../dist-worker/worker.js')).default;

const db = fakeD1();
const env = {
  DB: db, SHARED_SECRET: 'test-secret',
  GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y', AUTH_PUBLIC_ORIGIN: 'https://example.test',
};
const future = new Date(Date.now() + 3600_000).toISOString();
const now = new Date().toISOString();
async function seed(id, scopes, { isRoot = 0 } = {}) {
  await db.prepare('INSERT INTO auth_user (id, email, name, picture, isRoot, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, `${id}@example.test`, id, null, isRoot, now).run();
  await db.prepare('INSERT INTO auth_session (id, userId, expiresAt, createdAt) VALUES (?, ?, ?, ?)')
    .bind(`sess-${id}`, id, future, now).run();
  for (const s of scopes) {
    await db.prepare('INSERT INTO auth_user_scope (id, userId, scopeKey) VALUES (?, ?, ?)').bind(`${id}-${s}`, id, s).run();
  }
}
await seed('root', [], { isRoot: 1 });
await seed('stockkeeper', ['stock']);
await seed('accountant', ['accounts']);
await seed('dispatcher', ['dispatch']);
await seed('nobody', []);

const call = async (path, who) => {
  const headers = who ? { cookie: `fos_session=sess-${who}` } : {};
  const res = await app.fetch(new Request(`http://local${path}`, { headers }), env, {});
  let body = null; try { body = await res.json(); } catch {}
  return { status: res.status, body };
};

let fail = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); if (!ok) fail++; };
const slugs = (b) => (Array.isArray(b) ? b.map((w) => w.slug).sort() : null);

// Prime the registry so Automation rows exist (registry-boot path).
await call('/api/automations', 'root');

let r = await call('/api/session');
check('GET /api/session anonymous → 401', r.status === 401);
r = await call('/api/session', 'stockkeeper');
check('GET /api/session signed-in → 200 + user', r.status === 200 && r.body?.user?.id === 'stockkeeper' && r.body.isAdmin === false, JSON.stringify(slugs(r.body?.workspaces)));
check('stockkeeper sees only stock', JSON.stringify(slugs(r.body?.workspaces)) === '["stock"]');

r = await call('/api/session/workspaces', 'accountant');
check('accountant sees accounts + debtors-tracker (legacy accounts scope)', JSON.stringify(slugs(r.body)) === '["accounts","debtors-tracker"]', JSON.stringify(slugs(r.body)));
r = await call('/api/session/workspaces', 'nobody');
check('no-grant user sees nothing', r.status === 200 && Array.isArray(r.body) && r.body.length === 0);
r = await call('/api/session/workspaces', 'root');
const rootSlugs = slugs(r.body) ?? [];
check('root sees every dashboard workspace, no headless/aliases', rootSlugs.length > 5 && !rootSlugs.includes('telecalling') && !rootSlugs.includes('payment-tracker') && !rootSlugs.includes('master-data'), `${rootSlugs.length} workspaces`);

// Non-admin list must equal the dashboard subset of the legacy non-admin GET /api/automations.
for (const who of ['stockkeeper', 'accountant', 'nobody']) {
  const legacy = await call('/api/automations', who);
  const want = (legacy.body ?? []).filter((a) => a.hasDashboard && a.slug !== 'payment-tracker').map((a) => a.slug).sort();
  const got = slugs((await call('/api/session/workspaces', who)).body);
  check(`${who}: session list == legacy dashboard list`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
}

// Data endpoint: same result on both paths for signed-in viewers.
for (const [who, slug] of [['accountant', 'debtors-tracker'], ['stockkeeper', 'debtors-tracker'], ['accountant', 'accounts'], ['dispatcher', 'accounts'], ['root', 'stock'], ['nobody', 'master-data']]) {
  const a = await call(`/api/automations/${slug}/data`, who);
  const b = await call(`/api/session/workspaces/${slug}/data`, who);
  const norm = (x) => JSON.stringify(x.body).replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '').replace(/\d{1,2}:\d{2}:\d{2}\s?(am|pm)/gi, '');
  check(`${who} ${slug}: old == new (${a.status})`, a.status === b.status && norm(a) === norm(b), a.status !== b.status ? `${a.status} vs ${b.status}` : '');
}
r = await call('/api/session/workspaces/debtors-tracker/data', 'stockkeeper');
check('debtors-tracker refused without scope (403)', r.status === 403);
r = await call('/api/session/workspaces/accounts/data', 'nobody');
check('accounts workspace refused without grant (403)', r.status === 403, String(r.status));
r = await call('/api/session/workspaces/accounts/data', 'dispatcher');
check('dispatch grant sees the full accounts dashboard', r.status === 200 && Array.isArray(r.body?.items) && Array.isArray(r.body?.threads), String(r.status));
r = await call('/api/accounts/tasks/nonexistent/thread', 'nobody');
check('accounts thread refused without grant (403)', r.status === 403, String(r.status));
for (const who of ['accountant', 'dispatcher']) {
  r = await call('/api/accounts/tasks/nonexistent/thread?slot=junior', who);
  check(`${who} may open any lane thread (gate passes → 404)`, r.status === 404, String(r.status));
}
r = await call('/api/session/workspaces/master-data/data', 'nobody');
check('master-data refused without grant (403)', r.status === 403);
r = await call('/api/session/workspaces/stock/data');
check('non-public workspace data needs a session (401)', r.status === 401);
r = await call('/api/session/workspaces/telecalling/data');
check('telecalling data needs a session (401)', r.status === 401, String(r.status));
r = await call('/api/automations/telecalling/data');
check('telecalling data alias needs a session (401)', r.status === 401, String(r.status));
// Signed in but never approved (no scope, no role): no sales data at all.
for (const p of ['/api/session/workspaces/telecalling/data', '/api/automations/telecalling/data', '/api/enquiries', '/api/enquiries/x', '/api/leads/capture', '/api/core-quotes', '/api/estimates']) {
  r = await call(p, 'nobody');
  check(`unapproved login refused: ${p} (403)`, r.status === 403, String(r.status));
}
r = await call('/api/session/workspaces/telecalling/data', 'stockkeeper');
check('approved login reads telecalling data', r.status === 200, String(r.status));
for (const [who, want] of [[undefined, 401], ['nobody', 403], ['stockkeeper', 403]]) {
  r = await call('/api/debug/egress', who);
  check(`debug routes refuse ${who ?? 'anonymous'} (${want})`, r.status === want, String(r.status));
}
for (const [who, want] of [[undefined, 401], ['nobody', 403], ['stockkeeper', 403], ['root', 200]]) {
  r = await call('/api/master-data/export/fields', who);
  check(`customer export: ${who ?? 'anonymous'} → ${want}`, r.status === want, String(r.status));
}

r = await call('/api/estimates/movement');
check('movement needs a session (401)', r.status === 401);
r = await call('/api/estimates/movement?from=2026-11-01&to=2026-11-14', 'stockkeeper');
check('movement signed-in → 200 + shape', r.status === 200 && r.body?.salesOrders && r.body?.byRegion && r.body?.from === '2026-11-01', String(r.status));
r = await call('/api/estimates/segments');
check('segments needs a session (401)', r.status === 401);
r = await call('/api/estimates/segments', 'stockkeeper');
check('segments signed-in → 200 + map', r.status === 200 && r.body && typeof r.body === 'object', String(r.status));
// District round-trip: book row → paged list filters on it + summary lists it.
await db.prepare("INSERT INTO core_customer (id, zohoCustomerId, displayName, region, state, district, status) VALUES (?, ?, ?, ?, ?, ?, ?)")
  .bind('e2e-1', 'e2e-1', 'E2E Traders', 'R1', 'Uttar Pradesh', 'Lucknow', 'Active').run();
r = await call('/api/master-data/customers?district=Lucknow', 'nobody');
check('master-data list refused without grant (403)', r.status === 403, String(r.status));
r = await call('/api/master-data/customers?district=Lucknow&q=e2e', 'root');
check('master-data paged list filters by district', r.status === 200 && r.body?.total >= 1 && (r.body?.rows ?? []).every((x) => x?.district === 'Lucknow'), JSON.stringify({ s: r.status, total: r.body?.total }));
// Summary: gate + shape only — d1-mock cannot evaluate GROUP BY/aggregate SQL
// (semantics were parity-checked against the live book, see list-query.ts).
r = await call('/api/master-data/summary?region=R1&state=Uttar+Pradesh', 'nobody');
check('master-data summary refused without grant (403)', r.status === 403, String(r.status));
r = await call('/api/master-data/summary?region=R1&state=Uttar+Pradesh', 'root');
check('master-data summary shape', r.status === 200 && Array.isArray(r.body?.options?.districts) && typeof r.body?.summary?.total === 'number' && typeof r.body?.byRegion === 'object', String(r.status));
r = await call('/api/estimates/movement?from=junk&region=R9', 'stockkeeper');
check('movement clamps bad range/region', r.status === 200 && r.body?.from === r.body?.to && r.body?.region === 'all', JSON.stringify({ from: r.body?.from, to: r.body?.to, region: r.body?.region }));

console.log(fail ? `\n${fail} FAILED` : '\nall session checks passed');
process.exit(fail ? 1 : 0);
