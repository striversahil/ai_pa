// integrations-accounts.test.mjs — contract guard for named integration
// accounts (mig 0194): no default account, one endpoint per integration, the
// operator-typed name, and the REAL brand icon vendored for every provider.
//
// Static (no DB, no network): these are exactly the invariants that would
// silently regress — a resolver that guesses between two accounts, a UI that
// writes a default flag the schema no longer has, or a provider shipped with a
// broken image.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const BACKEND = join(ROOT, 'founder-os_backend');
const FE = join(ROOT, 'founder-os_frontend');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const readBackend = (rel) => readFileSync(join(BACKEND, rel), 'utf8');
const readFe = (rel) => readFileSync(join(FE, rel), 'utf8');
const manifest = JSON.parse(readBackend('src/modules/integrations/manifest.json'));

test('0194 removes the default flag without touching an instance key', () => {
  const sql = readBackend('migrations/0194_integration_named_accounts.sql');
  assert.match(sql, /DROP INDEX IF EXISTS "hlp_integration_instance_default"/);
  assert.match(sql, /ALTER TABLE "hlp_integration_instance" DROP COLUMN "isDefault"/);
  assert.match(sql, /SET "label" = "provider" \|\| ' ' \|\| "instanceKey"/);
  assert.doesNotMatch(sql, /instanceKey"?\s*=\s*'default'/, 'existing keys must never be rewritten');
  assert.doesNotMatch(sql, /UPDATE hlp_ingested_data/, 'the ingest log keeps its legacy source strings');
});

test('no default-account code survives the migration', () => {
  for (const rel of [
    'src/modules/integrations/gateway/store.ts',
    'src/modules/integrations/gateway/index.ts',
    'src/modules/integrations/gateway/types.ts',
    'src/worker/routes/integrations-gateway.ts',
  ]) {
    const source = readBackend(rel).split('\n').filter((line) => !line.trim().startsWith('//')).join('\n');
    assert.doesNotMatch(source, /isDefault|getDefault\(|clearDefault\(/, `${rel} still knows a default account`);
  }
  const schema = readBackend('prisma/schema.prisma');
  const model = schema.slice(schema.indexOf('model HlpIntegrationInstance'));
  const body = model.slice(0, model.indexOf('}'));
  assert.doesNotMatch(body, /isDefault/, 'the Prisma model must match the column that was dropped');
  assert.doesNotMatch(readBackend('src/shared/d1-prisma.ts'), /HlpIntegrationInstance: \['isDefault'/);
});

test('the store can name, list and de-duplicate accounts', () => {
  const store = readBackend('src/modules/integrations/gateway/store.ts');
  for (const fn of ['listByProvider', 'labelTaken', 'upsertInstance', 'deleteInstance']) {
    assert.match(store, new RegExp(`export async function ${fn}`), `${fn} missing from store.ts`);
  }
  assert.match(store, /LOWER\(TRIM\("label"\)\) = LOWER\(\?\)/, 'names must be unique per provider, case-insensitively');
  assert.match(store, /AND "id" != \?/);
});

test('unnamed resolution is exact: one account wins, two are an error', () => {
  const index = readBackend('src/modules/integrations/gateway/index.ts');
  assert.match(index, /name one of: \$\{names\}/);
  assert.match(index, /has no account named/);
  assert.match(index, /has no account connected/);
  assert.match(index, /enabled\.length === 1/);
  assert.doesNotMatch(index, /\|\| 'default'/, 'the resolver must not fall back to a default key');
  const door = readBackend('src/worker/routes/webhooks.ts');
  assert.doesNotMatch(door, /\?\? 'default'/);
  assert.match(door, /resolveInstance\(source, instanceKey \? \{ instanceKey \} : \{\}\)/);
  assert.match(door, /source: `\$\{source\}:\$\{instance\.instanceKey\}`/);
});

test('creating an account requires a name and mints a permanent key', () => {
  const routes = readBackend('src/worker/routes/integrations-gateway.ts');
  assert.match(routes, /Integration name is required/);
  assert.match(routes, /labelTaken\(/);
  assert.match(routes, /already named/);
  assert.match(routes, /already has an account with the key/);
  assert.match(routes, /slugifyName\(name\)/);
  assert.match(routes, /account key is permanent/);
  assert.match(routes, /webhookUrlFor\(row\.provider, row\.instanceKey, origin\)/);
  assert.match(routes, /\/api\/webhooks\/\$\{provider\}\/\$\{encodeURIComponent\(instanceKey\)\}/);
  const view = routes.slice(routes.indexOf('async function toView'));
  assert.match(view, /webhookUrl: webhookUrlFor/, 'every account view carries its own URL');
  assert.match(view, /source: row\.instanceKey === 'default'/);
});

test('the frontend speaks name + per-account endpoint, never a default flag', () => {
  const types = readFe('src/integrations/gateway-types.ts');
  assert.match(types, /webhookUrl: string/);
  assert.match(types, /source: string/);
  assert.doesNotMatch(types, /isDefault/);
  const pure = readFe('src/integrations/gateway-pure.ts');
  assert.match(pure, /export function deriveKey/);
  assert.match(pure, /Integration name is required/);
  assert.match(pure, /name: draft\.label\.trim\(\)/);
  assert.doesNotMatch(pure, /isDefault/);
  assert.match(pure, /return instanceKey \? `\$\{base\}\$\{path\}\/\$\{encodeURIComponent\(instanceKey\)\}` : `\$\{base\}\$\{path\}`/);
  for (const rel of [
    'src/components/integrations/AccountForm.tsx',
    'src/components/integrations/ProviderDrawer.tsx',
    'src/components/integrations/ProvidersTab.tsx',
    'src/components/integrations/ProviderSetup.tsx',
  ]) {
    assert.doesNotMatch(readFe(rel), /isDefault/, `${rel} still renders a default account`);
  }
  assert.match(readFe('src/components/integrations/AccountForm.tsx'), /deriveKey\(draft\.label\)/);
  assert.match(readFe('src/components/integrations/ProviderDrawer.tsx'), /row\.webhookUrl/);
});

test('every provider ships its real brand mark and the glyph map covers it', () => {
  const iconDir = join(FE, 'public', 'integrations');
  const files = new Set(readdirSync(iconDir));
  const glyph = readFe('src/components/integrations/gateway-ui.tsx');
  const mapped = new Set([...glyph.matchAll(/^\s{2}([a-z0-9_]+): "([a-z0-9_]+\.(?:svg|png))",$/gm)].map((m) => m[1]));
  // `custom` is the operator's own webhook: it has no brand mark and renders
  // the plug glyph, so only real vendors must be mapped + vendored.
  const providers = Object.keys(manifest.providers).filter((key) => key !== 'custom');
  for (const provider of providers) {
    assert.ok(mapped.has(provider), `${provider}: not in the ProviderGlyph brand map`);
  }
  assert.equal(mapped.size, providers.length, 'the glyph map must not invent providers');
  for (const provider of providers) {
    const file = [...files].find((name) => name === `${provider}.svg` || name === `${provider}.png`);
    assert.ok(file, `${provider}: missing public/integrations/${provider}.svg|.png`);
    const bytes = readFileSync(join(iconDir, file));
    assert.ok(bytes.length > 200, `${provider}: ${file} looks empty`);
    if (file.endsWith('.svg')) assert.match(bytes.toString('utf8'), /<svg/, `${file} is not an SVG`);
    else assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${file} is not a PNG`);
  }
  assert.ok(glyph.includes("onError={() => setFailed(true)}"), "a broken file must fall back, not render a broken image");
  assert.match(glyph, /loading="lazy"/);
});

test('AI providers live in Integrations with strategy + live testing', () => {
  const panel = readFe('src/components/integrations/IntegrationsDashboard.tsx');
  assert.match(panel, /AiTab/);
  assert.match(panel, /"ai"/);
  assert.match(readFe('src/components/integrations/AiTab.tsx'), /AiGatewayPanel/);
  const settings = readFe('src/components/SettingsDashboard.tsx');
  assert.doesNotMatch(settings, /AiGatewayPanel/, 'Settings must not own the AI pool any more');
  assert.match(settings, /Integrations → AI providers/);
  const gateway = readFe('src/components/settings/ai-gateway/AiGatewayPanel.tsx');
  assert.match(gateway, /ai:strategy/);
  assert.match(gateway, /STRATEGIES/);
  assert.match(gateway, /PlaygroundPanel/, 'live key testing must stay on the AI surface');
  assert.match(readFe('src/components/integrations/ProvidersTab.tsx'), /onOpenAi/);
});
