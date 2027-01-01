// hr-legal-names.test.mjs — Guard: HR dashboard shows the original legal name;
// every other surface keeps the employee's chosen display name.
//
// Founder decision 2027-01-01:
//   · HR dashboard (every tab, modal, picker, task board, org chart) renders
//     the Full/legal `name` — never the character/designation display name.
//   · Everywhere outside HR (chat, /delegation, Sales Controller org chart,
//     leaderboard, payroll screen) renders `employeeDisplayName()`.
//
// Backend payloads carry both names (`memberName` + `memberLegalName`,
// `assignedToName` + `assignedToLegalName`, ...); shared components accept
// `nameMode` defaulting to "display" and HR passes "legal".
// Run: node --test "scripts/guards/*.test.mjs"
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const readBe = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

describe('HR dashboard shows legal names, other surfaces show display names', () => {
  it('backend payloads carry parallel legal-name fields beside display names', () => {
    const leaves = readBe('automations/human-resources/leaves.ts');
    assert.match(leaves, /memberLegalName:/);
    assert.match(leaves, /requestedByLegalName:/);
    assert.match(leaves, /decidedByLegalName:/);
    assert.match(leaves, /legalNameForLabel/);
    assert.match(readBe('automations/human-resources/assets.ts'), /memberLegalName:/);
    assert.match(readBe('automations/human-resources/policy-resync.ts'), /memberLegalName:/);
    assert.match(readBe('automations/human-resources/task-json.ts'), /assignedToLegalName:/);
    assert.match(readBe('automations/human-resources/delegation.ts'), /authorLegalName:/);
    assert.match(readBe('automations/human-resources/performance.ts'), /fromLegalName/);
    assert.match(readBe('automations/human-resources/performance.ts'), /toLegalName/);
    assert.match(readBe('automations/human-resources/performance.ts'), /latestAuthorLegal/);
    const io = readBe('automations/human-resources/service-parts/io.ts');
    assert.match(io, /selfWithLegal/);
    assert.match(io, /legalName:/);
  });

  it('HR-dashboard-only components render the legal name (no displayName-first labels)', () => {
    const checks = [
      ['components/human-resources/EmployeesTab.tsx', /employeeLegalName\(/],
      ['components/human-resources/EmployeeDocumentsModal.tsx', /employeeLegalName\(/],
      ['components/human-resources/AttendanceTab.tsx', /employeeLegalName\(/],
      ['components/human-resources/AttendanceSummaryTab.tsx', /employeeLegalName\(/],
      ['components/human-resources/AttendanceAdjustModal.tsx', /employeeLegalName\(/],
      ['components/human-resources/LeaveFormModal.tsx', /employeeLegalName\(/],
      ['components/human-resources/LeavesTab.tsx', /memberLegalName/],
      ['components/human-resources/LeaveDecisionModal.tsx', /memberLegalName/],
      ['components/human-resources/AssetsTab.tsx', /memberLegalName/],
      ['components/human-resources/PolicySyncSection.tsx', /memberLegalName/],
      ['components/human-resources/EmployeeFormModal.tsx', /employeeLegalName\(form\)/],
    ];
    for (const [rel, re] of checks) assert.match(readFe(rel), re, `${rel} must use the legal name`);
    for (const rel of [
      'components/human-resources/EmployeesTab.tsx',
      'components/human-resources/AttendanceTab.tsx',
      'components/human-resources/AttendanceSummaryTab.tsx',
      'components/human-resources/EmployeeDocumentsModal.tsx',
      'components/human-resources/LeaveFormModal.tsx',
      'components/human-resources/AssetModal.tsx',
    ]) {
      assert.doesNotMatch(readFe(rel), /\b(?:employee|row\.member|emp|m)\.displayName \|\|/, `${rel} must not render displayName first`);
    }
    assert.match(readFe('components/human-resources/AssetModal.tsx'), /m\.name \|\| m\.displayName/);
    assert.match(readFe('components/HumanResourcesDashboard.tsx'), /meta\.self\.legalName \|\| data\.meta\.self\.selfName/);
    assert.match(readFe('components/human-resources/EmployeeFormModal.tsx'), /outside HR dashboard/i);
  });

  it('shared components default to display and HR passes legal explicitly', () => {
    const org = readFe('components/human-resources/OrganizationTab.tsx');
    assert.match(org, /nameMode = "display"/);
    assert.match(readFe('org/OrgInspector.tsx'), /nameMode = "display"/);
    assert.match(readFe('org/OrgPersonDrawer.tsx'), /nameMode = "display"/);
    assert.match(readFe('components/HumanResourcesDashboard.tsx'), /<OrganizationTab nameMode="legal" \/>/);
    assert.doesNotMatch(readFe('components/SalesControllerPanel.tsx'), /OrganizationTab[^>]*nameMode/);

    const card = readFe('components/human-resources/TaskCard.tsx');
    assert.match(card, /nameMode = "display"/);
    assert.match(card, /assignedToLegalName/);
    assert.match(card, /authorLegalName/);
    assert.match(readFe('components/delegation/TaskBoard.tsx'), /nameMode = "display"/);
    assert.match(readFe('components/human-resources/TaskFormModal.tsx'), /nameMode = "display"/);
    assert.match(readFe('components/delegation/TaskHistoryModal.tsx'), /nameMode = "display"/);
    assert.match(readFe('components/human-resources/EmployeePerformanceModal.tsx'), /nameMode = "display"/);

    const hrTab = readFe('components/human-resources/DelegationTab.tsx');
    assert.match(hrTab, /<TaskBoard[\s\S]*?nameMode="legal"/);
    assert.match(hrTab, /<TaskFormModal[\s\S]*?nameMode="legal"/);
    assert.match(readFe('components/human-resources/EmployeesTab.tsx'), /<EmployeePerformanceModal[^>]*nameMode="legal"/);
    assert.doesNotMatch(readFe('components/delegation/DelegationView.tsx'), /nameMode="legal"/);
    assert.doesNotMatch(readFe('components/delegation/MyDayPanel.tsx'), /nameMode="legal"/);
  });
});
