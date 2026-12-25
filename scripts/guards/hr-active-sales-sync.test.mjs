// hr-active-sales-sync.test.mjs — Guard: HR active is supreme for Sales.
//
// Locks:
//   - inactive HR employees lose platform access (pure access resolver),
//   - deactivation/delete clears the sales seat/regions/team-lead through every
//     write path (HR employee master + Sales Team & Access),
//   - leaderboard/roster reads only include active seats,
//   - Sales Head is a valid lead owner,
//   - deactivation uses the shared two-step ConfirmDialog flow,
//   - Lead by never silently falls back to the first roster agent,
//   - the Region pipeline section is removed.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const read = (...parts) => readFileSync(join(...parts), 'utf8');
const src = (...parts) => read(FRONTEND_SRC, ...parts);

const accessMod = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'auth', 'employee-access-pure.ts')));
const { employeeAccessStatusFor } = accessMod;
const matchMod = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'agent-match.ts')));
const { isSalesHeadMember, isLeadEligibleMember } = matchMod;

describe('HR active status blocks platform access', () => {
  const rows = [
    { id: 'emp-active', name: 'Active Agent', email: 'active@x.com', active: 1, deleted: 0 },
    { id: 'emp-off', name: 'Former Agent', email: 'off@x.com', loginEmail: 'former.login@x.com', active: 0, deleted: 0 },
    { id: 'emp-gone', name: 'Deleted Agent', email: 'gone@x.com', active: 0, deleted: 1 },
    { id: 'emp-shared', name: 'Shared Inactive', email: 'shared@x.com', active: 0, deleted: 0 },
    { id: 'emp-shared-on', name: 'Shared Active', email: 'shared@x.com', active: 1, deleted: 0 },
  ];

  it('inactive and deleted employees are blocked; active/unlinked are allowed', () => {
    assert.equal(employeeAccessStatusFor({ user: { email: 'active@x.com' } }, rows).status, 'active');
    assert.equal(employeeAccessStatusFor({ user: { email: 'off@x.com' } }, rows).status, 'inactive');
    assert.equal(employeeAccessStatusFor({ user: { email: 'former.login@x.com' } }, rows).status, 'inactive');
    assert.equal(employeeAccessStatusFor({ user: { email: 'gone@x.com' } }, rows).status, 'inactive');
    assert.equal(employeeAccessStatusFor({ user: { email: 'unknown@x.com' } }, rows).status, 'unlinked');
  });

  it('shared inbox allows if any matched employee is active', () => {
    assert.equal(employeeAccessStatusFor({ user: { email: 'shared@x.com' } }, rows).status, 'active');
    const onlyInactive = rows.filter((r) => r.id !== 'emp-shared-on');
    assert.equal(employeeAccessStatusFor({ user: { email: 'shared@x.com' } }, onlyInactive).status, 'inactive');
  });

  it('root is always exempt', () => {
    assert.equal(employeeAccessStatusFor({ user: { email: 'off@x.com' }, isRoot: true }, rows).status, 'active');
  });
});

describe('Sales Head is a valid lead owner', () => {
  it('a sales head has no sales seat but is lead-eligible', () => {
    const head = { id: 'emp-head', name: 'Sales Head', designation: 'Sales Head', department: 'Sales', salesType: '', active: true, deleted: false };
    assert.equal(isSalesHeadMember(head), true);
    assert.equal(isLeadEligibleMember(head), true);
  });
  it('HR/procurement logins and inactive heads are not lead owners', () => {
    assert.equal(isLeadEligibleMember({ designation: 'HR', department: 'Operations & Support', salesType: '', active: true }), false);
    assert.equal(isLeadEligibleMember({ designation: 'Sales Head', department: 'Sales', active: false }), false);
  });
});

describe('deactivation clears the sales profile on every write path', () => {
  it('HR employee update/delete call clearSalesAssignment', () => {
    const emp = read(BACKEND_DIR, 'src', 'automations', 'human-resources', 'employees.ts');
    assert.match(emp, /clearSalesAssignment\(prisma, id, current\)/);
    assert.match(emp, /clearSalesAssignment\(prisma, id, row\)/);
    assert.match(emp, /invalidateEmployeeAccessCaches\(\)/);
  });
  it('Sales Team & Access reuses the same helper (no second clearing copy)', () => {
    const org = read(BACKEND_DIR, 'src', 'modules', 'org', 'write.ts');
    assert.match(org, /clearSalesAssignment/);
    assert.match(org, /inactive is supreme/i);
  });
  it('operational leaderboard/roster reads filter active', () => {
    const io = read(BACKEND_DIR, 'src', 'automations', 'telecalling', 'service-parts', 'io.ts');
    assert.match(io, /where: \{ deleted: false, active: true \}/);
    const self = read(BACKEND_DIR, 'src', 'modules', 'telecalling', 'self-roster.ts');
    assert.match(self, /where: \{ deleted: false, active: true \}/);
    const drill = read(BACKEND_DIR, 'src', 'automations', 'telecalling', 'service-parts', 'drill.ts');
    assert.match(drill, /where: \{ deleted: false, active: true \}/);
  });
  it('forward migration repairs existing inactive rows', () => {
    const mig = read(BACKEND_DIR, 'migrations', '0276_hr_active_sales_sync.sql');
    assert.match(mig, /UPDATE "HumanResourcesMember"/);
    assert.match(mig, /coalesce\("active", 1\) = 0 OR coalesce\("deleted", 0\) = 1/);
    assert.match(mig, /"salesRegions" = '\[\]'/);
  });
  it('the request gate and /api/auth/me enforce EMPLOYEE_INACTIVE', () => {
    assert.match(read(BACKEND_DIR, 'src', 'worker', 'context.ts'), /EMPLOYEE_INACTIVE/);
    assert.match(read(BACKEND_DIR, 'src', 'worker', 'routes', 'auth.ts'), /EMPLOYEE_INACTIVE/);
    assert.match(read(BACKEND_DIR, 'src', 'modules', 'auth', 'service.ts'), /resolveEmployeeAccessForEmail/);
  });
});

describe('deactivation UX is double-confirmed and lead fallback is gone', () => {
  it('shared dialog uses ConfirmDialog twice and all deactivation surfaces mount it', () => {
    const dlg = src('components', 'human-resources', 'DeactivateEmployeeDialog.tsx');
    assert.equal((dlg.match(/<ConfirmDialog/g) ?? []).length, 2, 'two confirmation steps');
    for (const f of ['EmployeesTab.tsx', 'EmployeeFormModal.tsx']) {
      assert.match(src('components', 'human-resources', f), /DeactivateEmployeeDialog/);
    }
    assert.match(src('org', 'OrgPersonDrawer.tsx'), /DeactivateEmployeeDialog/);
  });
  it('Lead by has an explicit Unassigned option and no first-agent fallback', () => {
    assert.match(src('components', 'ClientProfile.tsx'), /<option value="">Unassigned<\/option>/);
    const hook = src('hooks', 'useEnquiryData.ts');
    assert.ok(!hook.includes('agents[0]'), 'currentAgent must never fall back to the first roster agent');
  });
  it('active Sales Heads are exposed by the Lead by API', () => {
    const route = read(BACKEND_DIR, 'src', 'worker', 'routes', 'enquiries.ts');
    assert.match(route, /listLeadOwners\(prisma\)/);
    assert.match(read(BACKEND_DIR, 'src', 'modules', 'enquiries', 'lead-owners.ts'), /sales_head/);
  });
});

describe('Region pipeline section is removed from the leaderboard', () => {
  it('component is deleted and dashboard no longer requests follow_ups', () => {
    assert.equal(existsSync(join(FRONTEND_SRC, 'components', 'telecalling-dashboard', 'RegionPipelines.tsx')), false);
    const dash = src('components', 'TelecallingDashboard.tsx');
    assert.ok(!dash.includes('RegionPipelines'));
    assert.ok(!dash.includes('follow_ups=1'));
    assert.ok(!dash.includes('📨 Region pipeline'));
  });
});
