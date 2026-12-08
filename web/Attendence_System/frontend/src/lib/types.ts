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
  createdAt?: string;
  lastSeenAt?: string | null;
  revokedAt?: string | null;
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
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  distanceM: number | null;
  siteName: string | null;
  deviceId: string | null;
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
  serverTime: string;
  serverClock: string;
}

export interface PairResponse {
  token: string;
  device: { id: string; label: string; pairedAt: string };
  employee: EmployeeInfo;
}

export interface HrEmployee {
  id: string;
  name: string;
  employeeCode: string | null;
  designation: string | null;
  department: string | null;
  email: string | null;
  shiftStart: string;
  shiftEnd: string;
  active: number;
  activeDevices?: number;
  todayStatus?: string | null;
  todayIn?: string | null;
  todayOut?: string | null;
}

export interface HrAttendanceRow {
  employee: HrEmployee;
  attendance: AttendanceDay | null;
  punches: PunchInfo[];
  activeDevices: number;
  deviceLastSeenAt: string | null;
}

export interface HrAttendanceSummary {
  total: number;
  present: number;
  late: number;
  absent: number;
  unmarked: number;
  pairedDevices: number;
}

export interface HrAttendanceResponse {
  date: string;
  rows: HrAttendanceRow[];
  summary: HrAttendanceSummary;
  site: SiteSummary | null;
  qrActive: boolean;
}

export interface QrInfo {
  id: string;
  payload: string;
  createdAt: string;
}

export interface SiteDetail {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  maxAccuracyM: number;
  active: number;
  updatedAt: string;
  qr: QrInfo | null;
}

export interface HrSiteResponse {
  site: SiteDetail | null;
  summary: SiteSummary | null;
  qrActive: boolean;
}

export interface HrDevice {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string | null;
  department: string | null;
  label: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
}

export interface QueueEvent {
  id: string;
  type: string;
  employeeId: string | null;
  employeeName: string | null;
  payloadJson: string;
  payload: Record<string, unknown> | null;
  receivedAt: string;
  ignored: number;
}

export interface QueueResponse {
  events: QueueEvent[];
  pending: number;
}

export interface PairingCodeResponse {
  code: string;
  expiresAt: string;
  employee: { id: string; name: string; employeeCode: string | null; department: string | null };
}

export interface PunchResponse {
  ok: true;
  kind: "in" | "out";
  replay?: boolean;
  eventId: string | null;
  distanceM?: number;
  accuracyM?: number;
  day: AttendanceDay | null;
}
