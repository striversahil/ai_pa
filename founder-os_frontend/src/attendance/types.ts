// attendance/types.ts — payloads of the HR attendance scanner.
//
// The HR dashboard owns the office QR + pairing codes; the employee's PHONE
// (the same app, device mode) holds a device token and punches. Nothing here
// is a second attendance record: the times stay HumanResourcesAttendance.

export interface AttendanceSite {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  /** Metres from the pin an employee may punch from. */
  radiusM: number;
  /** Worst GPS accuracy still accepted (a padded fix proves nothing). */
  maxAccuracyM: number;
}

export interface OfficeQr {
  id: string;
  token: string;
  /** What the printed QR encodes: `FOSA1.<token>`. */
  payload: string;
  createdAt: string | null;
}

export interface AttendanceMemberLite {
  id: string;
  name: string;
  employeeCode: string | null;
  designation: string | null;
  department: string | null;
}

export interface PairingCode {
  id: string;
  memberId: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
  member: AttendanceMemberLite | null;
}

export interface NewPairingCode extends PairingCode {
  /** Shown once, right after it is generated. */
  code: string;
}

export interface AttendanceDeviceRow {
  id: string;
  memberId: string;
  label: string | null;
  platform: string | null;
  pairedBy: string | null;
  createdAt: string | null;
  lastSeenAt: string | null;
  online: boolean;
  member: AttendanceMemberLite | null;
}

import type { PunchEvidence } from "@/hr/types";

export type { PunchEvidence };

export interface PunchPair { in: PunchEvidence | null; out: PunchEvidence | null }

export interface PunchLogRow extends PunchEvidence {
  memberId: string;
  date: string;
}

// ── Employee phone (device mode) ───────────────────────────────────────────

export interface DeviceDay {
  date: string;
  nowIst: string;
  shift: { name: string; startTime: string; endTime: string; graceMinutes: number } | null;
  inTime: string | null;
  outTime: string | null;
  status: string | null;
  lateMinutes: number | null;
  punchedIn: boolean;
  punchedOut: boolean;
  punches: PunchPair;
}

export interface DeviceMe {
  member: AttendanceMemberLite;
  deviceId: string;
  devices: number;
  today: DeviceDay;
}

export interface PairResult {
  token: string;
  device: { id: string; label: string | null; createdAt: string };
  member: AttendanceMemberLite;
}

export interface PunchResult {
  replay: boolean;
  kind: "in" | "out";
  time: string | null;
  distanceM: number;
  accuracyM: number;
  day: { date: string; inTime: string | null; outTime: string | null; status: string; lateMinutes: number | null };
}
