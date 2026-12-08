import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireHr } from "../lib/auth";
import { cleanText, clientIp, jsonError, readJson, userAgent } from "../lib/http";
import { isValidDate, isValidTime, lateMinutes, minutesBetween, nowIso, todayIst } from "../lib/time";
import { dayView, getActiveQr, getActiveSite, publicSite, punchView, type DayRow, type EmployeeRow, type PunchRow } from "../lib/attendance-service";
import { outboxStatement, sendOutbox, type AttendanceEvent } from "../lib/queue";

const app = new Hono<AppEnv>();
const STATUSES = new Set(["present", "late", "absent", "half_day", "leave"]);

app.get("/hr/attendance", requireHr, async (c) => {
  const requested = c.req.query("date");
  const date = isValidDate(requested) ? requested : todayIst();
  const employeesResult = await c.env.DB.prepare(
    "SELECT id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active FROM Employee WHERE active = 1 ORDER BY name COLLATE NOCASE",
  ).all<EmployeeRow>();
  const daysResult = await c.env.DB.prepare("SELECT * FROM AttendanceDay WHERE date = ?").bind(date).all<DayRow>();
  const punchesResult = await c.env.DB.prepare("SELECT * FROM AttendancePunch WHERE date = ? ORDER BY at ASC").bind(date).all<PunchRow>();
  const devicesResult = await c.env.DB.prepare(
    "SELECT employeeId, COUNT(*) AS activeDevices, MAX(lastSeenAt) AS lastSeenAt FROM Device WHERE revokedAt IS NULL GROUP BY employeeId",
  ).all<{ employeeId: string; activeDevices: number; lastSeenAt: string | null }>();
  const dayMap = new Map((daysResult.results ?? []).map((row) => [row.employeeId, row]));
  const deviceMap = new Map((devicesResult.results ?? []).map((row) => [row.employeeId, row]));
  const punchesByEmployee = new Map<string, PunchRow[]>();
  for (const punch of punchesResult.results ?? []) {
    const list = punchesByEmployee.get(punch.employeeId) ?? [];
    list.push(punch);
    punchesByEmployee.set(punch.employeeId, list);
  }
  const site = await getActiveSite(c.env.DB);
  const qr = site ? await getActiveQr(c.env.DB, site.id) : null;
  const rows = (employeesResult.results ?? []).map((employee) => {
    const day = dayMap.get(employee.id) ?? null;
    const devices = deviceMap.get(employee.id);
    return {
      employee,
      attendance: dayView(day),
      punches: (punchesByEmployee.get(employee.id) ?? []).map(punchView),
      activeDevices: devices?.activeDevices ?? 0,
      deviceLastSeenAt: devices?.lastSeenAt ?? null,
    };
  });
  const summary = {
    total: rows.length,
    present: rows.filter((row) => Boolean(row.attendance?.inTime)).length,
    late: rows.filter((row) => row.attendance?.status === "late").length,
    absent: rows.filter((row) => row.attendance?.status === "absent").length,
    unmarked: rows.filter((row) => !row.attendance).length,
    pairedDevices: rows.reduce((sum, row) => sum + row.activeDevices, 0),
  };
  return c.json({ date, rows, summary, site: publicSite(site), qrActive: Boolean(qr) });
});

interface EditRow {
  employeeId?: string;
  inTime?: string | null;
  outTime?: string | null;
  status?: string;
  notes?: string;
}

interface EditBody {
  date?: string;
  rows?: EditRow[];
}

app.put("/hr/attendance", requireHr, async (c) => {
  const body = await readJson<EditBody>(c);
  const date = body?.date;
  const rows = body?.rows;
  if (!isValidDate(date)) return jsonError(c, 400, "bad_date", "Choose a valid date.");
  if (!Array.isArray(rows) || rows.length === 0) return jsonError(c, 400, "bad_rows", "No attendance rows to save.");
  if (rows.length > 50) return jsonError(c, 400, "too_many_rows", "Save at most 50 rows at a time.");
  const employees = await c.env.DB.prepare("SELECT * FROM Employee").all<EmployeeRow>();
  const employeeMap = new Map((employees.results ?? []).map((employee) => [employee.id, employee]));
  const existing = await c.env.DB.prepare("SELECT * FROM AttendanceDay WHERE date = ?").bind(date).all<DayRow>();
  const dayMap = new Map((existing.results ?? []).map((row) => [row.employeeId, row]));
  const statements: D1PreparedStatement[] = [];
  const events: AttendanceEvent[] = [];
  const now = nowIso();
  const ip = clientIp(c);
  const ua = userAgent(c);
  for (const row of rows) {
    const employee = row.employeeId ? employeeMap.get(row.employeeId) : null;
    if (!employee) return jsonError(c, 400, "bad_employee", "One of the selected employees no longer exists.");
    const inTime = row.inTime ? (isValidTime(row.inTime) ? row.inTime : null) : null;
    const outTime = row.outTime ? (isValidTime(row.outTime) ? row.outTime : null) : null;
    if (row.inTime && !inTime) return jsonError(c, 400, "bad_time", "Check-in time must be HH:MM.");
    if (row.outTime && !outTime) return jsonError(c, 400, "bad_time", "Check-out time must be HH:MM.");
    const status = row.status && STATUSES.has(row.status)
      ? row.status
      : inTime ? (lateMinutes(inTime, employee.shiftStart) > 0 ? "late" : "present") : "absent";
    const notes = cleanText(row.notes, 300) || null;
    const before = dayMap.get(employee.id) ?? null;
    if (before && before.inTime === inTime && before.outTime === outTime && before.status === status && before.notes === notes) continue;
    const after = { date, inTime, outTime, status, notes };
    statements.push(c.env.DB.prepare(
      `INSERT INTO AttendanceDay (id, employeeId, date, inTime, outTime, status, notes, createdBy, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'HR', 'HR', ?, ?)
       ON CONFLICT(employeeId, date) DO UPDATE SET
         inTime = excluded.inTime, outTime = excluded.outTime, status = excluded.status,
         notes = excluded.notes, updatedBy = 'HR', updatedAt = excluded.updatedAt`,
    ).bind(before?.id ?? crypto.randomUUID(), employee.id, date, inTime, outTime, status, notes, now, now));
    const eventId = crypto.randomUUID();
    const event: AttendanceEvent = {
      eventId,
      type: "attendance.hr-edit",
      source: "attendance-system",
      version: 1,
      occurredAt: now,
      employee: { id: employee.id, name: employee.name, employeeCode: employee.employeeCode, department: employee.department },
      attendance: { ...after, workedMinutes: inTime && outTime ? minutesBetween(inTime, outTime) : 0 },
      actor: "hr",
      changes: { before: dayView(before), after },
      request: { ip, userAgent: ua },
    };
    statements.push(outboxStatement(c.env.DB, event));
    events.push(event);
  }
  if (statements.length === 0) return c.json({ ok: true, updated: 0, eventIds: [] });
  await c.env.DB.batch(statements);
  c.executionCtx.waitUntil(Promise.all(events.map((event) => sendOutbox(c.env, event.eventId))));
  return c.json({ ok: true, updated: events.length, eventIds: events.map((event) => event.eventId) });
});

export default app;