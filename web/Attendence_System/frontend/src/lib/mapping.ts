// mapping.ts — the live device payloads in, the screens' view model out.
//
// The Founder OS worker returns { member, deviceId, site, qrActive, history,
// today:{ shift, inTime, outTime, punchedIn, punchedOut, ... } }. The screens
// were written against the richer pair/home shape, so this module is the ONE
// place the two meet; every component keeps rendering what it always did.
import type {
  AttendanceDay, AttendanceStatus, DeviceHistoryDay, DeviceMePayload, DevicePairPayload,
  DevicePunch, DevicePunchPayload, HistoryDay, MeResponse, PairResponse, PunchInfo, PunchResponse,
} from "./types";

export interface StoredDeviceHint {
  label?: string | null;
  pairedAt?: string | null;
}

function timeOfDay(iso: string): string {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(value);
}

function minutesBetween(start: string | null, end: string | null): number {
  const parse = (value: string | null) => {
    const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? ""));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  };
  const from = parse(start);
  const to = parse(end);
  if (from === null || to === null || to < from) return 0;
  return to - from;
}

function toPunchInfo(punch: DevicePunch): PunchInfo {
  return {
    id: punch.id,
    kind: punch.kind,
    date: punch.date,
    atTime: timeOfDay(punch.capturedAt),
    at: punch.capturedAt,
    accuracyM: Number.isFinite(punch.accuracyM) ? punch.accuracyM : null,
    distanceM: Number.isFinite(punch.distanceM) ? punch.distanceM : null,
  };
}

function toHistoryDay(day: DeviceHistoryDay): HistoryDay {
  return {
    id: day.id,
    date: day.date,
    inTime: day.inTime,
    outTime: day.outTime,
    status: (day.status as AttendanceStatus) || "present",
    notes: day.notes ?? null,
    workedMinutes: Number(day.workedMinutes) || minutesBetween(day.inTime, day.outTime),
    updatedBy: day.updatedBy ?? null,
    updatedAt: day.updatedAt,
    punches: (day.punches ?? []).map(toPunchInfo),
  };
}

export function toMe(raw: DeviceMePayload, stored: StoredDeviceHint = {}): MeResponse {
  const today = raw.today;
  const site = raw.site ?? null;
  const qrActive = Boolean(raw.qrActive);
  const day: AttendanceDay | null = today.inTime || today.punchedIn
    ? {
      id: today.date,
      date: today.date,
      inTime: today.inTime,
      outTime: today.outTime,
      status: (today.status as AttendanceStatus) || "present",
      notes: null,
      workedMinutes: minutesBetween(today.inTime, today.outTime),
      updatedBy: null,
      updatedAt: today.nowIst,
    }
    : null;
  const completed = Boolean(today.punchedIn && today.punchedOut);
  const nextKind = completed ? null : today.punchedIn ? "out" : "in";
  return {
    employee: {
      id: raw.member.id,
      name: raw.member.name,
      employeeCode: raw.member.employeeCode,
      designation: raw.member.designation,
      department: raw.member.department,
      shiftStart: today.shift?.startTime ?? "",
      shiftEnd: today.shift?.endTime ?? "",
    },
    device: { id: raw.deviceId, label: stored.label ?? null, pairedAt: stored.pairedAt ?? undefined },
    site,
    qrActive,
    blocked: !site ? "no_site" : !qrActive ? "no_qr" : null,
    nextKind,
    canPunch: Boolean(site) && qrActive && !completed,
    today: today.date,
    todayAttendance: day,
    openDay: today.punchedIn && !today.punchedOut ? day : null,
    history: (raw.history ?? []).map(toHistoryDay),
  };
}

export function toPair(raw: DevicePairPayload): PairResponse {
  return {
    token: raw.token,
    device: { id: raw.device.id, label: raw.device.label ?? null, pairedAt: raw.device.createdAt },
    employee: {
      id: raw.member.id,
      name: raw.member.name,
      employeeCode: raw.member.employeeCode,
      designation: raw.member.designation,
      department: raw.member.department,
      shiftStart: "",
      shiftEnd: "",
    },
  };
}

export function toPunch(raw: DevicePunchPayload): PunchResponse {
  const day = raw.day
    ? {
      id: raw.day.date,
      date: raw.day.date,
      inTime: raw.day.inTime,
      outTime: raw.day.outTime,
      status: (raw.day.status as AttendanceStatus) || "present",
      notes: null,
      workedMinutes: minutesBetween(raw.day.inTime, raw.day.outTime),
      updatedBy: null,
      updatedAt: raw.day.date,
    }
    : null;
  return {
    ok: true,
    kind: raw.kind,
    replay: Boolean(raw.replay),
    distanceM: Number(raw.distanceM) || 0,
    accuracyM: Number(raw.accuracyM) || 0,
    day,
  };
}
