// attendance/punch.ts — pure rules the phone applies BEFORE sending a punch.
//
// mirror: founder-os_backend/src/automations/human-resources/attendance-punch.ts
// (same names + semantics; the server re-checks everything — this only saves a
// round trip and gives the employee a clear reason on the spot). Guard
// `hr-attendance-device` compares both files.

export const ATTENDANCE_QR_PREFIX = "FOSA1.";

export interface SitePoint { latitude: number; longitude: number; radiusM: number; maxAccuracyM: number }
export interface GeoFix { latitude: number; longitude: number; accuracyM: number; capturedAt: string }
export type FixVerdict = { ok: true; distanceM: number } | { ok: false; code: string; distanceM?: number };

export function qrPayload(token: string): string {
  return `${ATTENDANCE_QR_PREFIX}${token}`;
}

export function parseQrPayload(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value.startsWith(ATTENDANCE_QR_PREFIX)) return null;
  const token = value.slice(ATTENDANCE_QR_PREFIX.length);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  return token;
}

export function validCoordinates(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === "number" && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
    typeof longitude === "number" && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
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

export function isFreshCapture(iso: unknown, maxAgeMs = 5 * 60 * 1000, now = Date.now()): boolean {
  if (typeof iso !== "string") return false;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return false;
  return Math.abs(now - at) <= maxAgeMs;
}

export function validateFix(fix: GeoFix, site: SitePoint): FixVerdict {
  if (!validCoordinates(fix.latitude, fix.longitude)) return { ok: false, code: "invalid_location" };
  if (!Number.isFinite(fix.accuracyM) || fix.accuracyM <= 0) return { ok: false, code: "poor_accuracy" };
  if (fix.accuracyM > site.maxAccuracyM) return { ok: false, code: "poor_accuracy" };
  const distanceM = haversineM(fix.latitude, fix.longitude, site.latitude, site.longitude);
  if (distanceM > site.radiusM) return { ok: false, code: "outside_radius", distanceM };
  return { ok: true, distanceM };
}

export const PUNCH_MESSAGE: Record<string, string> = {
  invalid_location: "The location fix was invalid. Turn on GPS and try again.",
  poor_accuracy: "Location accuracy is too low. Move near a window or outdoors and try again.",
  outside_radius: "You are outside the office geofence.",
  stale_location: "Location must be captured within the last five minutes.",
  bad_qr: "This is not a valid office QR code.",
  qr_inactive: "This QR is no longer active. Ask HR to refresh the office QR.",
  already_checked_in: "You have already checked in today.",
  not_checked_in: "Check in first — there is no check-in to close.",
  already_checked_out: "You have already checked out today.",
  no_site: "HR has not set the office location yet.",
};

export function punchMessage(code: string): string {
  return PUNCH_MESSAGE[code] ?? "Attendance could not be verified.";
}

export function addDaysIst(dateStr: string, delta: number): string {
  const [y, m, d] = String(dateStr).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

/** Punch id the phone generates once per attempt (server dedupes on it). */
export function newPunchId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}
