// types.ts — the employee app view model plus the raw payloads of the live
// Founder OS attendance device API (founder-os_backend/src/worker/routes/attendance.ts).

export type AttendanceStatus = "present" | "late" | "absent" | "half_day" | "leave";
export type NextKind = "in" | "out" | null;

export interface EmployeeInfo {
  id: string;
  name: string;
  employeeCode: string | null;
  designation: string | null;
  department: string | null;
  shiftStart: string;
  shiftEnd: string;
}

export interface DeviceInfo {
  id: string;
  label: string | null;
  pairedAt?: string;
}

export interface AttendanceDay {
  id: string;
  date: string;
  inTime: string | null;
  outTime: string | null;
  status: AttendanceStatus;
  notes: string | null;
  workedMinutes: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface PunchInfo {
  id: string;
  kind: "in" | "out";
  date: string;
  atTime: string;
  at: string;
  accuracyM: number | null;
  distanceM: number | null;
}

export interface HistoryDay extends AttendanceDay {
  punches: PunchInfo[];
}

export interface SiteSummary {
  id: string;
  name: string;
  radiusM: number;
  maxAccuracyM: number;
}

/** Everything the screens render, built by mapping.ts from one /me call. */
export interface MeResponse {
  employee: EmployeeInfo;
  device: DeviceInfo;
  site: SiteSummary | null;
  qrActive: boolean;
  blocked: "no_site" | "no_qr" | null;
  nextKind: NextKind;
  canPunch: boolean;
  today: string;
  todayAttendance: AttendanceDay | null;
  openDay: AttendanceDay | null;
  history: HistoryDay[];
}

export interface PairResponse {
  token: string;
  device: { id: string; label: string | null; pairedAt: string };
  employee: EmployeeInfo;
}

export interface PunchResponse {
  ok: true;
  kind: "in" | "out";
  replay: boolean;
  distanceM: number;
  accuracyM: number;
  day: AttendanceDay | null;
}

// ── raw payloads of GET /api/attendance/me, POST /pair, POST /punch ──────────

export interface DeviceMember {
  id: string;
  name: string;
  employeeCode: string | null;
  designation: string | null;
  department: string | null;
}

export interface DeviceShift {
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
}

export interface DevicePunch {
  id: string;
  kind: "in" | "out";
  date: string;
  accuracyM: number;
  distanceM: number;
  capturedAt: string;
}

export interface DeviceToday {
  date: string;
  nowIst: string;
  shift: DeviceShift | null;
  inTime: string | null;
  outTime: string | null;
  status: string | null;
  lateMinutes: number;
  punchedIn: boolean;
  punchedOut: boolean;
  punches: { in: DevicePunch | null; out: DevicePunch | null };
}

export interface DeviceHistoryDay {
  id: string;
  date: string;
  inTime: string | null;
  outTime: string | null;
  status: string;
  notes: string | null;
  workedMinutes: number;
  updatedBy: string | null;
  updatedAt: string;
  punches: DevicePunch[];
}

export interface DeviceMePayload {
  member: DeviceMember;
  deviceId: string;
  devices: number;
  site: SiteSummary | null;
  qrActive: boolean;
  history: DeviceHistoryDay[];
  today: DeviceToday;
}

export interface DevicePairPayload {
  token: string;
  device: { id: string; label: string | null; createdAt: string };
  member: DeviceMember;
}

export interface DevicePunchPayload {
  replay: boolean;
  kind: "in" | "out";
  time: string | null;
  distanceM: number;
  accuracyM: number;
  day: { date: string; inTime: string | null; outTime: string | null; status: string; lateMinutes: number } | null;
}
