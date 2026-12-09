import { describe, expect, it } from "vitest";
import {
  addDays, attendanceDateFor, isFreshTime, isOvernightShift, isValidDate, isValidTime,
  lateMinutes, minutesBetween, toMinutes, todayIst,
} from "../src/lib/time";
import { haversineM, parseQrPayload, qrPayload, validCoordinates, validateFix } from "../src/lib/geo";

describe("IST calendar helpers", () => {
  it("reads the date and clock in Asia/Kolkata", () => {
    const iso = new Date("2026-12-08T03:30:00.000Z");
    expect(todayIst(iso)).toBe("2026-12-08");
  });

  it("keeps the IST date on the previous UTC day", () => {
    expect(todayIst(new Date("2026-12-08T19:00:00.000Z"))).toBe("2026-12-09");
  });

  it("shifts dates across month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("rejects impossible dates and malformed times", () => {
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("2026-2-3")).toBe(false);
    expect(isValidDate("2026-02-28")).toBe(true);
    expect(isValidTime("09:00")).toBe(true);
    expect(isValidTime("24:00")).toBe(false);
    expect(isValidTime("9:00")).toBe(false);
  });
});

describe("shift math", () => {
  it("detects overnight shifts", () => {
    expect(isOvernightShift("22:00", "06:00")).toBe(true);
    expect(isOvernightShift("09:00", "18:00")).toBe(false);
  });

  it("keeps a night shift on its start date after midnight", () => {
    const now = new Date("2026-12-08T20:00:00.000Z");
    expect(attendanceDateFor(now, "22:00", "06:00")).toBe("2026-12-08");
    expect(attendanceDateFor(now, "09:00", "18:00")).toBe("2026-12-09");
  });

  it("wraps durations across midnight", () => {
    expect(minutesBetween("22:00", "06:00")).toBe(480);
    expect(minutesBetween("09:00", "18:00")).toBe(540);
    expect(toMinutes("18:00")).toBe(1080);
  });

  it("applies the late grace period", () => {
    expect(lateMinutes("09:10", "09:00")).toBe(0);
    expect(lateMinutes("09:11", "09:00")).toBe(1);
    expect(lateMinutes(null, "09:00")).toBe(0);
  });

  it("only accepts fresh capture times", () => {
    expect(isFreshTime(new Date().toISOString())).toBe(true);
    expect(isFreshTime(new Date(Date.now() - 30 * 60 * 1000).toISOString())).toBe(false);
    expect(isFreshTime("not-a-date")).toBe(false);
  });
});

describe("QR payloads", () => {
  const token = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmn";

  it("round-trips a signed office payload", () => {
    expect(parseQrPayload(qrPayload(token))).toBe(token);
    expect(parseQrPayload(`  ${qrPayload(token)}  `)).toBe(token);
  });

  it("rejects foreign or malformed payloads", () => {
    expect(parseQrPayload(null)).toBeNull();
    expect(parseQrPayload("https://example.com")).toBeNull();
    expect(parseQrPayload("FOSA1.short")).toBeNull();
    expect(parseQrPayload(`FOSA1.${token}!`)).toBeNull();
  });
});

describe("geofence validation", () => {
  const site = { latitude: 28.6139, longitude: 77.209, radiusM: 150, maxAccuracyM: 50 };

  it("measures distance with the haversine formula", () => {
    expect(haversineM(0, 0, 0, 1)).toBeGreaterThan(111000);
    expect(haversineM(0, 0, 0, 1)).toBeLessThan(111500);
    expect(haversineM(28.6139, 77.209, 28.6139, 77.209)).toBe(0);
  });

  it("accepts a fix inside the fence", () => {
    const fix = { latitude: 28.61395, longitude: 77.20905, accuracyM: 12, capturedAt: new Date().toISOString() };
    const result = validateFix(fix, site);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.distanceM).toBeLessThan(10);
  });

  it("refuses a poor fix, bad coordinates and a distant point", () => {
    const fix = { latitude: 28.61395, longitude: 77.20905, accuracyM: 90, capturedAt: "" };
    expect(validateFix(fix, site)).toMatchObject({ ok: false, code: "poor_accuracy" });
    expect(validateFix({ ...fix, accuracyM: 10, latitude: 200, longitude: 77 }, site)).toMatchObject({ ok: false, code: "invalid_location" });
    expect(validateFix({ ...fix, accuracyM: 10, latitude: 28.62, longitude: 77.22 }, site)).toMatchObject({ ok: false, code: "outside_radius" });
  });

  it("validates coordinate ranges", () => {
    expect(validCoordinates(28.6, 77.2)).toBe(true);
    expect(validCoordinates(-91, 0)).toBe(false);
    expect(validCoordinates(0, 181)).toBe(false);
    expect(validCoordinates("28", 77)).toBe(false);
  });
});
