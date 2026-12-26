// field-logger-e2e.mjs — end-to-end Field Logger flow against the REAL bundled
// worker + fake D1. Run AFTER build-worker (it imports dist-worker/worker.js):
//   node scripts/build-worker.mjs && node scripts/field-logger-e2e.mjs
// Covers: post → pair → me → visit (idempotent, posting-forced) → expense +
// receipt → console review → settled-409, plus every gate (401/403/400).
// The fake D1 understands a SQL subset, so three mock-only limits are patched
// in-harness (OR IGNORE, LIMIT/OFFSET position, GROUP BY counts) — product SQL
// is written for real D1 and stays untouched.
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const { fakeD1 } = await import(join(HERE, 'd1-mock.mjs'));
const app = (await import(join(HERE, '..', 'dist-worker', 'worker.js'))).default;

// ── mock limits, patched in-harness (product SQL is written for real D1) ──
function wrapDb(raw) {
  return {
    prepare(q) {
      let query = q;
      if (/INSERT OR IGNORE INTO/i.test(query)) query = query.replace(/INSERT OR IGNORE INTO/i, 'INSERT INTO');
      const limitOffset = /LIMIT \? OFFSET \?/i.test(query);
      if (limitOffset) query = query.replace(/LIMIT \? OFFSET \?/i, 'LIMIT ?');
      // The mock's COUNT(*) shortcut drops every other selected column, so a
      // GROUP BY count comes back as one '{n}' row with no key. Compute the
      // grouping here (same rows real D1 would return).
      const groupBy = query.match(/SELECT\s+"?(\w+)"?\s+AS\s+(\w+)\s*,\s*COUNT\(\*\)\s+AS\s+(\w+)\s+FROM/i);
      if (groupBy && /GROUP BY/i.test(query)) {
        const [, col, keyAlias, countAlias] = groupBy;
        const base = query.replace(/SELECT[\s\S]*?FROM/i, 'SELECT * FROM').replace(/GROUP BY[\s\S]*$/i, '');
        const stmt = raw.prepare(base);
        const st = {
          _values: [],
          bind(...v) { st._values = v; return st; },
          async run() { return stmt.bind(...st._values).run(); },
          async all() {
            const { results } = await raw.prepare(base).bind(...st._values).all();
            const counts = new Map();
            for (const r of results) {
              const k = String(r?.[col] ?? '').trim() || '(blank)';
              counts.set(k, (counts.get(k) ?? 0) + 1);
            }
            return { results: [...counts].map(([k, n]) => ({ [keyAlias]: k === '(blank)' ? '' : k, [countAlias]: n })) };
          },
          async first() { const { results } = await st.all(); return results[0] ?? null; },
        };
        return st;
      }
      const stmt = raw.prepare(query);
      const origBind = stmt.bind.bind(stmt);
      stmt.bind = (...v) => origBind(...(limitOffset ? v.slice(0, -1) : v));
      return stmt;
    },
    batch(s) { return raw.batch(s); },
    exec(s) { return raw.exec(s); },
  };
}

const db = wrapDb(fakeD1());
const receipts = new Map();
const env = {
  DB: db, SHARED_SECRET: 't',
  GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y', AUTH_PUBLIC_ORIGIN: 'https://x.test',
  FIELD_RECEIPTS: {
    put: async (k, v, o) => { receipts.set(k, { body: v, httpMetadata: { contentType: o?.httpMetadata?.contentType ?? '' } }); },
    get: async (k) => receipts.get(k) ?? null,
  },
};

const now = new Date().toISOString();
const future = new Date(Date.now() + 3600_000).toISOString();
async function seedUser(id, scopes = []) {
  await db.prepare('INSERT INTO auth_user (id, email, name, picture, isRoot, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, `${id}@x.test`, id, null, 0, now).run();
  await db.prepare('INSERT INTO auth_session (id, userId, expiresAt, createdAt) VALUES (?, ?, ?, ?)')
    .bind(`sess-${id}`, id, future, now).run();
  for (const s of scopes) {
    await db.prepare('INSERT INTO auth_user_scope (id, userId, scopeKey) VALUES (?, ?, ?)')
      .bind(`${id}-${s}`, id, s).run();
  }
}
await seedUser('sh1', ['sales-head']);
await seedUser('nobody', []);
await db.prepare('INSERT INTO HumanResourcesMember (id, name, salesType, salesRegions, active, deleted) VALUES (?, ?, ?, ?, ?, ?)')
  .bind('f1', 'Field One', 'field_staff', '["R1"]', 1, 0).run();
// One book row (a DIFFERENT mill): validates the client-type vocabulary and
// keeps the e2e visit on the new-customer path.
await db.prepare('INSERT INTO core_customer (id, companyName, customerTypeBase, customerTypesJson, status, region, district, cityVerified, cityZoho, phonesJson) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind('c1', 'Other Mill', 'Flour Mill', '["Flour Mill"]', 'active', 'R1', 'Gurugram', '', '', '[]').run();
await db.prepare('INSERT INTO "SalesRegion" (id, code, states, districts, active) VALUES (?, ?, ?, ?, ?)')
  .bind('r1', 'R1', '[]', JSON.stringify(['Gurugram']), 1).run();
await db.prepare('INSERT INTO "SalesGeoState" (stateKey, state, rawState, isUniqueAmongRegion, regions, cityCount, pincodeCount, payload, updatedAt, updatedBy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind('haryana', 'Haryana', 'Haryana', 0, JSON.stringify(['R1']), 1, 0,
    JSON.stringify([{ city_hub: { name: 'Gurugram', latitude: 28.46, longitude: 77.03 }, pincode_range: [], region: 'North' }]),
    now, 'e2e').run();

let n = 0, fail = 0;
async function call(method, path, { session, token, body, rawBody, headers } = {}) {
  const h = { ...(headers ?? {}) };
  if (session) h.cookie = `fos_session=sess-${session}`;
  if (token) h.authorization = `Bearer ${token}`;
  let payload;
  if (rawBody !== undefined) { payload = rawBody; }
  else if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await app.fetch(new Request(`http://local${path}`, { method, headers: h, body: payload }), env, {});
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* bytes */ }
  return { status: res.status, json, text };
}
function check(name, cond, extra = '') {
  n++;
  if (cond) console.log(`ok ${n} - ${name}`);
  else { fail++; console.log(`NOT OK ${n} - ${name} ${extra}`); }
}

// 1. console is session-gated
check('anonymous posting write → 401', (await call('PUT', '/api/sales/field/postings', { body: {} })).status === 401);
check('outsider console read → 403', (await call('GET', '/api/sales/field/postings', { session: 'nobody' })).status === 403);

// 2. console reads the region catalog (no city posting needed)
const regions = await call('GET', '/api/sales/field/regions', { session: 'sh1' });
check('console lists the field region route', regions.status === 200 && (regions.json?.regions?.[0]?.districts?.length ?? 0) > 0, JSON.stringify(regions.json)?.slice(0, 160));
check('outsider cannot read field regions', (await call('GET', '/api/sales/field/regions', { session: 'nobody' })).status === 403);
check('city posting routes retired', (await call('PUT', '/api/sales/field/postings', { session: 'sh1', body: {} })).status === 404);

// 3. pair the phone
const issued = await call('POST', '/api/sales/field/pairing-codes', { session: 'sh1', body: { memberId: 'f1' } });
check('code issued (6 digits)', issued.status === 200 && /^\d{6}$/.test(issued.json?.code ?? ''), JSON.stringify(issued.json)?.slice(0, 120));
check('wrong code refused', (await call('POST', '/api/field-logger/pair', { body: { code: '000000' } })).status === 400);
const paired = await call('POST', '/api/field-logger/pair', { body: { code: issued.json.code, label: 'e2e' } });
check('pair redeems code for fl_ token', paired.status === 200 && String(paired.json?.token ?? '').startsWith('fl_'), `status=${paired.status}`);
const token = paired.json?.token;
check('single-use code spent', (await call('POST', '/api/field-logger/pair', { body: { code: issued.json.code } })).status === 400);
check('attendance-style token refused', (await call('GET', '/api/field-logger/me', { token: 'fc_deadbeef' })).status === 401);

// 4. me + location detection + district-scoped search
const me = await call('GET', '/api/field-logger/me', { token });
check('me returns assigned region + districts + client types', me.status === 200
  && (me.json?.regions ?? []).includes('R1')
  && (me.json?.districts ?? []).some((d) => d.district === 'Gurugram')
  && (me.json?.clientTypes ?? []).includes('Flour Mill'), JSON.stringify(me.json)?.slice(0, 200));
const schema = await call('GET', '/api/field-logger/schema?clientType=Flour%20Mill', { token });
check('schema serves dynamic fields', schema.status === 200 && Array.isArray(schema.json?.sections));
const loc = await call('POST', '/api/field-logger/location', { token, body: { lat: 28.46, lon: 77.03, accuracy: 25 } });
check('location auto-detects district/region', loc.status === 200 && loc.json?.location?.district === 'Gurugram' && loc.json?.location?.region === 'R1', JSON.stringify(loc.json)?.slice(0, 180));
const clients = await call('GET', '/api/field-logger/clients?district=Gurugram', { token });
check('district clients include the master watch client with default type', clients.status === 200
  && (clients.json?.clients ?? []).some((c) => c.id === 'c1' && c.typeBase === 'Flour Mill'), JSON.stringify(clients.json)?.slice(0, 200));
check('out-of-region district refused', (await call('GET', '/api/field-logger/clients?district=Atlantis', { token })).status === 403);
const search = await call('GET', '/api/field-logger/customers/search?q=Other&district=Gurugram', { token });
check('district-scoped search answers', search.status === 200 && Array.isArray(search.json?.results));

// 5. check-in → visit: idempotent, region/district from the detected session
const sessionPayload = { sessionId: 'e2e-session-1', clientId: 'c1', clientName: 'Other Mill', clientType: 'Flour Mill', lat: 28.46, lon: 77.03, accuracy: 20, capturedAt: now };
const ci = await call('POST', '/api/field-logger/checkin', { token, body: sessionPayload });
check('check-in detects region/district', ci.status === 201 && ci.json?.session?.region === 'R1' && ci.json?.session?.city === 'Gurugram', `status=${ci.status} ${JSON.stringify(ci.json)?.slice(0, 180)}`);
const visit = { visitId: 'e2e-visit-1', sessionId: 'e2e-session-1', day: '2026-12-01', millName: 'E2E Test Mill', clientType: 'Flour Mill', keyContact: 'Ram', phone: '9811111111', region: 'R9', city: 'Atlantis' };
const v1 = await call('POST', '/api/field-logger/visits', { token, body: visit });
check('visit filed (201, draft pipeline)', v1.status === 201 && !!v1.json?.draft?.id, `status=${v1.status} ${JSON.stringify(v1.json)?.slice(0, 160)}`);
const v2 = await call('POST', '/api/field-logger/visits', { token, body: visit });
check('retry is idempotent, no double record', v2.status === 200 && v2.json?.created === false);
check('smuggled region/city ignored', v1.json?.draft?.region === 'R1' && v1.json?.draft?.mapped?.city === 'Gurugram', JSON.stringify(v1.json?.draft)?.slice(0, 220));
const detail = await call('GET', '/api/sales/field/visit-sessions/e2e-session-1', { session: 'sh1' });
check('console check-in detail returns linked draft summary', detail.status === 200
  && detail.json?.session?.clientName === 'Other Mill'
  && detail.json?.draft?.id === v1.json?.draft?.id
  && detail.json?.draft?.status === v1.json?.draft?.status, `status=${detail.status} ${JSON.stringify(detail.json)?.slice(0, 200)}`);
check('outsider cannot read a check-in detail', (await call('GET', '/api/sales/field/visit-sessions/e2e-session-1', { session: 'nobody' })).status === 403);

// 6. expenses: merged fares, mandatory proof per head, server total, review
const exp = { day: '2026-12-01', fromPlace: 'A', toPlace: 'B', dealerName: 'E2E Mill', fares: '150', hotelStay: '0', outstationMeal: '25.5', lat: 28.46, lon: 77.03 };
const e1 = await call('POST', '/api/field-logger/expenses', { token, body: exp });
check('expense draft filed with server total', e1.status === 201 && e1.json?.expense?.status === 'draft' && Number(e1.json?.expense?.total) === 175.5, `status=${e1.status} ${JSON.stringify(e1.json)?.slice(0, 180)}`);
const expId = e1.json?.expense?.id;
const noProof = await call('POST', `/api/field-logger/expenses/${expId}/submit`, { token, body: {} });
check('finalize refuses missing proofs per head', noProof.status === 400 && /Proof required/.test(String(noProof.json?.error ?? '')), JSON.stringify(noProof.json)?.slice(0, 160));
for (const head of ['fares', 'fares', 'meal']) {
  const up = await call('PUT', `/api/field-logger/expenses/${expId}/receipts`, {
    token, rawBody: new TextEncoder().encode('fake-png-bytes'),
    headers: { 'content-type': 'image/png', 'x-file-name': `${head}-bill.png`, 'x-expense-head': head },
  });
  check(`receipt uploaded (${head})`, up.status === 201, `status=${up.status} ${JSON.stringify(up.json)?.slice(0, 120)}`);
}
const sub = await call('POST', `/api/field-logger/expenses/${expId}/submit`, { token, body: {} });
check('finalize moves draft to pending with proofs', sub.status === 200 && sub.json?.expense?.status === 'pending', JSON.stringify(sub.json)?.slice(0, 160));
const list = await call('GET', '/api/sales/field/expenses?staffId=f1', { session: 'sh1' });
check('console lists the staffer report with head-tagged proofs', list.status === 200 && (list.json?.rows?.length ?? 0) === 1
  && !!list.json?.rows?.[0]?.memberName
  && (list.json?.rows?.[0]?.receipts?.length ?? 0) === 3
  && (list.json?.rows?.[0]?.receipts ?? []).every((r) => ['fares', 'hotel', 'meal'].includes(r.head)), `status=${list.status} ${JSON.stringify(list.json)?.slice(0, 220)}`);
const ranged = await call('GET', '/api/sales/field/expenses?region=R1&from=2026-12-01&to=2026-12-01', { session: 'sh1' });
check('console expenses filter by date range', ranged.status === 200 && (ranged.json?.rows?.length ?? 0) === 1, `status=${ranged.status} ${JSON.stringify(ranged.json)?.slice(0, 160)}`);
const ap = await call('POST', `/api/sales/field/expenses/${expId}/review`, { session: 'sh1', body: { action: 'approve' } });
check('review approves', ap.status === 200 && ap.json?.expense?.status === 'approved', `status=${ap.status}`);
check('settled report is final', (await call('POST', '/api/field-logger/expenses', { token, body: { ...exp, fares: '1' } })).status === 409);
const e3 = await call('POST', '/api/field-logger/expenses', { token, body: { ...exp, day: '2026-12-02' } });
const e3id = e3.json?.expense?.id;
for (const head of ['fares', 'meal']) {
  await call('PUT', `/api/field-logger/expenses/${e3id}/receipts`, {
    token, rawBody: new TextEncoder().encode('fake-png-bytes'),
    headers: { 'content-type': 'image/png', 'x-file-name': `${head}-bill.png`, 'x-expense-head': head },
  });
}
await call('POST', `/api/field-logger/expenses/${e3id}/submit`, { token, body: {} });
const rej0 = await call('POST', `/api/sales/field/expenses/${e3id}/review`, { session: 'sh1', body: { action: 'reject' } });
check('reject needs a note', rej0.status === 400);
const rej1 = await call('POST', `/api/sales/field/expenses/${e3id}/review`, { session: 'sh1', body: { action: 'reject', note: 'no dealer stamp' } });
check('reject with note lands', rej1.status === 200 && rej1.json?.expense?.status === 'rejected');

console.log(`\n${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
