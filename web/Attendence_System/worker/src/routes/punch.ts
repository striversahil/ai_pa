import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireDevice } from "../lib/auth";
import { dayView, getOpenDay, type DayRow, type PunchRow } from "../lib/attendance-service";
import { parseQrPayload, validateFix } from "../lib/geo";
import { cleanText, clientIp, jsonError, readJson, userAgent } from "../lib/http";
import { outboxStatement, sendOutbox, type AttendanceEvent } from "../lib/queue";
import { rateLimit } from "../lib/rate-limit";
import { attendanceDateFor, isFreshTime, lateMinutes, minutesBetween, nowIso, timeIst } from "../lib/time";

const app = new Hono<AppEnv>();

interface PunchBody {
  punchId?: string;
  kind?: string;
  qr?: string;
  latitude?: number;
  longitude?: number;
  accuracyM?: number;
  capturedAt?: string;
}

interface QrSite {
  qrId: string;
  siteId: string;
  siteName: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  maxAccuracyM: number;
}

function errorMessage(code: string): string {
  if (code === "poor_accuracy") return "Location accuracy is too low. Move near a window or outdoors and try again.";
  if (code === "outside_radius") return "You are outside the office geofence.";
  if (code === "invalid_location") return "The location fix was invalid.";
  return "Location could not be verified.";
}

app.post("/attendance/punch", async (c) => {
  const auth = await requireDevice(c);
  if (auth instanceof Response) return auth;
  const ip = clientIp(c);
  const limited = await rateLimit(c.env, `punch:${auth.device.id}:${ip}`, 30, 60);
  if (!limited.ok) return jsonError(c, 429, "rate_limited", "Too many attempts. Wait a moment and try again.", { retryAfterSeconds: limited.retryAfterSeconds });
  const body = await readJson<PunchBody>(c);
  const punchId = cleanText(body?.punchId, 80);
  const kind = body?.kind;
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(punchId)) return jsonError(c, 400, "bad_request", "Missing punch id.");
  if (kind !== "in" && kind !== "out") return jsonError(c, 400, "bad_request", "Choose check-in or check-out.");
  const existingPunch = await c.env.DB.prepare("SELECT * FROM AttendancePunch WHERE punchId = ?")
    .bind(punchId)
    .first<PunchRow>();
  if (existingPunch) {
    if (existingPunch.employeeId !== auth.employee.id) return jsonError(c, 409, "punch_id_conflict", "That punch id belongs to another employee.");
    const day = await c.env.DB.prepare("SELECT * FROM AttendanceDay WHERE employeeId = ? AND date = ?")
      .bind(auth.employee.id, existingPunch.date)
      .first<DayRow>();
    return c.json({ ok: true, replay: true, kind: existingPunch.kind, day: dayView(day), eventId: null });
  }
  const qrToken = parseQrPayload(body?.qr);
  if (!qrToken) return jsonError(c, 400, "bad_qr", "This is not a valid office QR code.");
  const qr = await c.env.DB.prepare(
    `SELECT q.id AS qrId, q.siteId, s.name AS siteName, s.latitude, s.longitude, s.radiusM, s.maxAccuracyM
       FROM AttendanceQr q JOIN AttendanceSite s ON s.id = q.siteId
      WHERE q.token = ? AND q.active = 1 AND s.active = 1`,
  ).bind(qrToken).first<QrSite>();
  if (!qr) return jsonError(c, 400, "qr_inactive", "This QR is no longer active. Ask HR to refresh the office QR.");
  const capturedAt = typeof body?.capturedAt === "string" ? body.capturedAt : "";
  if (!isFreshTime(capturedAt)) return jsonError(c, 400, "stale_location", "Location must be captured within the last five minutes.");
  const latitude = Number(body?.latitude);
  const longitude = Number(body?.longitude);
  const accuracyM = Number(body?.accuracyM);
  const fix = validateFix({ latitude, longitude, accuracyM, capturedAt }, qr);
  if (!fix.ok) return jsonError(c, 400, fix.code, errorMessage(fix.code), fix.distanceM === undefined ? undefined : { distanceM: Math.round(fix.distanceM) });
  const now = new Date();
  const nowIsoValue = now.toISOString();
  const atTime = timeIst(now);
  const today = attendanceDateFor(now, auth.employee.shiftStart, auth.employee.shiftEnd);
  const todayRow = await c.env.DB.prepare("SELECT * FROM AttendanceDay WHERE employeeId = ? AND date = ?")
    .bind(auth.employee.id, today)
    .first<DayRow>();
  const openRow = await getOpenDay(c.env.DB, auth.employee.id, today);
  let date = today;
  let inTime: string | null;
  let outTime: string | null;
  let status: string;
  let dayId: string;
  if (kind === "in") {
    if (todayRow?.inTime) return jsonError(c, 409, "already_checked_in", "You have already checked in today.", { day: dayView(todayRow) });
    if (todayRow?.outTime) return jsonError(c, 409, "already_checked_out", "You have already completed attendance today.", { day: dayView(todayRow) });
    if (openRow) return jsonError(c, 409, "open_checkout_required", "Check out from your previous open day first.", { day: dayView(openRow) });
    inTime = atTime;
    outTime = todayRow?.outTime ?? null;
    status = todayRow?.status === "half_day" ? "half_day" : lateMinutes(atTime, auth.employee.shiftStart) > 0 ? "late" : "present";
    dayId = todayRow?.id ?? crypto.randomUUID();
  } else {
    if (!openRow) return jsonError(c, 409, "check_in_first", "Check in before checking out.");
    date = openRow.date;
    inTime = openRow.inTime;
    outTime = atTime;
    status = openRow.status || "present";
    dayId = openRow.id;
  }
  const workedMinutes = inTime && outTime ? minutesBetween(inTime, outTime) : 0;
  const eventId = crypto.randomUUID();
  const event: AttendanceEvent = {
    eventId,
    type: "attendance.punch",
    source: "attendance-system",
    version: 1,
    occurredAt: nowIsoValue,
    employee: { id: auth.employee.id, name: auth.employee.name, employeeCode: auth.employee.employeeCode, department: auth.employee.department },
    attendance: { date, kind, punchId, atTime, inTime, outTime, status, workedMinutes },
    location: {
      latitude,
      longitude,
      accuracyM: Math.round(accuracyM * 10) / 10,
      distanceM: Math.round(fix.distanceM * 10) / 10,
      siteId: qr.siteId,
      siteName: qr.siteName,
    },
    device: { id: auth.device.id, label: auth.device.label },
    actor: "employee",
    request: { ip, userAgent: userAgent(c) },
  };
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO AttendancePunch (id, employeeId, date, kind, punchId, atTime, at, latitude, longitude, accuracyM, distanceM, siteId, siteName, qrId, deviceId, ip, userAgent, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), auth.employee.id, date, kind, punchId, atTime, nowIsoValue, latitude, longitude, accuracyM, fix.distanceM, qr.siteId, qr.siteName, qr.qrId, auth.device.id, ip, userAgent(c), nowIsoValue),
  ];
  if (kind === "in") {
    statements.push(c.env.DB.prepare(
      `INSERT INTO AttendanceDay (id, employeeId, date, inTime, outTime, status, notes, createdBy, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 'employee', 'employee', ?, ?)
       ON CONFLICT(employeeId, date) DO UPDATE SET
         inTime = COALESCE(AttendanceDay.inTime, excluded.inTime),
         outTime = COALESCE(AttendanceDay.outTime, excluded.outTime),
         status = CASE WHEN AttendanceDay.status = 'half_day' THEN AttendanceDay.status ELSE excluded.status END,
         updatedBy = 'employee', updatedAt = excluded.updatedAt
       WHERE AttendanceDay.inTime IS NULL`,
    ).bind(dayId, auth.employee.id, date, inTime, outTime, status, nowIsoValue, nowIsoValue));
  } else {
    statements.push(c.env.DB.prepare(
      `INSERT INTO AttendanceDay (id, employeeId, date, inTime, outTime, status, notes, createdBy, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 'employee', 'employee', ?, ?)
       ON CONFLICT(employeeId, date) DO UPDATE SET
         outTime = excluded.outTime, updatedBy = 'employee', updatedAt = excluded.updatedAt
       WHERE AttendanceDay.inTime IS NOT NULL AND AttendanceDay.outTime IS NULL`,
    ).bind(dayId, auth.employee.id, date, inTime, outTime, status, nowIsoValue, nowIsoValue));
  }
  statements.push(outboxStatement(c.env.DB, event));
  try {
    await c.env.DB.batch(statements);
  } catch {
    const replay = await c.env.DB.prepare("SELECT * FROM AttendancePunch WHERE punchId = ?")
      .bind(punchId)
      .first<PunchRow>();
    if (replay) {
      const day = await c.env.DB.prepare("SELECT * FROM AttendanceDay WHERE employeeId = ? AND date = ?")
        .bind(auth.employee.id, replay.date)
        .first<DayRow>();
      return c.json({ ok: true, replay: true, kind: replay.kind, day: dayView(day), eventId: null });
    }
    const day = await c.env.DB.prepare("SELECT * FROM AttendanceDay WHERE employeeId = ? AND date = ?")
      .bind(auth.employee.id, date)
      .first<DayRow>();
    return jsonError(c, 409, kind === "in" ? "already_checked_in" : "already_checked_out", "Attendance was already recorded.", { day: dayView(day) });
  }
  c.executionCtx.waitUntil(sendOutbox(c.env, eventId));
  return c.json({
    ok: true,
    kind,
    eventId,
    distanceM: Math.round(fix.distanceM * 10) / 10,
    accuracyM: Math.round(accuracyM * 10) / 10,
    day: dayView({ id: dayId, employeeId: auth.employee.id, date, inTime, outTime, status, notes: null, updatedBy: "employee", updatedAt: nowIsoValue }),
  });
});

export default app;
