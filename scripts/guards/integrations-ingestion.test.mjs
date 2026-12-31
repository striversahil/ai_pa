// integrations-ingestion.test.mjs — contract guard for the unified
// integration gateway + ingestion pipeline (mig 0183).
//
// Static (no DB, no network): proves the ONE-door/ONE-facade invariants that
// would otherwise silently regress — a provider without a manifest, a
// webhook door that skips verification, a processor that writes core tables,
// or a second poller creeping back in.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const BACKEND = join(ROOT, 'founder-os_backend');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const readBackend = (rel) => readFileSync(join(BACKEND, rel), 'utf8');

test('migration creates both tables + the dedupe index', () => {
  const sql = readBackend('migrations/0183_integrations_and_ingestion.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS "?hlp_integration_instance"?/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS "?hlp_ingested_data"?/);
  assert.match(sql, /CREATE UNIQUE INDEX[^;]*hlp_integration_instance_key[^;]*\(\s*"?provider"?\s*,\s*"?instanceKey"?\s*\)/is);
  assert.match(sql, /CREATE UNIQUE INDEX[^;]*hlp_ingested_dedup[^;]*\(\s*"?source"?\s*,\s*"?externalEventId"?\s*\)/is);
  assert.match(sql, /isDefault/);
  assert.match(sql, /encryptedSecrets/);
});

test('prisma models mirror the migration columns', () => {
  const schema = readBackend('prisma/schema.prisma');
  for (const model of ['model HlpIntegrationInstance', 'model HlpIngestedData']) {
    assert.ok(schema.includes(model), `${model} missing from schema.prisma`);
  }
  for (const field of ['instanceKey', 'encryptedSecrets', 'deliveryMode', 'externalEventId', 'retryCount', 'coreRefId']) {
    assert.ok(schema.includes(field), `${field} missing from the new models`);
  }
});

test('the d1 shim knows the new models', () => {
  const shim = readBackend('src/shared/d1-prisma.ts');
  for (const model of ['HlpIntegrationInstance', 'HlpIngestedData']) {
    const hits = shim.split(model).length - 1;
    assert.ok(hits >= 3, `${model} must be registered in bool/date/id/unique field maps (found ${hits})`);
  }
});

test('manifest.json v2.0.0 is the only provider list', () => {
  const manifest = JSON.parse(readBackend('src/modules/integrations/manifest.json'));
  assert.equal(manifest.version, '2.0.0');
  assert.equal(manifest.defaults.maxRetriesBeforeDeadLetter, 3);
  assert.deepEqual(Object.keys(manifest.providers).sort(), ['ap_flow', 'openai']);
  assert.equal(manifest.providers.ap_flow.direction, 'bidirectional');
  assert.equal(manifest.providers.ap_flow.inbound.defaultDeliveryMode, 'realtime');
  assert.equal(manifest.providers.openai.outbound.supported, true);
  assert.equal(manifest.providers.openai.instanceRequired, false);
  assert.deepEqual(readdirSync(join(BACKEND, 'src/modules/integrations/gateway/adapters')).sort(), ['ap-flow.ts', 'openai.ts']);
});

test('only signed Global Inbox callbacks reach the staging table', () => {
  const door = readBackend('src/worker/routes/ap-flow.ts');
  const verifyAt = door.indexOf('verifyApflowSignature(');
  assert.ok(verifyAt > 0 && verifyAt < door.indexOf('insertIngested('));
  assert.doesNotMatch(readBackend('src/worker/cron.ts'), /pollGmail/);
  assert.doesNotMatch(readBackend('src/worker/routes/integrations-runner.ts'), /resolveInstance|pollGmail/);
});

test('the processor never writes an ERP core table', () => {
  const processor = readBackend('src/modules/ingestion/processor.ts')
    .split('\n').filter((line) => !line.trim().startsWith('//')).join('\n');
  for (const table of ['core_customer', 'core_lead', 'core_estimate']) {
    assert.ok(!processor.includes(table), `processor must not write ${table}`);
  }
  assert.doesNotMatch(processor, /enquiryCreate|routeLead|mapInbound/);
  assert.match(processor, /processApflowIngestRow/);
});

test('ingestion is registered in the worker behind auth exemption + no auto-live', () => {
  const worker = readBackend('src/worker.ts');
  assert.match(worker, /registerApFlowRoutes\(app\)/);
  assert.match(worker, /registerIntegrationsGatewayRoutes\(app\)/);
  assert.match(readBackend('src/worker/context.ts'), /'\/api\/webhooks\/'/);
});

test('runners + workflows exist for batch processing only', () => {
  assert.ok(read('scripts/ingestion-batch-runner.js').includes('/api/runner/ingestion/claim'));
  assert.match(read('.github/workflows/cron-every-5min.yml'), /node scripts\/ingestion-batch-runner\.js/);
  assert.ok(!existsSync(join(ROOT, '.github/workflows/cron-every-15min.yml')), 'only the 5-min workflow runs ingestion');
});

test('the Zoho runner sync is retired with the provider (2026-12-16)', () => {
  // No cron job polls Zoho Books: the sync scripts + their workflow are gone,
  // and the standalone adapter is retired.
  assert.ok(!existsSync(join(ROOT, 'scripts', 'zoho-sync')));
  assert.ok(!existsSync(join(ROOT, 'scripts', 'zoho-sent-runner.js')));
  assert.ok(!existsSync(join(ROOT, 'scripts', 'crm-runner.js')));
});

test('the console is the routed integration workspace, not a Settings tab', () => {
  const settings = read('founder-os_frontend/src/components/SettingsDashboard.tsx');
  assert.doesNotMatch(settings, /IntegrationsGatewayPanel|Third-party providers/);

  const view = read('founder-os_frontend/src/views/integrations/IntegrationsDashboard.tsx');
  assert.match(view, /@\/components\/integrations\/IntegrationsDashboard/);

  const panel = read('founder-os_frontend/src/components/integrations/IntegrationsDashboard.tsx');
  assert.match(panel, /fetchInstances/);
  assert.doesNotMatch(panel, /OverviewTab|ProvidersTab|ProviderDrawer|DeliveriesTab/);
  assert.match(panel, /ApflowPanel/);
  assert.match(panel, /AiTab/);
  assert.match(read('founder-os_frontend/src/components/integrations/ApflowPanel.tsx'), /DeliveriesTab/);
  assert.match(read('founder-os_frontend/src/components/integrations/DeliveriesTab.tsx'), /EventDrawer/);
  assert.match(read('founder-os_frontend/src/components/integrations/AccountForm.tsx'), /saveInstance/);
});
