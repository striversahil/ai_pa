import type { Env } from "../env";
import { minutesBetween, addDays, attendanceDateFor, istParts } from "./time";

export interface SiteRow {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  maxAccuracyM: number;
  active: number;
  createdAt: string;
  updatedAt: string;
}

export interface QrRow {
  id: string;
  siteId: string;
  token: string;
  active: number;
  createdAt: string;
}

export interface DayRow {
  id: string;
  employeeId: string;
  date: string;
  inTime: string | null;
  outTime: string | null;
  status: string;
  notes: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface PunchRow {
  id: string;
  employeeId: string;
  date: string;
  kind: string;
  atTime: string;
  at: string;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  distanceM: number | null;
  siteName: string | null;
  deviceId: string | null;
}

export interface EmployeeRow {
  id: string;
  name: string;
  employeeCode: string | null;
  designation: string | null;
  department: string | null;
  email: string | null;
  shiftStart: string;
  shiftEnd: string;
  active: number;
}

export async function getActiveSite(db: D1Database): Promise<SiteRow | null> {
  return db.prepare("SELECT * FROM AttendanceSite WHERE active = 1 ORDER BY updatedAt DESC LIMIT 1").first<SiteRow>();
}

export async function getActiveQr(db: D1Database, siteId: string): Promise<QrRow | null> {
  return db.prepare("SELECT * FROM AttendanceQr WHERE siteId = ? AND active = 1 ORDER BY createdAt DESC LIMIT 1").bind(siteId).first<QrRow>();
}

export function publicSite(site: SiteRow | null) {
  if (!site) return null;
  return { id: site.id, name: site.name, radiusM: site.radiusM, maxAccuracyM: site.maxAccuracyM };
}

export function dayView(day: DayRow | null) {
  if (!day) return null;
  return {
    id: day.id,
    date: day.date,
    inTime: day.inTime,
    outTime: day.outTime,
    status: day.status,
    notes: day.notes,
    workedMinutes: day.inTime && day.outTime ? minutesBetween(day.inTime, day.outTime) : 0,
    updatedBy: day.updatedBy,
    updatedAt: day.updatedAt,
  };
}

export function punchView(p: PunchRow) {
  return {
    id: p.id,
    kind: p.kind,
    date: p.date,
    atTime: p.atTime,
    at: p.at,
    latitude: p.latitude,
    longitude: p.longitude,
    accuracyM: p.accuracyM,
    distanceM: p.distanceM,
    siteName: p.siteName,
    deviceId: p.deviceId,
  };
}

export async function getOpenDay(db: D1Database, employeeId: string, today: string): Promise<DayRow | null> {
  return db.prepare(
    "SELECT * FROM AttendanceDay WHERE employeeId = ? AND inTime IS NOT NULL AND outTime IS NULL AND date >= ? AND date <= ? ORDER BY date DESC LIMIT 1",
  )
    .bind(employeeId, addDays(today, -3), today)
    .first<DayRow>();
}

export async function getHistory(db: D1Database, employeeId: string, today: string, days = 30) {
  const from = addDays(today, -(days - 1));
  const daysResult = await db.prepare(
    "SELECT * FROM AttendanceDay WHERE employeeId = ? AND date >= ? AND date <= ? ORDER BY date DESC",
  )
    .bind(employeeId, from, today)
    .all<DayRow>();
  const punchesResult = await db.prepare(
    "SELECT * FROM AttendancePunch WHERE employeeId = ? AND date >= ? AND date <= ? ORDER BY at ASC",
  )
    .bind(employeeId, from, today)
    .all<PunchRow>();
  const punchesByDate = new Map<string, PunchRow[]>();
  for (const punch of punchesResult.results ?? []) {
    const list = punchesByDate.get(punch.date) ?? [];
    list.push(punch);
    punchesByDate.set(punch.date, list);
  }
  return (daysResult.results ?? []).map((day) => ({
    ...dayView(day),
    punches: (punchesByDate.get(day.date) ?? []).map(punchView),
  }));
}

export async function getMePayload(env: Env, employee: EmployeeRow, device: { id: string; label: string | null; createdAt: string; lastSeenAt: string | null }) {
  const now = new Date();
  const today = attendanceDateFor(now, employee.shiftStart, employee.shiftEnd);
  const site = await getActiveSite(env.DB);
  const qr = site ? await getActiveQr(env.DB, site.id) : null;
  const todayRow = await env.DB.prepare("SELECT * FROM AttendanceDay WHERE employeeId = ? AND date = ?")
    .bind(employee.id, today)
    .first<DayRow>();
  const openRow = await getOpenDay(env.DB, employee.id, today);
  const history = await getHistory(env.DB, employee.id, today);
  const nextKind = openRow ? "out" : todayRow?.inTime && !todayRow.outTime ? "out" : todayRow?.outTime ? null : "in";
  const blocked = !site ? "no_site" : !qr ? "no_qr" : null;
  return {
    employee: {
      id: employee.id,
      name: employee.name,
      employeeCode: employee.employeeCode,
      designation: employee.designation,
      department: employee.department,
      shiftStart: employee.shiftStart,
      shiftEnd: employee.shiftEnd,
    },
    device,
    site: publicSite(site),
    qrActive: Boolean(qr),
    blocked,
    nextKind,
    canPunch: !blocked && nextKind !== null,
    today,
    todayAttendance: dayView(todayRow),
    openDay: openRow && openRow.date !== today ? dayView(openRow) : null,
    history,
    serverTime: now.toISOString(),
    serverClock: istParts(now).time,
  };
}
