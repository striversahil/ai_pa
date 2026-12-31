import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bundleWorkerToFile } from './_bundle.mjs';
import { sqliteD1, insertRow } from './_sqlite-d1.mjs';

const BACKEND = join(import.meta.dirname, '..', '..', 'founder-os_backend');
const read = (p) => readFileSync(join(BACKEND, p), 'utf8');
const mod = await import(await bundleWorkerToFile([
  ['rules, publish, enrol, quoteSchedules, changeSchedule, jobsPage, facts', 'modules/ap-flow/messaging/store.ts'],
  ['ruleConfig, render, afterDays, destination, scheduleInput, variables', 'modules/ap-flow/messaging/pure.ts'],
  ['processMessaging', 'modules/ap-flow/messaging/runner.ts'],
  ['encryptSecrets', 'modules/integrations/gateway/vault.ts'],
  ['stopOnReply', 'modules/ap-flow/messaging/service.ts'],
]));

const template = {
  id: 't1', name: 'quote_delivery', language: 'en_US', status: 'APPROVED', category: 'UTILITY',
  header_type: 'DOCUMENT', body_text: 'Dear {{1}}, quote {{2}}', footer_text: '', buttons: [], variables: ['1', '2'],
};
const config = (kind = 'quotation', extra = {}) => mod.ruleConfig(kind, template, {
  mapping: { 1: 'client', 2: 'quoteNo' }, days: 1, time: '10:00', limit: 5, region: '', minimum: 0, ...extra,
});
const tables = ['hlp_apflow_rule', 'hlp_apflow_job', 'hlp_apflow_consent', 'core_quote', 'CrmDispatchProof', 'CrmSalesOrder', 'core_customer', 'SoAttachment', 'core_log', 'hlp_integration_instance'];

test('template mapping and scheduling are strict and owner-facing inputs are allow-listed', () => {
  assert.deepEqual(mod.variables('Hi {{1}} {{ 2 }} {{1}}'), ['1', '2']);
  assert.throws(() => mod.ruleConfig('quotation', { ...template, status: 'PENDING' }, { mapping: {}, limit: 1 }), /approved/);
  assert.throws(() => mod.ruleConfig('followup', { ...template, header_type: 'IMAGE' }, { mapping: { 1: 'client', 2: 'quoteNo' } }), /compatible/);
  assert.deepEqual(mod.render(config(), { client: 'Acme', quoteNo: 'EST-1' }).params, { 1: 'Acme', 2: 'EST-1' });
  assert.throws(() => mod.render(config(), { client: '', quoteNo: 'EST-1' }), /Missing client/);
  assert.throws(() => mod.scheduleInput({ kind: 'followup', mode: 'once', at: '2020-01-01T10:00', template: 'x' }, new Date()), /Scheduling fields only/);
  assert.throws(() => mod.scheduleInput({ kind: 'dispatch', mode: 'pause' }, new Date()), /centrally/);
  assert.equal(mod.destination('+91 98765 43210'), '919876543210');
  assert.equal(mod.destination('bad'), '');
});

test('publishing enrols only new transactions and telecallers can change timing without changing templates', async () => {
  const { sql, db } = sqliteD1(tables);
  await mod.publish(db, 'owner', 'quotation', 'main', config(), true);
  await mod.publish(db, 'owner', 'followup', 'main', config('followup'), true);
  const now = new Date();
  const old = new Date(now.getTime() - 86400000).toISOString();
  const fresh = new Date(now.getTime() - 1000).toISOString();
  sql.prepare("UPDATE hlp_apflow_rule SET since=? WHERE kind='quotation'").run(new Date(now.getTime() - 3600000).toISOString());
  const rule = (await mod.rules(db)).find(r => r.kind === 'quotation');
  insertRow(sql, 'core_quote', { id: 'old', quoteNo: 'EST-OLD', clientName: 'Old', contactPhone: '9876543210', status: 'sent', sentAt: old, updatedAt: old, total: 100 });
  insertRow(sql, 'core_quote', { id: 'new', quoteNo: 'EST-NEW', clientName: 'New', contactPhone: '9876543210', status: 'sent', sentAt: fresh, updatedAt: fresh, total: 100 });
  await mod.enrol(db, rule, now);
  assert.deepEqual(sql.prepare("SELECT ref FROM hlp_apflow_job WHERE kind='quotation'").all().map(r => r.ref), ['new']);
  const schedules = await mod.quoteSchedules(db, 'new');
  assert.equal(schedules.find(s => s.kind === 'quotation').state, 'scheduled');
  await assert.rejects(mod.changeSchedule(db, 'new', 'agent', { kind: 'quotation', mode: 'pause', templateId: 't1', version: schedules[0].version }), /Scheduling fields only/);
  const paused = await mod.changeSchedule(db, 'new', 'agent', { kind: 'quotation', mode: 'pause', version: schedules[0].version });
  assert.equal(paused.find(s => s.kind === 'quotation').state, 'paused');
  assert.equal(sql.prepare("SELECT config FROM hlp_apflow_rule WHERE kind='quotation'").get().config, JSON.stringify(config()));
});

test('dispatch waits for its verified invoice and uses the accepted quote or customer contact', async () => {
  const { sql, db } = sqliteD1(tables);
  const now = new Date().toISOString();
  insertRow(sql, 'CrmSalesOrder', { id: 'so1', soNumber: 'SO-1', customerId: 'c1', customerName: 'Acme', status: 'open', value: 100 });
  insertRow(sql, 'CrmDispatchProof', { id: 'p1', soId: 'so1', soNumber: 'SO-1', invoiceId: 'inv1', createdAt: now });
  insertRow(sql, 'SoAttachment', { id: 'inv1', soNumber: 'SO-1', kind: 'invoice', fileName: 'invoice.pdf', mime: 'application/pdf', kvKey: 'invoice-key' });
  insertRow(sql, 'core_customer', { id: 'c1', phonesJson: '["+919876543210"]', contactPerson: 'Meera' });
  const row = await mod.facts(db, 'dispatch', 'p1');
  assert.equal(row.contactPhone, '+919876543210');
  assert.equal(row.invoiceFile, 'invoice.pdf');
});

test('a due message sends once with consent, records its receipt, and stops recurring on reply', async () => {
  const { sql, db } = sqliteD1(tables);
  const env = { DB: db, VAULT_KEY: 'test-vault', ENQUIRY_FILES: kv(), CHAT_FILES: kv() };
  const now = new Date();
  await mod.publish(db, 'owner', 'followup', 'main', config('followup'), true);
  const since = new Date(now.getTime() - 86400000).toISOString();
  sql.prepare("UPDATE hlp_apflow_rule SET since=? WHERE kind='followup'").run(since);
  const sentAt = new Date(now.getTime() - 4 * 3600000).toISOString();
  insertRow(sql, 'core_quote', { id: 'q1', quoteNo: 'EST-1', clientName: 'Acme', contactName: 'Meera', contactPhone: '9876543210', status: 'sent', sentAt, updatedAt: sentAt, total: 100 });
  await env.ENQUIRY_FILES.put(`messaging/quotes/q1/${encodeURIComponent(sentAt)}.pdf`, new TextEncoder().encode('%PDF-1.4 test'), {});
  insertRow(sql, 'hlp_integration_instance', { id: 'i1', provider: 'ap_flow', instanceKey: 'main', label: 'Main', enabled: 1, deliveryMode: 'realtime', baseUrl: '', configJson: '{}', encryptedSecrets: await mod.encryptSecrets({ apiKey: 'key' }, 'test-vault'), createdAt: now.toISOString(), updatedAt: now.toISOString() });
  sql.prepare('INSERT INTO hlp_apflow_consent(phone,kind,evidence,updatedAt) VALUES(?,?,?,?)').run('919876543210', 'followup', 'Opted in on 2026-12-01 via website form', now.toISOString());
  let sends = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/whatsapp/templates/t1')) return Response.json({ data: { template } });
    if (path.endsWith('/whatsapp/window')) return Response.json({ data: { phone: '+919876543210', opted_out: false } });
    if (path.endsWith('/whatsapp/messages/template')) {
      sends += 1;
      const body = JSON.parse(init.body);
      assert.equal(body.to, '+919876543210');
      assert.equal(body.params['1'], 'Acme');
      assert.match(body.mediaUrl, /\/api\/crm\/files\/wa-[0-9a-f-]+\.pdf$/);
      return Response.json({ data: { wamid: 'wamid-1' } });
    }
    throw new Error(`unexpected fetch ${path}`);
  };
  try {
    await mod.enrol(db, (await mod.rules(db)).find(r => r.kind === 'followup'), now);
    sql.prepare("UPDATE hlp_apflow_job SET due=? WHERE kind='followup' AND ref='q1'").run(new Date(now.getTime() - 1000).toISOString());
    await mod.processMessaging(env, now);
    assert.equal(sends, 1);
    const job = sql.prepare("SELECT state,sent,lastMessage FROM hlp_apflow_job WHERE kind='followup' AND ref='q1'").get();
    assert.equal(job.sent, 1);
    assert.equal(job.lastMessage, 'wamid-1');
    assert.equal(job.state, 'scheduled');
    await mod.processMessaging(env, new Date(now.getTime() + 1000));
    assert.equal(sends, 1, 'next occurrence is in the future');
    await mod.stopOnReply(db, '+919876543210', new Date(now.getTime() + 2000).toISOString());
    assert.equal(sql.prepare("SELECT state FROM hlp_apflow_job WHERE kind='followup' AND ref='q1'").get().state, 'stopped');
  } finally { globalThis.fetch = realFetch; }
});

test('messaging routes require the owner, and quote scheduling does not accept template selection', () => {
  const route = read('src/worker/routes/ap-flow-messaging.ts');
  assert.match(route, /adminGuard\(c\)/);
  assert.match(route, /isRoot/);
  assert.match(route, /Active telecaller required/);
  assert.match(route, /const path = '\/api\/integrations\/ap-flow\/messaging'/);
  const store = read('src/modules/ap-flow/messaging/store.ts');
  assert.match(read('src/modules/ap-flow/messaging/pure.ts'), /Scheduling fields only/);
  assert.match(store, /status='sent'/);
  const worker = read('src/worker.ts');
  assert.match(worker, /registerMessagingRoutes\(app\)/);
  assert.match(read('src/worker/cron.ts'), /processMessaging/);
});

function kv() {
  const map = new Map();
  return {
    async put(key, value) { map.set(key, value); },
    async get(key) { const value = map.get(key); return value ? { async arrayBuffer() { return value.buffer ?? value; } } : null; },
    async head(key) { return map.has(key) ? {} : null; },
    async getWithMetadata(key) { const value = map.get(key); return { value: value ? { async arrayBuffer() { return value.buffer ?? value; } } : null, metadata: {} }; },
  };
}
