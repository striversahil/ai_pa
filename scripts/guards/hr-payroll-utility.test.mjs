// hr-payroll-utility.test.mjs — Guard: salary hidden + payroll inactive,
// Utility tab (contact details + daily cleaning checklist) and the policy PDF.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from "./_bundle.mjs";

const utilityParse = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/automations/human-resources/utility-parse.ts"))).href);

const employees = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/employees.ts"), "utf8");
const payroll = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/payroll.ts"), "utf8");
const route = readFileSync(join(BACKEND_DIR, "src/worker/routes/human-resources.ts"), "utf8");
const utilityRoute = readFileSync(join(BACKEND_DIR, "src/worker/routes/hr-utility.ts"), "utf8");
const utilityStore = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/utility.ts"), "utf8");
const policyStore = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/policy.ts"), "utf8");
const schema = readFileSync(join(BACKEND_DIR, "prisma/schema.prisma"), "utf8");
const migUtility = readFileSync(join(BACKEND_DIR, "migrations/0264_hr_utility.sql"), "utf8");
const migPlus = readFileSync(join(BACKEND_DIR, "migrations/0265_hr_attendance_policy_plus.sql"), "utf8");
const migBackfill = readFileSync(join(BACKEND_DIR, "migrations/0279_hr_utility_backfill.sql"), "utf8");
const auditCatalog = readFileSync(join(BACKEND_DIR, "src/shared/audit-catalog.ts"), "utf8");

const feDash = readFileSync(join(FRONTEND_SRC, "components/HumanResourcesDashboard.tsx"), "utf8");
const feEmployees = readFileSync(join(FRONTEND_SRC, "components/human-resources/EmployeesTab.tsx"), "utf8");
const feForm = readFileSync(join(FRONTEND_SRC, "components/human-resources/EmployeeFormModal.tsx"), "utf8");
const fePayroll = readFileSync(join(FRONTEND_SRC, "components/human-resources/PayrollTab.tsx"), "utf8");
const feUtility = readFileSync(join(FRONTEND_SRC, "components/human-resources/UtilityTab.tsx"), "utf8");
const feContacts = readFileSync(join(FRONTEND_SRC, "components/human-resources/ContactDetailsPanel.tsx"), "utf8");
const feCleaning = readFileSync(join(FRONTEND_SRC, "components/human-resources/CleaningChecklistPanel.tsx"), "utf8");
const fePolicy = readFileSync(join(FRONTEND_SRC, "components/human-resources/PolicyTab.tsx"), "utf8");
const feApi = readFileSync(join(FRONTEND_SRC, "hr/api.ts"), "utf8")
  + readFileSync(join(FRONTEND_SRC, "hr/utility-api.ts"), "utf8");

describe("salary hidden + payroll inactive", () => {
  it("employee payload omits every salary field and the UI has no salary columns", () => {
    assert.doesNotMatch(employees, /grossSalary\s*:/);
    assert.doesNotMatch(employees, /salaryComponents\s*:/);
    assert.doesNotMatch(employees, /salaryTemplate\s*:/);
    assert.doesNotMatch(feEmployees, /Gross \/ month|Monthly gross|salaryTemplate/);
    assert.doesNotMatch(feForm, /SalaryPlanEditor|SalaryComponentsEditor|salary-template/);
  });

  it("the payroll flag disables every payroll/salary route with 409", () => {
    assert.match(payroll, /export const PAYROLL_ACTIVE = false;/);
    assert.match(route, /function payrollInactive\(c: any\)/);
    assert.match(route, /error: 'Payroll is inactive'/);
    const disabled = route.match(/if \(!PAYROLL_ACTIVE\) return payrollInactive\(c\);/g) ?? [];
    assert.ok(disabled.length >= 13, `expected every payroll/salary route gated, found ${disabled.length}`);
    assert.match(route, /\/api\/human-resources\/policy\/pdf/);
  });

  it("the Payroll tab is marked Inactive and shows an inactive panel", () => {
    assert.match(feDash, /key: "payroll".*badge: "Inactive"/);
    assert.match(feDash, /view === "utility" && <UtilityTab/);
    assert.match(feDash, /key: "utility"/);
    assert.match(fePayroll, /Payroll is inactive/);
    assert.match(fePayroll, /Inactive/);
    assert.doesNotMatch(fePayroll, /\/api\/human-resources\/payroll/);
  });
});

describe("utility: contact details + daily cleaning checklist", () => {
  it("validates contacts and checklist tasks", () => {
    assert.deepEqual(utilityParse.cleanContactCreate({ name: "  Guard ", purpose: "Gate", phone: "999" }), {
      name: "Guard", purpose: "Gate", phone: "999", order: 0,
    });
    assert.throws(() => utilityParse.cleanContactCreate({ name: "" }), /name is required/);
    assert.deepEqual(utilityParse.cleanCleaningTaskCreate({ title: "Sweep floor" }), {
      title: "Sweep floor", description: "", order: 0, active: true,
    });
    assert.throws(() => utilityParse.cleanCleaningTaskPatch({ title: " " }), /title cannot be empty/);
    assert.equal(utilityParse.validUtilityDate("2026-12-19"), "2026-12-19");
    assert.throws(() => utilityParse.validUtilityDate("19-12-2026"), /YYYY-MM-DD/);
  });

  it("stores ticks per (task, date) and repeats fresh every day", () => {
    assert.match(migUtility, /CREATE TABLE IF NOT EXISTS "HumanResourcesCleaningCheck"/);
    assert.match(migUtility, /UNIQUE INDEX IF NOT EXISTS "HumanResourcesCleaningCheck_taskId_date_key"/);
    assert.match(migUtility, /ON "HumanResourcesCleaningCheck"\("taskId", "date"\)/);
    assert.match(utilityStore, /findFirst\(\{\s*where: \{ taskId, date \}/);
    assert.match(utilityStore, /humanResourcesCleaningCheck\.create\(\{\s*data: \{ taskId, date, done/);
    assert.match(schema, /model HumanResourcesUtilityContact/);
    assert.match(schema, /model HumanResourcesCleaningTask/);
    assert.match(schema, /model HumanResourcesCleaningCheck/);
  });

  it("exposes HR routes and audit keys", () => {
    for (const sig of [
      "/api/human-resources/utility/contacts",
      "/api/human-resources/utility/contacts/:id",
      "/api/human-resources/utility/cleaning",
      "/api/human-resources/utility/cleaning/tasks",
      "/api/human-resources/utility/cleaning/tasks/:id",
      "/api/human-resources/utility/cleaning/marks",
    ]) assert.ok(utilityRoute.includes(sig), sig);
    assert.match(utilityRoute, /Only HR\/root users can add utility contacts/);
    for (const key of ["hr.utility_contact_saved", "hr.cleaning_task_saved", "hr.cleaning_marked"]) {
      assert.ok(auditCatalog.includes(key), key);
    }
    assert.ok(readFileSync(join(BACKEND_DIR, "src/worker.ts"), "utf8").includes("registerHrUtilityRoutes(app)"));
  });

  it("the UI has two sub-tabs: contacts (name/purpose/phone) and the daily checklist", () => {
    assert.match(feUtility, /Contact details/);
    assert.match(feUtility, /Cleaning checklist/);
    assert.match(feContacts, /Purpose/);
    assert.match(feContacts, /Contact phone number/);
    assert.match(feContacts, /tel:/);
    assert.match(feCleaning, /role="switch"/);
    assert.match(feCleaning, /setCleaningMark\(/);
    assert.match(feCleaning, /The checklist repeats every day/);
    assert.match(feApi, /\/api\/human-resources\/utility\/cleaning\/marks/);
  });

  it("backfills the founder's contact + checklist export idempotently (mig 0279)", () => {
    const contacts = new Set(migBackfill.match(/hr-utility-contact-\d{4}/g) ?? []);
    const tasks = new Set(migBackfill.match(/hr-cleaning-task-\d{4}/g) ?? []);
    assert.equal(contacts.size, 76);
    assert.equal(tasks.size, 13);
    assert.equal((migBackfill.match(/INSERT OR IGNORE INTO "HumanResourcesUtilityContact"/g) ?? []).length, 1);
    assert.equal((migBackfill.match(/INSERT OR IGNORE INTO "HumanResourcesCleaningTask"/g) ?? []).length, 1);
    assert.match(migBackfill, /'\+91 83294 34664 \/ \+91 83780 11248'/);
    // Daily checklist starts unchecked: export done flags are not imported.
    assert.doesNotMatch(migBackfill, /HumanResourcesCleaningCheck/);
    assert.match(feContacts, /contact\.phone\.split\(" \/ "\)\[0\]/);
  });
});

describe("policy PDF + richer policy fields", () => {
  it("stores one policy PDF pointer with HR upload/view/remove routes", () => {
    assert.match(migPlus, /ALTER TABLE "HumanResourcesPolicy" ADD COLUMN "pdfKvKey" TEXT/);
    assert.match(schema, /pdfFileName\s+String\?/);
    assert.match(policyStore, /savePolicyPdf/);
    assert.match(policyStore, /getPolicyPdfRow/);
    assert.match(route, /app\.post\('\/api\/human-resources\/policy\/pdf'/);
    assert.match(route, /app\.delete\('\/api\/human-resources\/policy\/pdf'/);
    assert.match(route, /app\.get\('\/api\/human-resources\/policy\/pdf\/file'/);
    assert.match(route, /hrdocs\/policy\//);
    assert.match(fePolicy, /Policy document \(PDF\)/);
    assert.match(fePolicy, /uploadPolicyPdf/);
    assert.match(fePolicy, /PdfViewer/);
  });

  it("the policy editor exposes paid/unpaid, period, late window and conversion", () => {
    assert.match(fePolicy, /Paid \/ unpaid/);
    assert.match(fePolicy, /Allowance period/);
    assert.match(fePolicy, /Late allowed up to \(minutes/);
    assert.match(fePolicy, /If late longer than that/);
    assert.match(fePolicy, /paidDaysPerPeriod/);
    assert.match(fePolicy, /maxDaysPerPeriod/);
  });
});
