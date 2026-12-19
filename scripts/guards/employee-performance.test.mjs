// employee-performance.test.mjs — Guard: the employee card shows performance
// and the delegation trail (who delegated what to whom + current status).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BACKEND_DIR, FRONTEND_SRC } from "./_bundle.mjs";

const performance = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/performance.ts"), "utf8");
const route = readFileSync(join(BACKEND_DIR, "src/worker/routes/hr-performance.ts"), "utf8");
const worker = readFileSync(join(BACKEND_DIR, "src/worker.ts"), "utf8");
const feEmployees = readFileSync(join(FRONTEND_SRC, "components/human-resources/EmployeesTab.tsx"), "utf8");
const feModal = readFileSync(join(FRONTEND_SRC, "components/human-resources/EmployeePerformanceModal.tsx"), "utf8");
const feTeam = readFileSync(join(FRONTEND_SRC, "components/delegation/TeamPanel.tsx"), "utf8");
const feDelegation = readFileSync(join(FRONTEND_SRC, "components/delegation/DelegationView.tsx"), "utf8");
const feApi = readFileSync(join(FRONTEND_SRC, "hr/utility-api.ts"), "utf8");
const feTypes = readFileSync(join(FRONTEND_SRC, "hr/types.ts"), "utf8");

describe("employee performance + delegation view", () => {
  it("backend computes month attendance, task stats and every delegation row", () => {
    assert.match(performance, /export async function memberPerformance/);
    assert.match(performance, /attendanceSummary\(month\)/);
    assert.match(performance, /assignedToId: id/);
    assert.match(performance, /createdByMemberId: id/);
    assert.match(performance, /doneOnTime/);
    assert.match(performance, /completionRate/);
    assert.match(performance, /delegations/);
    assert.match(performance, /fromName/);
    assert.match(performance, /toName/);
    assert.match(performance, /latestRemark/);
    assert.match(performance, /employeeDisplayName/);
  });

  it("is exposed as an HR-scoped read route registered in the worker", () => {
    assert.match(route, /\/api\/human-resources\/members\/:id\/performance/);
    assert.match(route, /c\.req\.query\("month"\)/);
    assert.ok(worker.includes("registerHrPerformanceRoutes(app)"));
  });

  it("the modal shows Performance and Delegation sections and links task history", () => {
    assert.match(feModal, /Performance/);
    assert.match(feModal, /Delegation/);
    assert.match(feModal, /TaskHistoryModal/);
    assert.match(feModal, /fromName/);
    assert.match(feModal, /toName/);
    assert.match(feModal, /latestRemark/);
    assert.match(feModal, /fetchEmployeePerformance/);
    assert.match(feApi, /members\/\$\{encodeURIComponent\(memberId\)\}\/performance/);
    assert.match(feTypes, /export interface HrEmployeePerformance/);
  });

  it("opens from the Employees tab and the Delegation team card", () => {
    assert.match(feEmployees, /EmployeePerformanceModal/);
    assert.match(feEmployees, /setPerfFor/);
    assert.match(feTeam, /onOpenPerformance/);
    assert.match(feTeam, /View performance &amp; delegation/);
    assert.match(feDelegation, /EmployeePerformanceModal/);
    assert.match(feDelegation, /onOpenPerformance/);
  });
});
