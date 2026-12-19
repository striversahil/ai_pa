import { describe, expect, it } from "vitest";
import { scheduleKindInfo, SCHEDULE_KINDS } from "../src/lib/scheduler/kinds";
import { extractInlineSchedule, stripInlineScheduleFields } from "../src/lib/scheduler/service";
import {
  assertTimezone,
  firstOccurrence,
  isValidTimezone,
  nextOccurrence,
  normalizeRecurrence,
  previewNextRuns,
  zonedTimeToUtc,
} from "../src/lib/scheduler/time";
import { ScheduleError } from "../src/lib/scheduler/types";

function codeOf(fn: () => unknown): string {
  try {
    fn();
    return "NO_ERROR";
  } catch (error) {
    return error instanceof ScheduleError ? error.code : "WRONG_ERROR";
  }
}

describe("schedule kinds", () => {
  it("exposes every marketing activity and its recurrence support", () => {
    const kinds = new Set(SCHEDULE_KINDS.map((item) => item.kind));
    expect(kinds).toEqual(
      new Set([
        "whatsapp.message",
        "whatsapp.campaign.action",
        "email.campaign.action",
        "ads.status",
        "ads.hierarchy.status",
      ])
    );
    expect(scheduleKindInfo("whatsapp.message")?.supportsRecurrence).toBe(true);
    expect(scheduleKindInfo("email.campaign.action")?.supportsRecurrence).toBe(true);
    expect(scheduleKindInfo("whatsapp.campaign.action")?.supportsRecurrence).toBe(false);
    expect(scheduleKindInfo("ads.status")?.supportsRecurrence).toBe(false);
    expect(scheduleKindInfo("nope")).toBeNull();
  });

  it("gives every kind a payload example and field list", () => {
    for (const item of SCHEDULE_KINDS) {
      expect(Object.keys(item.payloadExample).length).toBeGreaterThan(0);
      expect(item.payloadFields.length).toBeGreaterThan(0);
      expect(item.description.length).toBeGreaterThan(10);
    }
  });
});

describe("recurrence normalization", () => {
  it("defaults interval and time and normalizes weekly weekdays", () => {
    const daily = normalizeRecurrence({ frequency: "DAILY" });
    expect(daily).toEqual({ frequency: "daily", interval: 1, time: "09:00" });

    const weekly = normalizeRecurrence({
      frequency: "weekly",
      interval: "2",
      time: "7:05",
      weekdays: "5,1,1,3",
    });
    expect(weekly).toEqual({
      frequency: "weekly",
      interval: 2,
      time: "07:05",
      weekdays: [1, 3, 5],
    });

    const monthly = normalizeRecurrence({ frequency: "monthly", dayOfMonth: "31", time: "23:59" });
    expect(monthly).toEqual({ frequency: "monthly", interval: 1, time: "23:59", dayOfMonth: 31 });
  });

  it("rejects invalid rules with a stable error code", () => {
    expect(codeOf(() => normalizeRecurrence(null))).toBe("INVALID_RECURRENCE");
    expect(codeOf(() => normalizeRecurrence({ frequency: "hourly" }))).toBe("INVALID_RECURRENCE");
    expect(codeOf(() => normalizeRecurrence({ frequency: "daily", time: "24:00" }))).toBe("INVALID_RECURRENCE");
    expect(codeOf(() => normalizeRecurrence({ frequency: "daily", time: "9" }))).toBe("INVALID_RECURRENCE");
    expect(codeOf(() => normalizeRecurrence({ frequency: "daily", interval: 0 }))).toBe("INVALID_RECURRENCE");
    expect(codeOf(() => normalizeRecurrence({ frequency: "weekly", weekdays: [] }))).toBe("INVALID_RECURRENCE");
    expect(codeOf(() => normalizeRecurrence({ frequency: "monthly", dayOfMonth: 32 }))).toBe("INVALID_RECURRENCE");
  });
});

describe("timezone handling", () => {
  it("validates IANA zones", () => {
    expect(isValidTimezone("UTC")).toBe(true);
    expect(isValidTimezone("Asia/Kolkata")).toBe(true);
    expect(isValidTimezone("America/New_York")).toBe(true);
    expect(isValidTimezone("Mars/Olympus")).toBe(false);
    expect(isValidTimezone("")).toBe(false);
    expect(codeOf(() => assertTimezone("Mars/Olympus"))).toBe("INVALID_TIMEZONE");
    expect(assertTimezone(null)).toBe("UTC");
  });

  it("converts a zoned wall clock to UTC across DST", () => {
    expect(zonedTimeToUtc(2026, 1, 15, 9, 0, "America/New_York").toISOString()).toBe(
      "2026-01-15T14:00:00.000Z"
    );
    expect(zonedTimeToUtc(2026, 7, 15, 9, 0, "America/New_York").toISOString()).toBe(
      "2026-07-15T13:00:00.000Z"
    );
    expect(zonedTimeToUtc(2026, 12, 19, 9, 0, "Asia/Kolkata").toISOString()).toBe(
      "2026-12-19T03:30:00.000Z"
    );
  });
});

describe("next occurrence", () => {
  it("returns the next daily run strictly after the supplied instant", () => {
    const rule = normalizeRecurrence({ frequency: "daily", time: "09:00" });
    const next = nextOccurrence(rule, "Asia/Kolkata", new Date("2026-12-19T00:00:00.000Z"));
    expect(next.toISOString()).toBe("2026-12-19T03:30:00.000Z");

    const afterRun = nextOccurrence(rule, "Asia/Kolkata", new Date("2026-12-19T03:30:00.000Z"));
    expect(afterRun.toISOString()).toBe("2026-12-20T03:30:00.000Z");
  });

  it("honours weekly weekdays and the interval", () => {
    const rule = normalizeRecurrence({
      frequency: "weekly",
      interval: 1,
      time: "10:00",
      weekdays: [1, 3],
    });
    // Saturday 2026-12-19 -> Monday 2026-12-21 10:00 IST.
    expect(nextOccurrence(rule, "Asia/Kolkata", new Date("2026-12-19T00:00:00.000Z")).toISOString()).toBe(
      "2026-12-21T04:30:00.000Z"
    );
    // Wednesday after Monday.
    expect(nextOccurrence(rule, "Asia/Kolkata", new Date("2026-12-21T05:00:00.000Z")).toISOString()).toBe(
      "2026-12-23T04:30:00.000Z"
    );

    const biweekly = normalizeRecurrence({
      frequency: "weekly",
      interval: 2,
      time: "10:00",
      weekdays: [1],
    });
    expect(nextOccurrence(biweekly, "Asia/Kolkata", new Date("2026-12-21T05:00:00.000Z")).toISOString()).toBe(
      "2027-01-04T04:30:00.000Z"
    );
  });

  it("clamps monthly runs to the last day of shorter months", () => {
    const rule = normalizeRecurrence({ frequency: "monthly", dayOfMonth: 31, time: "09:00" });
    expect(nextOccurrence(rule, "UTC", new Date("2026-01-31T10:00:00.000Z")).toISOString()).toBe(
      "2026-02-28T09:00:00.000Z"
    );
    expect(nextOccurrence(rule, "UTC", new Date("2026-02-28T10:00:00.000Z")).toISOString()).toBe(
      "2026-03-31T09:00:00.000Z"
    );
  });

  it("firstOccurrence respects a future start and previews increasing runs", () => {
    const rule = normalizeRecurrence({ frequency: "daily", time: "09:00" });
    const first = firstOccurrence(rule, "UTC", new Date("2026-12-19T08:30:00.000Z"));
    expect(first.toISOString()).toBe("2026-12-19T09:00:00.000Z");

    const preview = previewNextRuns(rule, "UTC", new Date("2026-12-19T08:30:00.000Z"), 3);
    expect(preview).toEqual([
      "2026-12-19T09:00:00.000Z",
      "2026-12-20T09:00:00.000Z",
      "2026-12-21T09:00:00.000Z",
    ]);
    expect(previewNextRuns(rule, "UTC", new Date("2026-12-19T08:30:00.000Z"), 100)).toHaveLength(20);
  });
});

describe("inline scheduling extraction", () => {
  it("detects top-level and nested schedule fields", () => {
    expect(extractInlineSchedule({ text: "hello" }).requested).toBe(false);

    const top = extractInlineSchedule({
      text: "hello",
      scheduledAt: "2026-12-20T09:00:00.000Z",
      timezone: "Asia/Kolkata",
    });
    expect(top).toMatchObject({
      requested: true,
      runAt: "2026-12-20T09:00:00.000Z",
      timezone: "Asia/Kolkata",
    });

    const nested = extractInlineSchedule({
      text: "hello",
      schedule: {
        runAt: "2026-12-20T09:00:00.000Z",
        timezone: "UTC",
        scheduleType: "recurring",
        recurrence: { frequency: "daily", time: "09:00" },
        name: "Daily hello",
      },
    });
    expect(nested).toMatchObject({
      requested: true,
      runAt: "2026-12-20T09:00:00.000Z",
      timezone: "UTC",
      scheduleType: "recurring",
      name: "Daily hello",
    });
    expect(nested.recurrence).toEqual({ frequency: "daily", time: "09:00" });

    const shorthand = extractInlineSchedule({ text: "hello", schedule: "2026-12-20T09:00:00.000Z" });
    expect(shorthand).toMatchObject({ requested: true, runAt: "2026-12-20T09:00:00.000Z" });
  });

  it("strips schedule fields before a direct send", () => {
    const body = {
      to: "+919876543210",
      text: "hello",
      scheduledAt: "2026-12-20T09:00:00.000Z",
      schedule: { runAt: "2026-12-20T09:00:00.000Z" },
      scheduleName: "Later",
      scheduleType: "once",
      timezone: "UTC",
      recurrence: { frequency: "daily" },
    };
    expect(stripInlineScheduleFields(body)).toEqual({ to: "+919876543210", text: "hello" });
    expect(body.scheduledAt).toBe("2026-12-20T09:00:00.000Z");
  });
});
