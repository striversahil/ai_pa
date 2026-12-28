// hr-attendance-summary.test.mjs — Guard: Attendance Summary range, Controller
// leave types, Policy allowance persistence + re-sync, and the allowed+extra
// ("2 + 1") representation shared by Attendance, Policy and leave requests.
import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile, bundleWorkerToFile } from "./_bundle.mjs";
import { insertRow, sqliteD1 } from "./_sqlite-d1.mjs";

const rangePure = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/automations/human-resources/attendance-range.ts"))).href);
const leaveTypeParse = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/automations/human-resources/leave-types-parse.ts"))).href);
const policyParse = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/automations/human-resources/policy-parse.ts"))).href);
const feRange = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, "hr/attendance-range.ts"))).href);
const feLeaveTypes = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, "hr/leave-types.ts"))).href);

const m = await import(pathToFileURL(await bundleWorkerToFile([
  ["initD1", "shared/prisma-d1.ts"],
  ["savePolicy, policyPayload, previewLeaveRequestAllowance", "automations/human-resources/policy.ts"],
  ["createLeaveType, updateLeaveType, archiveLeaveType, listLeaveTypes", "automations/human-resources/leave-types.ts"],
  ["attendanceRangeSummary", "automations/human-resources/attendance-summary.ts"],
  ["previewAllowanceResync, applyAllowanceResync", "automations/human-resources/policy-resync.ts"],
  ["cleanLeaveRequest", "automations/human-resources/leave-requests-parse.ts"],
])).href);

const readBe = (...p) => readFileSync(join(BACKEND_DIR, "src", ...p), "utf8");
const readFe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), "utf8");

const TABLES = [
  "HumanResourcesLeaveType", "HumanResourcesPolicy", "HumanResourcesLeave", "HumanResourcesMember",
  "HumanResourcesAttendance", "HumanResourcesShift", "HumanResourcesHoliday", "core_log", "CacheGen",
  "HumanResourcesSalaryTemplate", "HumanResourcesSalaryComponent",
];
let sql, db;

function seedLeaveTypes() {
  for (const row of leaveTypeParse.BUILTIN_LEAVE_TYPE_SEED) {
    insertRow(sql, "HumanResourcesLeaveType", {
      id: row.id, code: row.code, name: row.name, nameKey: row.name,
      paidDefault: row.paidDefault ? 1 : 0, active: 1, order: row.order,
    });
  }
}

before(() => {
  ({ sql, db } = sqliteD1(TABLES));
  // Migration 0187 rebuilds HumanResourcesHoliday via a *_new table; create the
  // final shape directly for this focused in-memory fixture.
  sql.exec(`DROP TABLE IF EXISTS "HumanResourcesHoliday";
    CREATE TABLE "HumanResourcesHoliday" (
      "id" TEXT PRIMARY KEY, "date" TEXT, "startDate" TEXT NOT NULL, "endDate" TEXT NOT NULL,
      "weekday" INTEGER, "kind" TEXT NOT NULL DEFAULT 'single', "name" TEXT NOT NULL,
      "createdAt" TEXT NOT NULL DEFAULT (datetime('now')), "updatedAt" TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  m.initD1({ DB: db });
  seedLeaveTypes();
});

const policyInput = {
  lateRule: { allowedLates: 2, period: "month", maxLateMinutes: 0, beyondDurationAction: "late", action: "warn", applyTo: "once", employmentType: null },
  leaveAllowances: [
    { leaveType: "casual", paid: true, period: "month", paidDaysPerPeriod: 2, maxDaysPerPeriod: 0, excess: "unpaid", employmentType: null },
  ],
  shortLeave: { maxPerPeriod: 1, period: "month", excess: "unpaid_half_day", employmentType: null },
};

describe("allowed + extra representation", () => {
  it("plain until extended: 2 + 1 splits into allowed 2 and extra 1", () => {
    assert.deepEqual(rangePure.splitMetric(2, 0), { taken: 2, allowed: 2, extra: 0 });
    assert.deepEqual(rangePure.splitMetric(3, 1), { taken: 3, allowed: 2, extra: 1 });
    assert.deepEqual(rangePure.splitMetric(0.5, 0), { taken: 0.5, allowed: 0.5, extra: 0 });
    assert.deepEqual(rangePure.extraDateSet(["2026-11-03", "2026-11-04", "2026-11-05"], 2).size, 1);
    assert.equal(rangePure.extraDateSet(["2026-11-03"], 0).size, 0);
    assert.equal(rangePure.leaveDurationWeight("full_day"), 1);
    assert.equal(rangePure.leaveDurationWeight("half_day"), 0.5);
    assert.equal(rangePure.leaveDurationWeight("short"), 0);
  });

  it("policy periods reset per month/year window and avg hours uses fully punched days only", () => {
    assert.deepEqual(rangePure.periodWindows("month", "2026-11-28", "2026-12-02"), [
      { start: "2026-11-01", end: "2026-11-30" },
      { start: "2026-12-01", end: "2026-12-31" },
    ]);
    assert.deepEqual(rangePure.periodWindows("year", "2026-12-01", "2026-12-31"), [{ start: "2026-01-01", end: "2026-12-31" }]);
    assert.equal(rangePure.averageHours(30, 4), 7.5);
    assert.equal(rangePure.averageHours(30, 0), 0);
  });

  it("allowance cap prefers total cap, then paid days for a paid row", () => {
    assert.equal(policyParse.allowanceDayCap({ paid: true, paidDaysPerPeriod: 2, maxDaysPerPeriod: 0 }), 2);
    assert.equal(policyParse.allowanceDayCap({ paid: true, paidDaysPerPeriod: 2, maxDaysPerPeriod: 5 }), 5);
    assert.equal(policyParse.allowanceDayCap({ paid: false, paidDaysPerPeriod: 9, maxDaysPerPeriod: 0 }), 0);
  });

  it("frontend presets default This Month and optional types pick the next free one", () => {
    assert.deepEqual(feRange.attendancePresetRange("month", "2026-12-28"), { from: "2026-12-01", to: "2026-12-28" });
    assert.deepEqual(feRange.attendancePresetRange("lastmonth", "2026-12-28"), { from: "2026-11-01", to: "2026-11-30" });
    assert.equal(feRange.attendancePresetRange("week", "2026-12-28").from, "2026-12-28"); // Monday
    assert.equal(feLeaveTypes.leaveTypeName("casual", [{ id: "1", code: "casual", name: "Privilege", paidDefault: true, active: true, order: 0 }]), "Privilege");
    assert.equal(feLeaveTypes.nextAllowanceLeaveType([], ["casual", "sick", "earned", "unpaid"]).code, "other");
  });
});

describe("Controller leave types", () => {
  it("validates a name/code and rejects duplicates", async () => {
    assert.equal(leaveTypeParse.cleanLeaveTypeCreate({ name: "Comp Off", paidDefault: false }).code, "comp_off");
    assert.throws(() => leaveTypeParse.cleanLeaveTypeCreate({ name: "  " }), /name is required/);
    assert.throws(() => leaveTypeParse.cleanLeaveTypePatch({}), /nothing to update/);
    const created = await m.createLeaveType({ name: "Comp Off", paidDefault: false }, "HR");
    assert.equal(created.code, "comp_off");
    assert.equal(created.paidDefault, false);
    const list = await m.listLeaveTypes();
    assert.ok(list.some((row) => row.code === "comp_off"));
    await assert.rejects(m.createLeaveType({ name: "Comp Off" }, "HR"), (e) => e.status === 409);
    const renamed = await m.updateLeaveType(created.id, { name: "Compensatory Off" }, "HR");
    assert.equal(renamed.code, "comp_off", "code is stable across a rename");
    assert.equal(renamed.name, "Compensatory Off");
    const archived = await m.archiveLeaveType(created.id, "HR");
    assert.equal(archived.active, false);
    const active = await m.listLeaveTypes({ activeOnly: true });
    assert.ok(!active.some((row) => row.code === "comp_off"), "archived type hidden from new requests");
  });

  it("leave application validation uses the live active codes", () => {
    const rules = [{ code: "casual", name: "Casual", paidDefault: true, active: true }];
    const clean = m.cleanLeaveRequest({ leaveType: "casual", startDate: "2026-12-01", endDate: "2026-12-01", reason: "Family work" }, "2026-12-01", rules);
    assert.equal(clean.leaveType, "casual");
    assert.equal(clean.paid, true);
    assert.throws(() => m.cleanLeaveRequest({ leaveType: "sick", startDate: "2026-12-01", reason: "Fever" }, "2026-12-01", rules), /leaveType must be one of/);
  });

  it("routes are HR-scoped and the Controller exposes leave types + re-sync", () => {
    const route = readBe("worker", "routes", "human-resources-controller.ts");
    for (const sig of [
      'app.get("/api/human-resources/leave-types"',
      'app.post("/api/human-resources/leave-types"',
      'app.patch("/api/human-resources/leave-types/:id"',
      'app.delete("/api/human-resources/leave-types/:id"',
      'app.get("/api/human-resources/policy/resync"',
      'app.post("/api/human-resources/policy/resync"',
    ]) assert.ok(route.includes(sig), sig);
    assert.match(route, /Only HR\/root users can edit leave types/);
    assert.match(route, /Only HR\/root users can re-sync leave allowances/);
    const mig = readFileSync(join(BACKEND_DIR, "migrations/0283_hr_leave_types.sql"), "utf8");
    assert.match(mig, /CREATE TABLE IF NOT EXISTS "HumanResourcesLeaveType"/);
    assert.equal((mig.match(/'hr-leave-type-[a-z]+'/g) ?? []).length, 5);
    const hrRoute = readBe("worker", "routes", "human-resources.ts");
    assert.match(hrRoute, /listLeaveTypes\(\)/);
    assert.match(hrRoute, /leaveTypes/);
    assert.match(readBe("worker", "routes", "my-leave.ts"), /leaveTypes/);
  });
});

describe("policy allows editing + persists allowances", () => {
  it("saves an allowance and reads it back (including a Controller-created type)", async () => {
    const saved = await m.savePolicy(policyInput, "HR");
    assert.equal(saved.policy.leaveAllowances.length, 1);
    assert.equal(saved.policy.leaveAllowances[0].leaveType, "casual");
    assert.equal(saved.policy.leaveAllowances[0].paidDaysPerPeriod, 2);
    const reloaded = await m.policyPayload();
    assert.equal(reloaded.policy.leaveAllowances[0].paidDaysPerPeriod, 2);
    assert.equal(reloaded.policy.lateRule.allowedLates, 2);
    assert.equal(reloaded.policy.shortLeave.maxPerPeriod, 1);
    // custom Controller type is accepted; an unknown code is rejected
    const created = await m.createLeaveType({ name: "Bereavement" }, "HR");
    await m.savePolicy({ ...policyInput, leaveAllowances: [{ leaveType: created.code, paid: true, period: "year", paidDaysPerPeriod: 3, maxDaysPerPeriod: 3, excess: "unpaid", employmentType: null }] }, "HR");
    assert.equal((await m.policyPayload()).policy.leaveAllowances[0].leaveType, created.code);
    await assert.rejects(m.savePolicy({ ...policyInput, leaveAllowances: [{ leaveType: "ghost", paid: true, paidDaysPerPeriod: 1 }] }, "HR"), /unknown leave type/);
    await m.savePolicy(policyInput, "HR");
  });

  it("previews the paid/unpaid split for a pending request (and a no-allowance type)", async () => {
    insertRow(sql, "HumanResourcesMember", { id: "mp", name: "Preview Person", displayNameMode: "legal", active: 0, deleted: 0, employmentType: "full_time", order: 2 });
    insertRow(sql, "HumanResourcesLeave", {
      id: "pr1", memberId: "mp", leaveType: "casual", paid: 1, startDate: "2026-10-05", endDate: "2026-10-05",
      days: 1, status: "pending", durationType: "full_day", deleted: 0, reason: "Family",
    });
    const preview = await m.previewLeaveRequestAllowance("pr1");
    assert.equal(preview.hasAllowance, true);
    assert.equal(preview.paidDays, 1);
    assert.equal(preview.unpaidDays, 0);
    assert.equal(preview.blocked, false);
    insertRow(sql, "HumanResourcesLeave", {
      id: "pr2", memberId: "mp", leaveType: "sick", paid: 0, startDate: "2026-10-06", endDate: "2026-10-06",
      days: 1, status: "pending", durationType: "full_day", deleted: 0, reason: "Fever",
    });
    const noAllowance = await m.previewLeaveRequestAllowance("pr2");
    assert.equal(noAllowance.hasAllowance, false);
    assert.equal(noAllowance.paidDays, 0);
    assert.equal(noAllowance.unpaidDays, 1);
  });
});

describe("attendance Summary range (real persistence)", () => {
  it("shows 2 + 1 late extras, leave type usage, not marked dates and average hours", async () => {
    insertRow(sql, "HumanResourcesMember", {
      id: "m1", name: "Asha", displayNameMode: "legal", active: 1, deleted: 0, employmentType: "full_time", order: 0,
    });
    insertRow(sql, "HumanResourcesShift", {
      id: "s1", name: "General", startTime: "09:30", endTime: "18:30", graceMinutes: 10, active: 1, order: 0,
    });
    const att = (id, date, inTime, outTime, status) => insertRow(sql, "HumanResourcesAttendance", {
      id, memberId: "m1", date, inTime, outTime, status, deleted: 0,
    });
    att("a1", "2026-11-02", "09:00", "18:00", "present");
    att("a2", "2026-11-03", "10:00", "18:00", "late");
    att("a3", "2026-11-04", "10:00", "18:00", "late");
    att("a4", "2026-11-05", "10:00", "18:00", "late");
    insertRow(sql, "HumanResourcesLeave", {
      id: "l1", memberId: "m1", leaveType: "casual", paid: 1, startDate: "2026-11-06", endDate: "2026-11-06",
      days: 1, status: "approved", durationType: "full_day", paidDays: 1, deleted: 0, reason: "Family",
    });
    const out = await m.attendanceRangeSummary({ from: "2026-11-02", to: "2026-11-07" });
    assert.equal(out.rows.length, 1);
    const row = out.rows[0];
    assert.equal(row.late.taken, 3);
    assert.equal(row.late.allowed, 2);
    assert.equal(row.late.extra, 1, "3 lates against 2 allowed = 2 + 1");
    assert.equal(row.present, 1);
    assert.equal(row.absent, 0);
    assert.equal(row.halfDay, 0);
    assert.equal(row.leaveDays, 1);
    const casual = row.leave.find((item) => item.leaveType === "casual");
    assert.equal(casual.taken, 1);
    assert.equal(casual.extra, 0);
    assert.equal(row.notMarked, 1, "Saturday 2026-11-07 is a working day without attendance or approved leave");
    assert.deepEqual(row.notMarkedDates, ["2026-11-07"]);
    assert.equal(row.hours, 33);
    assert.equal(row.fullPunchedDays, 4);
    assert.equal(row.avgHours, 8.25);
    assert.ok(out.leaveTypes.length >= 5);
    assert.equal(out.policy.lateRule.allowedLates, 2);
  });
});

describe("Controller policy re-sync", () => {
  it("previews and rewrites approved paidDays, then reports no changes", async () => {
    insertRow(sql, "HumanResourcesLeave", {
      id: "r1", memberId: "m1", leaveType: "casual", paid: 1, startDate: "2026-12-01", endDate: "2026-12-02",
      days: 2, status: "approved", durationType: "full_day", paidDays: 0, deleted: 0, reason: "Trip",
    });
    insertRow(sql, "HumanResourcesLeave", {
      id: "r2", memberId: "m1", leaveType: "casual", paid: 1, startDate: "2026-12-03", endDate: "2026-12-03",
      days: 1, status: "approved", durationType: "full_day", paidDays: 1, deleted: 0, reason: "Trip",
    });
    const preview = await m.previewAllowanceResync("2026-12");
    assert.equal(preview.summary.total, 2);
    assert.equal(preview.summary.changed, 2);
    assert.equal(preview.rows.find((r) => r.id === "r1").nextPaidDays, 2);
    assert.equal(preview.rows.find((r) => r.id === "r2").nextPaidDays, 0);
    const applied = await m.applyAllowanceResync("2026-12", "HR");
    assert.equal(applied.applied, 2);
    assert.equal(sql.prepare("SELECT paidDays FROM HumanResourcesLeave WHERE id='r1'").get().paidDays, 2);
    assert.equal(sql.prepare("SELECT paidDays FROM HumanResourcesLeave WHERE id='r2'").get().paidDays, 0);
    assert.equal(Number(sql.prepare("SELECT COUNT(*) AS n FROM core_log WHERE eventType='hr.leave_allowance_resynced'").get().n), 1);
    const again = await m.previewAllowanceResync("2026-12");
    assert.equal(again.summary.changed, 0);
  });
});

describe("UI surface", () => {
  it("Attendance has Summary left of Records, Records stays default, bottom monthly summary is gone", () => {
    const tab = readFe("components", "human-resources", "AttendanceTab.tsx");
    assert.match(tab, /useState<TabKey>\("records"\)/);
    const items = tab.slice(tab.indexOf("const items:"), tab.indexOf("];", tab.indexOf("const items:")));
    assert.ok(items.indexOf('"summary"') > -1 && items.indexOf('"summary"') < items.indexOf('"records"'), "Summary must sit left of Records");
    assert.ok(!tab.includes("Monthly summary"));
    assert.match(tab, />Hours</);
    assert.match(tab, /hoursLabel\(a\.hours\)/);
    const summary = readFe("components", "human-resources", "AttendanceSummaryTab.tsx");
    assert.match(summary, /PeriodRangePicker/);
    assert.match(summary, /ATTENDANCE_PERIODS/);
    assert.match(summary, /colSpan=\{visibleTypes\.length\}/);
    assert.match(summary, />Not marked</);
    assert.match(summary, /Avg reporting hrs/);
    assert.match(summary, /text-rose-500">\+ \{metric\.extra\}/);
    assert.match(summary, /AttendanceAdjustModal/);
  });

  it("Controller mounts leave types + re-sync; Policy uses the live list and saves reliably", () => {
    const controller = readFe("components", "human-resources", "ControllerTab.tsx");
    assert.match(controller, /<LeaveTypesSection \/>/);
    assert.match(controller, /<PolicySyncSection \/>/);
    const types = readFe("components", "human-resources", "LeaveTypesSection.tsx");
    assert.match(types, /listLeaveTypes/);
    assert.match(types, /createLeaveType/);
    assert.match(types, /archiveLeaveType/);
    const sync = readFe("components", "human-resources", "PolicySyncSection.tsx");
    assert.match(sync, /previewPolicyResync/);
    assert.match(sync, /applyPolicyResync/);
    assert.match(sync, /ConfirmDialog/);
    const policy = readFe("components", "human-resources", "PolicyTab.tsx");
    assert.match(policy, /nextAllowanceLeaveType/);
    assert.match(policy, /leaveTypeOptions/);
    assert.match(policy, /useUnsavedWork/);
    assert.match(policy, /allowanceErrors/);
    const decision = readFe("components", "human-resources", "LeaveDecisionModal.tsx");
    assert.match(decision, /fetchLeaveAllowancePreview/);
    assert.match(decision, /Policy allowance/);
    const performance = readBe("automations", "human-resources", "performance.ts");
    assert.match(performance, /leaveTypes/);
  });
});
