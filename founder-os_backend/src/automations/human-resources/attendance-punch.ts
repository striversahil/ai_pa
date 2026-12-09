// attendance-punch.ts — pure attendance-scanner logic (no DB import, so the
// guard suite bundles it directly).
//
// A punch is only recorded when BOTH proofs hold: the office QR scanned at
// the office (FOSA1.<token>) AND a fresh, high-accuracy GPS fix inside the
// site geofence. Evidence never destroys HR's own record: `punchMerge` only
// ever fills a blank time.
import { shiftWindow, timeMinutes } from './shifts-parse';

export const ATTENDANCE_QR_PREFIX = 'FOSA1.';

export interface SitePoint {
  latitude: number;
  longitude: number;
  radiusM: number;
  maxAccuracyM: number;
}

export interface GeoFix {
  latitude: number;
  longitude: number;
  accuracyM: number;
  capturedAt: string;
}

export function qrPayload(token: string): string {
  return `${ATTENDANCE_QR_PREFIX}${token}`;
}

export function parseQrPayload(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value.startsWith(ATTENDANCE_QR_PREFIX)) return null;
  const token = value.slice(ATTENDANCE_QR_PREFIX.length);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  return token;
}

export function validCoordinates(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === 'number' && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
    typeof longitude === 'number' && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
  );
}

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const earthRadius = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Freshness of the device's GPS capture (default 5 minutes). */
export function isFreshCapture(iso: unknown, maxAgeMs = 5 * 60 * 1000, now = Date.now()): boolean {
  if (typeof iso !== 'string') return false;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return false;
  return Math.abs(now - at) <= maxAgeMs;
}

export type FixVerdict = { ok: true; distanceM: number } | { ok: false; code: string; distanceM?: number };

/** Accuracy floor first (a padded fix proves nothing), then the geofence. */
export function validateFix(fix: GeoFix, site: SitePoint): FixVerdict {
  if (!validCoordinates(fix.latitude, fix.longitude)) return { ok: false, code: 'invalid_location' };
  if (!Number.isFinite(fix.accuracyM) || fix.accuracyM <= 0) return { ok: false, code: 'poor_accuracy' };
  if (fix.accuracyM > site.maxAccuracyM) return { ok: false, code: 'poor_accuracy' };
  const distanceM = haversineM(fix.latitude, fix.longitude, site.latitude, site.longitude);
  if (distanceM > site.radiusM) return { ok: false, code: 'outside_radius', distanceM };
  return { ok: true, distanceM };
}

export const PUNCH_MESSAGE: Record<string, string> = {
  invalid_location: 'The location fix was invalid. Turn on GPS and try again.',
  poor_accuracy: 'Location accuracy is too low. Move near a window or outdoors and try again.',
  outside_radius: 'You are outside the office geofence.',
  stale_location: 'Location must be captured within the last five minutes.',
  bad_qr: 'This is not a valid office QR code.',
  qr_inactive: 'This QR is no longer active. Ask HR to refresh the office QR.',
  already_checked_in: 'You have already checked in today.',
  not_checked_in: 'Check in first — there is no check-in to close.',
  already_checked_out: 'You have already checked out today.',
  no_site: 'HR has not set the office location yet.',
};

export function punchMessage(code: string): string {
  return PUNCH_MESSAGE[code] ?? 'Attendance could not be verified.';
}

export type PunchKind = 'in' | 'out';
export type PunchDecision = 'in' | 'out' | 'replay_mine' | 'reject';

/**
 * What the punch means for the day. A same-day repeat of the same kind is a
 * replay (`replay_mine`) — the stored punch is returned, never a new row.
 */
export function punchDecision(input: { kind: PunchKind; hasIn: boolean; hasOut: boolean }): PunchDecision {
  if (input.kind === 'in') {
    if (input.hasOut) return 'replay_mine';
    return input.hasIn ? 'reject' : 'in';
  }
  if (input.hasOut) return 'replay_mine';
  return input.hasIn ? 'out' : 'reject';
}

export interface PunchFill { inTime?: string; outTime?: string; status?: 'present' }

/**
 * THE never-clear rule. A punch fills a blank time and flips an unset/absent
 * status to 'present'; a time HR typed by hand always wins. Nothing is ever
 * deleted or blanked.
 */
export function punchMerge(
  existing: { inTime?: string | null; outTime?: string | null; status?: string | null } | null | undefined,
  punch: { kind: PunchKind; time: string },
): PunchFill {
  const row = existing ?? {};
  const fill: PunchFill = {};
  if (punch.kind === 'in' && !String(row.inTime ?? '').trim()) fill.inTime = punch.time;
  if (punch.kind === 'out' && !String(row.outTime ?? '').trim()) fill.outTime = punch.time;
  const status = String(row.status ?? '').trim();
  if (!status || status === 'absent') fill.status = 'present';
  return fill;
}

/** True when nothing would change — the punch is recorded but the record stays. */
export function punchFillEmpty(fill: PunchFill): boolean {
  return fill.inTime === undefined && fill.outTime === undefined && fill.status === undefined;
}

/** IST date a punch belongs to; a shift that ends after midnight keeps the
 *  early-morning check-out on the previous day.
 *  mirror: founder-os_frontend/src/attendance/punch.ts#attendanceDateFor */
export function attendanceDateFor(ist: { date: string; minutes: number }, shift: any): string {
  const window = shiftWindow(shift);
  if (!window || !window.overnight) return ist.date;
  if (ist.minutes < window.end - 1440) return addDaysIst(ist.date, -1);
  return ist.date;
}

export function addDaysIst(dateStr: string, delta: number): string {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

/** Minutes past shift start + grace for a punched check-in (null = no shift). */
export function lateFromPunch(inTime: unknown, shift: any): number | null {
  const window = shiftWindow(shift);
  const at = timeMinutes(inTime);
  if (!window || at === null) return null;
  const minute = window.overnight && at < window.start ? at + 1440 : at;
  const late = minute - (window.start + Math.max(0, Number(shift?.graceMinutes ?? 0)));
  return late > 0 ? late : 0;
}
