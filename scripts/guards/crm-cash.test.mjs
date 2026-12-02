// crm-cash.test.mjs — Guard: dispatch cash lives on the CRM floor, and the
// scheduling queue is the CRM desk's.
//
// Founder request 2026-11-26, two parts:
//   1. the dispatch-cash ledger moves COMPLETELY to the dispatch floor — one
//      address (/api/crm/cash), no Accounts tab, no Accounts payload fields;
//   2. a dispatch-only login does not see "To Schedule" (the floor ships what
//      is already dated; the CRM desk owns scheduling).
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT } from './_bundle.mjs';

const be = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const fe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

describe('dispatch cash is a floor surface', () => {
  const route = be('worker/routes/crm-cash.ts');

  it('serves the ledger at /api/crm/cash (read + add + correct + void)', () => {
    for (const m of ['app.get', 'app.post', 'app.patch', 'app.delete']) {
      assert.ok(route.includes(`${m}('/api/crm/cash`), `${m} missing on /api/crm/cash`);
    }
    assert.ok(route.includes('registerCrmCashRoutes'));
    assert.ok(be('worker.ts').includes('registerCrmCashRoutes(app)'), 'route module not registered');
  });

  it('gates on the floor + accounts, never on accounts alone', () => {
    for (const key of ['ScopeKeys.Accounts', 'ScopeKeys.Crm', 'ScopeKeys.Dispatch']) {
      assert.ok(route.includes(key), `${key} missing from the cash gate`);
    }
    assert.ok(route.includes('me.isAdmin'));
    assert.ok(!route.includes('cashWriteGate'), 'the old accounts-only write gate is gone by design');
  });

  it('the ledger core is reused, not forked', () => {
    assert.ok(route.includes("from '../../automations/accounts/cash'"));
    assert.ok(!readFileSync(join(BACKEND_DIR, 'src/automations/accounts/cash.ts'), 'utf8').includes('crm'));
  });

  it('Accounts lost the cash routes and the payload fields', () => {
    const accounts = be('worker/routes/accounts.ts');
    assert.ok(!accounts.includes('/api/accounts/cash'), 'Accounts still serves a cash route');
    assert.ok(!accounts.includes('listCashEntries'), 'Accounts still imports the ledger');
    const io = be('automations/accounts/service-parts/io.ts');
    for (const field of ['cashEntries', 'cashSummary', 'listCashEntries', "timed('cash'"]) {
      assert.ok(!io.includes(field), `accounts payload still carries ${field}`);
    }
  });

  it('the panel moved to the CRM domain and calls the new address', () => {
    const panel = fe('crm/DispatchCash.tsx');
    assert.ok(!panel.includes('/api/accounts/cash'), 'old address left behind');
    assert.ok(panel.includes('/api/crm/cash'), 'new address missing');
    assert.ok(!existsSync(join(FRONTEND_SRC, 'components/accounts/DispatchCash.tsx')), 'the old Accounts panel is still on disk');
  });

  it('Accounts renders no cash tab, types keep none', () => {
    const dash = fe('components/AccountsDashboard.tsx');
    assert.ok(!dash.includes('Dispatch cash'), 'Accounts still offers the tab');
    assert.ok(!dash.includes('DispatchCash'));
    const types = fe('components/accounts-dashboard/types.ts');
    assert.ok(!/cash/i.test(types), 'accounts types still name cash');
    const accountsView = types.slice(types.indexOf('export type AccountsView'));
    assert.ok(!accountsView.includes('"cash"'), 'AccountsView still has a cash member');
  });

  it('the floor tab renders the ledger only when its tab is open', () => {
    const dash = fe('components/CrmDashboard.tsx');
    assert.ok(dash.includes('CASH_TAB'), 'no cash tab on the floor');
    assert.ok(dash.includes('canFloorWrite ? [CASH_TAB] : []'), 'cash tab is not floor-gated');
    assert.ok(dash.includes('<CrmCashPanel canWrite={canFloorWrite} />'));
    const shell = fe('components/CrmCashPanel.tsx');
    assert.ok(shell.includes('useCrmCash'), 'the ledger is not fetched through the domain hook');
    assert.ok(fe('crm/api.ts').includes('cash: () =>'));
    assert.ok(fe('crm/hooks.ts').includes('export function useCrmCash'));
  });
});

describe('floor access is ONE capability — no scheduling-vs-dispatch role split', () => {
  // Founder decision 2026-12-02: holding the crm or dispatch scope is enough to
  // schedule AND dispatch. The 2026-11-26 split (a dispatch-only login lost
  // "To Schedule") is retired, and nothing may reintroduce a per-desk flag.
  it('the server resolves one floor writer, not a scheduling flag', () => {
    const crm = be('worker/routes/crm.ts');
    assert.ok(!crm.includes('canSchedule'), 'a scheduling role flag is back on the viewer');
    assert.match(crm, /canWriteFloor = isAdmin \|\| scopes\.includes\(ScopeKeys\.Dispatch\) \|\| scopes\.includes\(ScopeKeys\.Crm\)/);
    assert.ok(!/canSchedule/.test(be('worker/routes/crm-cash.ts')), 'the cash ledger gates on a desk flag');
  });

  it('the tab bar offers To Schedule to every floor writer', () => {
    const dash = fe('components/CrmDashboard.tsx');
    assert.ok(dash.includes('...TABS,'), 'the tab bar filters a tab by role');
    assert.ok(!dash.includes('canSchedule'), 'the dashboard still reads a scheduling flag');
  });

  it('the scheduling entry points never depend on a desk', () => {
    assert.ok(fe('crm/OrderCard.tsx').includes('{flags.canSchedule && ('), 'the card action is gated on something else');
    const panel = fe('crm/OrderPanel.tsx');
    assert.ok(!panel.includes('canSchedule'), 'the panel still filters its modes by role');
    assert.ok(panel.includes('const [mode, setMode] = useState<PanelMode>(initialMode);'), 'a deep link is not honoured');
    assert.ok(!fe('crm/types.ts').includes('canSchedule'), 'the viewer contract still carries the flag');
  });

  it('the floor write gate is unchanged', () => {
    const crm = be('worker/routes/crm.ts');
    assert.ok(crm.includes('requireDispatchWrite'), 'the floor write gate vanished');
    assert.ok(!/canSchedule[^;]*403/.test(crm), 'no role flag may gate the API');
  });
});
