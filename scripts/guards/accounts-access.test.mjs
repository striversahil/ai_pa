// accounts-access.test.mjs — Guard: Accounts dashboard access grants the full
// taskbar (founder request 2026-12-18).
//
// Anyone given Accounts dashboard access (`accounts` or `dispatch` scope, or
// admin) sees every Accounts section — Dashboard, All Tasks, Senior, Junior,
// Payment dues — and every task thread, even without an accounts role or
// roster match. Controller / Sync year stay root/admin-only; payment writes
// stay accounts/admin-only.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/accounts-access.test.mjs`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const be = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const fe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

describe('Accounts payload has no lane filtering', () => {
  const io = be('automations/accounts/service-parts/io.ts');

  it('computeDashboard never filters tasks, tray, history or threads by lane/slot', () => {
    for (const token of ['laneEnforced', 'laneRole', 'inLane', 'inSlot']) {
      assert.ok(!io.includes(token), `${token} is back in the Accounts dashboard compute`);
    }
  });

  it('both lanes are always returned', () => {
    assert.ok(io.includes("senior: split('senior')"));
    assert.ok(io.includes("junior: split('junior')"));
  });

  it('scope is carried only for meta identity and cache isolation', () => {
    assert.ok(io.includes('isAdmin: scope?.isAdmin ?? true'));
    assert.ok(io.includes('self: scope && !scope.isAdmin && scope.scope'));
    assert.ok(io.includes('DATA_CACHE_PREFIX}${date}:${scopeKey}'));
  });

  it('cache prefix is bumped past the lane-filtered v3 payload', () => {
    assert.ok(be('automations/accounts/service-parts/pure.ts').includes("DATA_CACHE_PREFIX = 'accounts:dashboard:v4:'"));
  });
});

describe('Accounts routes gate by dashboard access, not lane role', () => {
  const route = be('worker/routes/accounts.ts');

  it('thread read keeps the accounts/dispatch/admin gate and drops the slot role 403', () => {
    assert.ok(route.includes("app.get('/api/accounts/tasks/:templateId/thread'"));
    assert.ok(route.includes('accountsReadGate(c)'));
    assert.ok(route.includes('ScopeKeys.Accounts') && route.includes('ScopeKeys.Dispatch'));
    assert.ok(!route.includes('That lane is not yours'), 'per-lane thread denial came back');
  });

  it('payment writes remain accounts/admin-only (dispatch cannot mutate money)', () => {
    const start = route.indexOf('async function paymentGate');
    const end = route.indexOf("app.post('/api/accounts/payments'");
    assert.ok(start >= 0 && end > start, 'paymentGate not found');
    const gate = route.slice(start, end);
    assert.ok(gate.includes('ScopeKeys.Accounts'));
    assert.ok(gate.includes('Requires \'accounts\' permission'));
    assert.ok(!gate.includes('Dispatch'), 'dispatch was added to the payment write gate');
  });
});

describe('Accounts workspace scoping', () => {
  const scoping = be('modules/workspaces/scoping.ts');

  it('allows accounts/dispatch via the workspace access scopes and denies other signed-in viewers', () => {
    assert.ok(scoping.includes("r.accessScopesFor('accounts', 'accounts')"));
    assert.ok(scoping.includes("Requires 'accounts' or 'dispatch' permission"));
  });

  it('keeps anonymous auth-off pass-through (dev/smoke)', () => {
    assert.ok(scoping.includes('if (!me) return allow(query);'));
  });
});

describe('Accounts frontend shows every section to any viewer', () => {
  const dash = fe('components/AccountsDashboard.tsx');

  it('renders Dashboard, All Tasks, Senior, Junior and Payment dues for everyone', () => {
    for (const label of ['Dashboard', 'All Tasks', 'Senior', 'Junior', 'Payment dues']) {
      assert.ok(dash.includes(`label: "${label}"`), `${label} tab is missing`);
    }
    assert.ok(!dash.includes('showAllLanes'), 'per-viewer tab filtering came back');
    assert.ok(!dash.includes('selfRole'), 'roster role still filters tabs');
    assert.ok(!dash.includes('"my"'), 'per-viewer My Tasks tab came back');
  });

  it('Controller stays root/admin-only and Sync year stays admin-only', () => {
    assert.ok(dash.includes('const canRoot = !!me && !!me.isAdmin;'));
    assert.ok(dash.includes('t.key !== "controller" || canRoot'));
    assert.ok(dash.includes('isAdmin={canRoot}'));
    const thread = fe('components/accounts-dashboard/ThreadList.tsx');
    assert.ok(thread.includes('{isAdmin && ('));
    assert.ok(!thread.includes('showLane'));
  });

  it('AccountsView has no per-viewer My Tasks member; lane views still narrow client-side', () => {
    const types = fe('components/accounts-dashboard/types.ts');
    const view = types.slice(types.indexOf('export type AccountsView'));
    assert.ok(!view.includes('"my"'));
    assert.ok(dash.includes('const role = view === "senior" || view === "junior" ? view : null;'));
  });
});
