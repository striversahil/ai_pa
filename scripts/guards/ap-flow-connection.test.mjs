import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bundleWorkerToFile } from './_bundle.mjs';
import { sqliteD1, insertRow } from './_sqlite-d1.mjs';

const mod = await import(await bundleWorkerToFile([
  ['manageConnection, matchingSubscription', 'modules/ap-flow/connection.ts'],
  ['bindGatewayContext, call', 'modules/integrations/gateway/index.ts'],
  ['apflowClient', 'modules/integrations/gateway/adapters/ap-flow.ts'],
  ['encryptSecrets', 'modules/integrations/gateway/vault.ts'],
  ['registerApFlowRoutes', 'worker/routes/ap-flow.ts'],
  ['ingestStats, getRow, claimBatch, replayRow', 'modules/ingestion/store.ts'],
  ['Hono', '../node_modules/hono/dist/index.js'],
]));
const origin = 'https://crm.example';
const legacy = origin + '/api/webhooks/ap-flow';
const endpoint = origin + '/api/webhooks/ap_flow/main';
const run = (action, params = {}) => mod.manageConnection('account', origin, { action, ...params });

test('ap_flow outbound fetch avoids unsupported Workers redirect error mode', () => {
  const adapter = readFileSync(join(import.meta.dirname, '..', '..', 'founder-os_backend', 'src', 'modules', 'integrations', 'gateway', 'adapters', 'ap-flow.ts'), 'utf8');
  assert.match(adapter, /redirect: 'manual'/);
  assert.doesNotMatch(adapter, /redirect: 'error'/);
  assert.match(adapter, /unexpected redirect/);
  const wrangler = readFileSync(join(import.meta.dirname, '..', '..', 'founder-os_backend', 'wrangler.toml'), 'utf8');
  assert.match(wrangler, /\[\[services\]\]\s+binding = "AP_FLOW"\s+service = "ap-flow"/);
});

test('ap_flow outbound requests use the AP_FLOW service binding when present', async t => {
  const { db } = sqliteD1(['core_log']);
  const seen = [];
  const AP_FLOW = {
    async fetch(request) {
      seen.push(request);
      return Response.json({ data: { api_key: { scopes: ['read'] } } });
    },
  };
  const env = { DB: db, AP_FLOW };
  mod.bindGatewayContext({ db, env });
  const globalFetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('global fetch should not be used'); });
  const client = mod.apflowClient({
    id: 'account', provider: 'ap_flow', instanceKey: 'main', label: 'ap_flow',
    deliveryMode: 'realtime', baseUrl: 'https://ap-flow.connect-bui2.workers.dev/api/v1',
    config: {}, secrets: { apiKey: 'test-outbound' },
  });
  assert.deepEqual(await client.ping(), { ok: true, scopes: ['read'] });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'https://ap-flow.connect-bui2.workers.dev/api/v1/me');
  assert.equal(seen[0].method, 'GET');
  assert.equal(seen[0].headers.get('authorization'), 'Bearer test-outbound');
  assert.equal(seen[0].redirect, 'manual');
  assert.equal(globalFetch.mock.callCount(), 0);
});

test('ap_flow activity, claims and replay exclude archived providers without deleting history', async () => {
  const { sql, db } = sqliteD1(['hlp_ingested_data']);
  for (const source of ['ap_flow', 'ap_flow:main', 'apXflow:other', 'tally:form']) {
    insertRow(sql, 'hlp_ingested_data', { id: source, source, status: 'pending' });
  }
  assert.equal((await mod.ingestStats(db)).counts.pending, 2);
  assert.equal(await mod.getRow(db, 'tally:form'), null);
  assert.equal(await mod.replayRow(db, 'tally:form'), false);
  assert.deepEqual((await mod.claimBatch(db)).map(r => r.source).sort(), ['ap_flow', 'ap_flow:main']);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM hlp_ingested_data').get().n, 4);
});

test('legacy adoption pauses a duplicate subscription only after the signed test passes', async t => {
  const { sql, db } = sqliteD1(['hlp_integration_instance', 'core_log']);
  const env = { DB: db, VAULT_KEY: 'test-key', AP_FLOW_WEBHOOK_SECRET: 'test-signature' };
  mod.bindGatewayContext({ db, env });
  insertRow(sql, 'hlp_integration_instance', { id: 'account', provider: 'ap_flow', instanceKey: 'main', enabled: 1,
    configJson: '{}', encryptedSecrets: await mod.encryptSecrets({ apiKey: 'test-outbound' }, env.VAULT_KEY) });
  const oldSub = { id: 'old', name: 'Legacy', url: legacy, enabled: true, events: ['lead.created', 'message.inbound'], channels: [] };
  const duplicate = { id: 'dup', name: 'Manual duplicate', url: endpoint, enabled: true, events: ['*'], channels: [] };
  let pausedDuplicate = false;
  let tested = false;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const path = url.pathname.slice(8);
    const method = opts.method;
    const ok = data => Response.json({ data });
    if (method === 'GET' && path === 'me') return ok({ api_key: { scopes: ['read', 'webhooks:manage'] } });
    if (method === 'GET' && path === 'webhooks/events') return ok({ events: ['lead.created', 'message.inbound', 'lead.updated'] });
    if (method === 'GET' && path === 'webhooks/subscriptions') return ok({ subscriptions: [oldSub, duplicate] });
    if (method === 'PATCH' && path === 'webhooks/subscriptions/old') { Object.assign(oldSub, JSON.parse(opts.body)); return ok({ subscription: oldSub }); }
    if (method === 'PATCH' && path === 'webhooks/subscriptions/dup') {
      const body = JSON.parse(opts.body);
      if (body.enabled === false) pausedDuplicate = true;
      Object.assign(duplicate, body);
      return ok({ subscription: duplicate });
    }
    if (method === 'POST' && path === 'webhooks/subscriptions/old/test') {
      tested = true;
      return ok({ delivery: { subscription_id: oldSub.id, status: 'DELIVERED', response_status: 202 } });
    }
    assert.fail(`${method} ${path}`);
  });
  const result = await mod.manageConnection('account', origin, {
    action: 'save', events: ['lead.updated'], enabled: true, channels: [],
  });
  assert.equal(tested, true);
  assert.equal(pausedDuplicate, true);
  assert.match(result.message, /Paused 1 duplicate/);
  assert.equal(oldSub.url, endpoint);
  assert.equal(duplicate.enabled, false);
  assert.match(sql.prepare("SELECT configJson FROM hlp_integration_instance WHERE id='account'").get().configJson, /"subscriptionId":"old"/);
});

test('adopt one subscription, preserve dedupe across URLs, reject forged callbacks and isolate staging', async t => {
  const { sql, db } = sqliteD1(['hlp_integration_instance', 'hlp_ingested_data', 'core_log']);
  sql.exec('CREATE UNIQUE INDEX dedup ON hlp_ingested_data(source,externalEventId)');
  const env = { DB: db, VAULT_KEY: 'test-key', AP_FLOW_WEBHOOK_SECRET: 'test-signature' };
  mod.bindGatewayContext({ db, env });
  insertRow(sql, 'hlp_integration_instance', { id: 'account', provider: 'ap_flow', instanceKey: 'main', enabled: 1,
    configJson: '{}', encryptedSecrets: await mod.encryptSecrets({ apiKey: 'test-outbound' }, env.VAULT_KEY) });
  const app = new mod.Hono();
  mod.registerApFlowRoutes(app);
  let secret = env.AP_FLOW_WEBHOOK_SECRET;
  async function send(url, id, key = secret, stamp = String(Math.floor(Date.now()/1000))) {
    const body = JSON.stringify({ id, type: 'test', data: {} });
    const sig = createHmac('sha256', key).update(`${stamp}.${body}`).digest('hex');
    return app.request(url, { method: 'POST', body, headers: { 'x-apflow-timestamp': stamp, 'x-apflow-signature': `sha256=${sig}` } }, env);
  }
  const sub = { id: 'sub', url: legacy, enabled: true, events: ['lead.created'], channels: [] };
  const ops = [];
  let failTest = true;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url.origin, 'https://ap-flow.connect-bui2.workers.dev');
    assert.equal(opts.headers.get('authorization'), 'Bearer test-outbound');
    assert.equal(opts.redirect, 'manual');
    const op = `${opts.method} ${url.pathname.slice(8)}`;
    ops.push(op);
    const ok = data => Response.json({ data });
    if (op === 'GET me') return ok({ api_key: { scopes: ['read', 'webhooks:manage'] } });
    if (op === 'GET webhooks/events') return ok({ events: ['lead.created', 'message.inbound', 'lead.updated'] });
    if (op === 'GET webhooks/subscriptions') return ok({ subscriptions: [sub] });
    if (op === 'GET webhooks/deliveries') return ok({ deliveries: [] });
    if (op === 'PATCH webhooks/subscriptions/sub') { Object.assign(sub, JSON.parse(opts.body)); return ok({ subscription: sub }); }
    if (op === 'POST webhooks/subscriptions/sub/rotate') { secret = 'rotated-secret'; return ok({ secret }); }
    if (op === 'POST webhooks/subscriptions/sub/test') {
      const res = await send(sub.url, crypto.randomUUID(), failTest && sub.url === endpoint ? 'wrong' : secret);
      return ok({ delivery: { subscription_id: sub.id, status: res.ok ? 'DELIVERED' : 'FAILED', response_status: res.status } });
    }
    assert.fail(op);
  });
  assert.equal((await send(legacy, 'first')).status, 202);
  assert.equal((await send(endpoint, 'first')).status, 404);
  await assert.rejects(run('save'), /Signed test/);
  assert.equal(sub.url, legacy);
  failTest = false;
  await run('save', { events: ['lead.updated'] });
  assert.equal(sub.url, endpoint);
  assert.deepEqual(sub.events, ['lead.created', 'message.inbound', 'lead.updated']);
  assert.equal(ops.includes('POST webhooks/subscriptions'), false);
  assert.equal((await (await send(endpoint, 'first')).json()).duplicate, true);
  assert.equal((await send(endpoint, 'expired', secret, '123')).status, 401);
  await run('rotate');
  assert.equal((await send(legacy, 'old', env.AP_FLOW_WEBHOOK_SECRET)).status, 401);
  assert.equal((await send(endpoint, 'good')).status, 202);
  assert.equal(sql.prepare(`SELECT count(*) AS n FROM hlp_ingested_data WHERE externalEventId IN ('old','expired')`).get().n, 0);
  assert.doesNotMatch(JSON.stringify([await run('status'), await run('activity')]), /rotated-secret|test-outbound|test-signature/);
  const selected = mod.matchingSubscription([sub, { ...sub, id: 'duplicate', url: endpoint }], endpoint, legacy);
  assert.equal(selected.sub.id, sub.id);
  assert.equal(selected.duplicates.length, 1);
  const n = ops.length;
  env.STAGING_PROXY_SECRET = 'isolated';
  await assert.rejects(run('save'), /staging/);
  assert.equal(ops.length, n);
});
