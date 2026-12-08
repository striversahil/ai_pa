// ai-model-rotation.test.mjs — Guard: one AI provider = an ORDERED model list.
//
// Locks the multi-model contract (AGENTS.md → AI gateway): a provider may
// register several models, the chain gets one leg per model, and rotation
// inside the provider block follows `ai:strategy` — sticky leading model on
// a sessionKey, least-attempts-first, or a per-provider round-robin cursor.
// Pure in-memory behavior — no keys, no network, no Cloudflare.
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'https://guard.invalid/db',
  LLM_API_KEY: 'guard-dummy',
  LLM_BASE_URL: 'https://guard.invalid/v1',
  LLM_MODEL: 'guard-model',
  EMAIL_IMAP_HOST: 'guard.invalid',
  EMAIL_USER: 'guard@invalid',
  EMAIL_PASSWORD: 'guard-dummy',
  NOTION_API_KEY: 'guard-dummy',
  NOTION_DATABASE_ID: 'guard-dummy',
  WA_ENGINE_API_KEY: 'guard-dummy',
});

let KeyPool;
let AiGateway;
let normalizeModels;
let AI_MODELS_MAX;
before(async () => {
  const mod = await import(bundleToFile(join(BACKEND_DIR, 'src', 'shared', 'ai-gateway.ts'), {
    external: ['pino', 'pino-pretty', 'dotenv'],
    define: { __dirname: '"/tmp/guard-void"' },
    outDir: join(BACKEND_DIR, 'node_modules', '.cache', `guard-models-${process.pid}`),
  }));
  KeyPool = mod.KeyPool;
  AiGateway = mod.AiGateway;
  normalizeModels = mod.normalizeModels;
  AI_MODELS_MAX = mod.AI_MODELS_MAX;
  assert.ok(KeyPool && AiGateway, 'gateway exports missing — refactor moved them?');
});

const A = 'sk-model-key-aaaa-0001';
const MODELS = ['org/alpha', 'org/beta', 'org/gamma'];

function poolWith(models = MODELS) {
  const p = new KeyPool();
  p.registerProvider('free1', 'https://free.invalid/v1', models, [{ key: A }]);
  return p;
}

describe('model list normalization', () => {
  it('accepts a legacy single model and an ordered list', () => {
    assert.deepEqual(normalizeModels('org/one'), ['org/one']);
    assert.deepEqual(normalizeModels(MODELS), MODELS);
  });

  it('drops blanks and repeats, trims, caps at the Setting maximum', () => {
    assert.deepEqual(normalizeModels([' a ', '', 'a', 'b']), ['a', 'b']);
    const many = Array.from({ length: AI_MODELS_MAX + 5 }, (_, i) => `org/m${i}`);
    assert.equal(normalizeModels(many).length, AI_MODELS_MAX);
  });
});

describe('rotation inside one provider', () => {
  it('least-used-first: attempts lead the next call and ties keep Setting order', () => {
    const p = poolWith();
    assert.deepEqual(p.orderModels('free1', MODELS), MODELS);
    p.recordModelAttempt('free1', MODELS[0]);
    assert.deepEqual(p.orderModels('free1', MODELS), [MODELS[1], MODELS[2], MODELS[0]]);
    p.recordModelAttempt('free1', MODELS[1]);
    assert.deepEqual(p.orderModels('free1', MODELS), [MODELS[2], MODELS[0], MODELS[1]]);
  });

  it('selectModel returns the strategy leading model of the account', () => {
    const p = poolWith();
    assert.equal(p.selectModel('free1'), MODELS[0]);
    p.recordModelAttempt('free1', MODELS[0]);
    assert.equal(p.selectModel('free1'), MODELS[1]);
  });

  it('a sessionKey pins the same leading model (cache affinity)', () => {
    const p = poolWith();
    const first = p.orderModels('free1', MODELS, 'chat:42');
    p.recordModelAttempt('free1', first[0]);
    assert.deepEqual(p.orderModels('free1', MODELS, 'chat:42'), first);
  });

  it('round-robin cycles a per-provider cursor', () => {
    const p = poolWith();
    p.setStrategy('round-robin');
    const seen = new Set();
    for (let i = 0; i < MODELS.length; i++) seen.add(p.orderModels('free1', MODELS)[0]);
    assert.deepEqual([...seen].sort(), [...MODELS].sort());
  });

  it('a single-model provider is untouched by rotation', () => {
    const p = poolWith(['org/only']);
    assert.deepEqual(p.orderModels('free1', ['org/only'], 'chat:9'), ['org/only']);
    assert.equal(p.selectModel('free1'), 'org/only');
  });
});

describe('chain legs', () => {
  it('keeps provider blocks contiguous and rotates models inside a block', () => {
    const gw = new AiGateway();
    const legs = [
      { provider: 'free1', model: 'org/a' },
      { provider: 'free1', model: 'org/b' },
      { provider: 'free2', model: 'org/c' },
    ];
    const out = gw.orderChain(legs);
    assert.deepEqual(out.map((l) => l.provider), ['free1', 'free1', 'free2']);
    assert.deepEqual(out.slice(0, 2).map((l) => l.model), ['org/a', 'org/b']);
  });

  it('the chain resolver expands every model of a provider', () => {
    const src = readFileSync(join(BACKEND_DIR, 'src', 'shared', 'intake-chain.ts'), 'utf8');
    assert.match(src, /orderModels\(/, 'models must be ordered by the gateway strategy');
    assert.match(src, /modelsOf/, 'the resolver must read the provider model list');
    assert.match(src, /sessionKey/, 'callers may pin a model for cache affinity');
  });

  it('a disabled provider contributes no chain legs', () => {
    const src = readFileSync(join(BACKEND_DIR, 'src', 'shared', 'intake-chain.ts'), 'utf8');
    assert.match(src, /filter\(\(p\) => p\.enabled !== false\)/, 'Setting providers[].enabled=false must drop its legs (2026-12-08 free-key 429 → paid-key 404 cascade)');
  });

  it('a provider-named leg never borrows another provider key', () => {
    const src = readFileSync(join(BACKEND_DIR, 'src', 'shared', 'ai-gateway-parts', 'io.ts'), 'utf8');
    assert.match(src, /selectKey\(req/, 'both complete and stream must use the strict leg selector');
    assert.match(src, /key\.provider !== req\.provider/, 'a free model slug must never be sent on the paid key');
  });
});
