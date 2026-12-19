// hr-attendance-auto.test.mjs — Guard: automatic attendance from punch + shift
// + policy, leave auto-population, frozen in/out times and remark-required
// manual adjustments.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from "./_bundle.mjs";

const auto = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/automations/human-resources/attendance-auto.ts"))).href);
const policy = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, "src/automations/human-resources/policy-parse.ts"))).href);
const fePolicy = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, "hr/policy.ts"))).href);

const attendance = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/attendance.ts"), "utf8");
const attendanceRoute = readFileSync(join(BACKEND_DIR, "src/worker/routes/human-resources.ts"), "utf8");
const policyStore = readFileSync(join(BACKEND_DIR, "src/automations/human-resources/policy.ts"), "utf8");
const schema = readFileSync(join(BACKEND_DIR, "prisma/schema.prisma"), "utf8");
const mig = readFileSync(join(BACKEND_DIR, "migrations/0265_hr_attendance_policy_plus.sql"), "utf8");
const feAttendance = readFileSync(join(FRONTEND_SRC, "components/human-resources/AttendanceTab.tsx"), "utf8");
const feAdjust = readFileSync(join(FRONTEND_SRC, "components/human-resources/AttendanceAdjustModal.tsx"), "utf8");
const feTypes = readFileSync(join(FRONTEND_SRC, "hr/types.ts"), "utf8");

const day = { startTime: "09:30", endTime: "18:30", graceMinutes: 10 };
const lateRule = (patch = {}) => ({ ...policy.DEFAULT_HR_POLICY.lateRule, ...patch });

describe("auto status from punch + shift + policy", () => {
  it("on-time check-in is present, past grace is late", () => {
    assert.equal(auto.autoStatusFromPunch(null, day, null), null);
    assert.equal(auto.autoStatusFromPunch("09:30", day, null), "present");
    assert.equal(auto.autoStatusFromPunch("09:40", day, null), "present");
    assert.equal(auto.autoStatusFromPunch("09:41", day, null), "late");
  });

  it("a late longer than maxLateMinutes becomes half day only when configured", () => {
    const cap = lateRule({ maxLateMinutes: 60, beyondDurationAction: "half_day" });
    assert.equal(auto.autoStatusFromPunch("10:40", day, cap), "late"); // 60m past grace (at the cap)
    assert.equal(auto.autoStatusFromPunch("10:41", day, cap), "half_day"); // 61m past grace
    assert.equal(auto.autoStatusFromPunch("10:50", day, cap), "half_day"); // 70m past grace
    const staysLate = lateRule({ maxLateMinutes: 60, beyondDurationAction: "late" });
    assert.equal(auto.autoStatusFromPunch("11:30", day, staysLate), "late");
    const noCap = lateRule({ maxLateMinutes: 0, beyondDurationAction: "half_day" });
    assert.equal(auto.autoStatusFromPunch("11:30", day, noCap), "late");
  });

  it("matches the frontend mirror lateStatusFor", () => {
    for (const rule of [
      lateRule({ maxLateMinutes: 0, beyondDurationAction: "half_day" }),
      lateRule({ maxLateMinutes: 45, beyondDurationAction: "half_day" }),
      lateRule({ maxLateMinutes: 45, beyondDurationAction: "late" }),
    ]) {
      for (const mins of [0, 1, 44, 45, 46, 120]) {
        assert.equal(fePolicy.lateStatusFor(rule, mins), policy.lateStatusFor(rule, mins));
      }
    }
  });
});

describe("monthly/yearly late allowance conversion", () => {
  const lates = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"].map((date) => ({ date, status: "late" }));

  it("once converts only the first excess late; each converts every excess late", () => {
    const once = auto.applyLatePenalty(lates, lateRule({ allowedLates: 2, action: "half_day", applyTo: "once" }));
    assert.deepEqual([...once.entries()], [["2026-12-03", "half_day"]]);
    const each = auto.applyLatePenalty(lates, lateRule({ allowedLates: 2, action: "half_day", applyTo: "each" }));
    assert.deepEqual([...each.entries()], [["2026-12-03", "half_day"], ["2026-12-04", "half_day"]]);
  });

  it("full_day converts to absent and warn never converts", () => {
    const full = auto.applyLatePenalty(lates, lateRule({ allowedLates: 0, action: "full_day", applyTo: "each" }));
    assert.equal(full.size, 4);
    assert.equal(full.get("2026-12-01"), "absent");
    assert.equal(auto.applyLatePenalty(lates, lateRule({ allowedLates: 0, action: "warn" })).size, 0);
  });

  it("periodRange covers the month or the full year", () => {
    assert.deepEqual(policy.periodRange("month", "2026-12-19"), { start: "2026-12-01", end: "2026-12-31" });
    assert.deepEqual(policy.periodRange("year", "2026-12-19"), { start: "2026-01-01", end: "2026-12-31" });
    assert.deepEqual(fePolicy.periodRange("year", "2026-12-19"), { start: "2026-01-01", end: "2026-12-31" });
  });

  it("allowances allocate over their own period and respect paid/unpaid", () => {
    assert.match(policyStore, /periodRange\(period, input\.startDate\)/);
    assert.match(policyStore, /if \(allowance\.paid === false\) return 0;/);
    assert.match(policyStore, /paidDaysPerPeriod - usedPaid/);
    assert.match(policyStore, /windowLabel = period === 'year' \? 'this year' : 'this month'/);
  });
});

describe("leave auto-populates attendance", () => {
  it("full day -> absent, half day -> half day, short -> short leave", () => {
    assert.equal(auto.leaveStatusFor({ durationType: "full_day" }), "absent");
    assert.equal(auto.leaveStatusFor({ durationType: "half_day" }), "half_day");
    assert.equal(auto.leaveStatusFor({ durationType: "short" }), "short_leave");
    assert.equal(auto.leaveStatusFor(null), null);
  });

  it("priority: leave > HR override > punch-derived > legacy stored status", () => {
    const shift = day;
    const rule = lateRule({ allowedLates: 0, action: "warn" });
    assert.equal(auto.resolveDayStatus({
      date: "2026-12-01", inTime: "09:00", storedStatus: "present", overrideStatus: "half_day",
      leave: { durationType: "full_day" }, shift, lateRule: rule,
    }), "absent");
    assert.equal(auto.resolveDayStatus({
      date: "2026-12-01", inTime: "09:00", storedStatus: "present", overrideStatus: "half_day",
      leave: null, shift, lateRule: rule,
    }), "half_day");
    assert.equal(auto.resolveDayStatus({
      date: "2026-12-01", inTime: "10:30", storedStatus: "present", overrideStatus: null,
      leave: null, shift, lateRule: rule,
    }), "late");
    assert.equal(auto.resolveDayStatus({
      date: "2026-12-01", inTime: null, storedStatus: "short_leave", leave: null, shift, lateRule: rule,
    }), "short_leave");
    assert.equal(auto.resolveDayStatus({
      date: "2026-12-01", inTime: null, storedStatus: null, leave: null, shift, lateRule: rule,
    }), null);
  });

  it("the attendance store derives every day through the helper and applies leave dates", () => {
    assert.match(attendance, /resolveDayStatus\(\{/);
    assert.match(attendance, /penaltyFor\(/);
    assert.match(attendance, /leaveOn\(/);
    assert.match(attendance, /leaveDatesInMonth\(/);
    assert.match(attendance, /effectiveStatus,/);
  });
});

describe("frozen times + remark-required adjustment", () => {
  it("migration 0265 adds the override columns and the schema mirrors them", () => {
    assert.match(mig, /ALTER TABLE "HumanResourcesAttendance" ADD COLUMN "overrideStatus" TEXT/);
    assert.match(mig, /ADD COLUMN "adjustRemark" TEXT/);
    assert.match(mig, /ADD COLUMN "adjustedBy" TEXT/);
    assert.match(schema, /overrideStatus String\?/);
  });

  it("saveAttendance rejects a status change without a remark and never writes times", () => {
    const save = attendance.slice(attendance.indexOf("export async function saveAttendance"));
    assert.match(save, /A remark is required to adjust attendance status/);
    assert.match(save, /overrideStatus: row\.overrideStatus/);
    assert.match(save, /status: row\.overrideStatus/);
    assert.doesNotMatch(save, /inTime:\s*row\./);
    assert.doesNotMatch(save, /outTime:\s*row\./);
    assert.match(attendanceRoute, /saveAttendance\(body\?\.rows/);
  });

  it("attendance UI has read-only times and an adjust modal with a mandatory remark", () => {
    assert.doesNotMatch(feAttendance, /type="time"/);
    assert.match(feAttendance, /AttendanceAdjustModal/);
    assert.match(feAttendance, /read-only/);
    assert.match(feAdjust, /Remark \(required\)/);
    assert.match(feAdjust, /A remark is required to adjust the attendance status/);
    assert.match(feAdjust, /Reset to auto/);
    assert.match(feTypes, /overrideStatus\?: AttendanceStatus \| null/);
  });
});

describe("policy fields are validated with legacy compatibility", () => {
  it("reads legacy month fields and emits the new period shape", () => {
    const parsed = policy.cleanPolicy({
      lateRule: { allowedLates: 3, maxLateMinutes: 30, beyondDurationAction: "half_day", period: "year" },
      leaveAllowances: [{ leaveType: "casual", paidDaysPerMonth: 2, maxDaysPerMonth: 5 }],
      shortLeave: { maxPerMonth: 4 },
    });
    assert.equal(parsed.lateRule.period, "year");
    assert.equal(parsed.lateRule.maxLateMinutes, 30);
    assert.equal(parsed.lateRule.beyondDurationAction, "half_day");
    assert.equal(parsed.leaveAllowances[0].paid, true);
    assert.equal(parsed.leaveAllowances[0].period, "month");
    assert.equal(parsed.leaveAllowances[0].paidDaysPerPeriod, 2);
    assert.equal(parsed.leaveAllowances[0].maxDaysPerPeriod, 5);
    assert.equal(parsed.shortLeave.maxPerPeriod, 4);
    assert.equal(parsed.shortLeave.period, "month");
  });

  it("unpaid leave allocates zero paid days and rejects impossible caps", () => {
    const parsed = policy.cleanPolicy({
      leaveAllowances: [{ leaveType: "unpaid", paid: false, paidDaysPerPeriod: 5, maxDaysPerPeriod: 3 }],
    });
    assert.equal(parsed.leaveAllowances[0].paidDaysPerPeriod, 0);
    assert.equal(parsed.leaveAllowances[0].paid, false);
    assert.throws(() => policy.cleanPolicy({
      leaveAllowances: [{ leaveType: "casual", paid: true, paidDaysPerPeriod: 5, maxDaysPerPeriod: 2 }],
    }), /cannot exceed/);
    assert.throws(() => policy.cleanPolicy({ lateRule: { period: "week" } }), /must be one of/);
  });
});
