// public-surface — what the internet can reach without an approved login
// (founder 2026-12-23: no public sales data; only root exports Customer Master).
//
// The exempt list is frozen: opening a new path means editing this test on
// purpose. Behaviour is checked end to end by founder-os_backend/scripts/session-e2e.mjs.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const SRC = join(BACKEND_DIR, 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const ctx = read('worker/context.ts');
const gate = await import(bundleToFile(join(SRC, 'modules/auth/sales-data-gate.ts')));

// Each entry checks its own credential in-handler, or serves unguessable file ids.
const APPROVED_EXEMPT = [
  '/api/auth/', '/api/runner/', '/api/trigger/', '/api/health', '/health', '/api/status', '/webhook', '/dashboard',
  '/api/linkedin/image/', '/api/enquiries/files/', '/api/crm/files/', '/api/email/oauth/callback', '/api/token/', '/api/ai/',
  '/api/estimates/bulk-upsert', '/api/ingest/', '/api/webhooks/', '/api/android/', '/api/attendance/', '/api/field-logger/', '/api/internal/',
];

/** Source of one route handler, from its registration to the next one. */
function handlers(src, prefix) {
  const re = /app\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)/g;
  const all = [...src.matchAll(re)];
  return all.map((h, i) => ({ route: `${h[1].toUpperCase()} ${h[2]}`, path: h[2], body: src.slice(h.index, all[i + 1]?.index ?? src.length) }))
    .filter((h) => h.path.startsWith(prefix));
}

describe('public surface', () => {
  it('no path skips login beyond the approved list', () => {
    const block = ctx.slice(ctx.indexOf('export const AUTH_EXEMPT = ['), ctx.indexOf('export function isAuthExempt'));
    const code = block.replace(/\/\/.*$/gm, '');
    assert.deepEqual([...code.matchAll(/'([^']+)'/g)].map((x) => x[1]).sort(), [...APPROVED_EXEMPT].sort());
    assert.ok(!code.includes('...'), 'no computed entries: every open path is written out');
  });

  it('every debug route is root only', () => {
    const debug = handlers(read('worker/routes/enquiries.ts'), '/api/debug/');
    assert.ok(debug.length >= 6);
    for (const h of debug) assert.match(h.body, /await adminGuard\(c\)/, `${h.route} has no guard`);
    const elsewhere = readdirSync(join(SRC, 'worker/routes')).filter((f) => f !== 'enquiries.ts' && read(`worker/routes/${f}`).includes("'/api/debug/"));
    assert.deepEqual(elsewhere, [], 'debug routes live in one checked file');
  });

  it('sales paths need an approved login, not just any Google account', () => {
    for (const p of ['/api/enquiries', '/api/enquiries/abc', '/api/enquiry-threads/inbox', '/api/leads/capture', '/api/estimates/movement', '/api/core-quotes',
      '/api/client-link/search', '/api/crm/board', '/api/sales/board', '/api/telecalling/leads',
      '/api/automations/telecalling/data', '/api/session/workspaces/telecalling/data']) {
      assert.equal(gate.isSalesDataPath(p), true, p);
    }
    for (const p of ['/api/auth/me', '/api/session', '/api/session/workspaces', '/api/human-resources/me']) {
      assert.equal(gate.isSalesDataPath(p), false, p);
    }
    assert.match(ctx, /if \(isSalesDataPath\(path\) && !isApproved\(me\)\) return c\.json\(\{ error: 'Approval required' \}, 403\);/);
  });

  it('Customer Master export is root only', () => {
    const src = read('worker/routes/master-data.ts');
    const routes = handlers(src, '/api/master-data/export');
    assert.equal(routes.length, 2);
    for (const h of routes) assert.match(h.body, /await requireRoot\(c\)/, `${h.route} must require root`);
    assert.match(src, /async function requireRoot[\s\S]{0,160}if \(!me\.isRoot\) throw/);
  });
});
