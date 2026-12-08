export const QR_PREFIX = "FOSA1.";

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
  return `${QR_PREFIX}${token}`;
}

export function parseQrPayload(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value.startsWith(QR_PREFIX)) return null;
  const token = value.slice(QR_PREFIX.length);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  return token;
}

export function validCoordinates(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === "number" &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const earthRadius = 6371000;
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function validateFix(fix: GeoFix, site: SitePoint): { ok: true; distanceM: number } | { ok: false; code: string; distanceM?: number } {
  if (!validCoordinates(fix.latitude, fix.longitude)) return { ok: false, code: "invalid_location" };
  if (!Number.isFinite(fix.accuracyM) || fix.accuracyM <= 0) return { ok: false, code: "poor_accuracy" };
  if (fix.accuracyM > site.maxAccuracyM) return { ok: false, code: "poor_accuracy" };
  const distanceM = haversineM(fix.latitude, fix.longitude, site.latitude, site.longitude);
  if (distanceM > site.radiusM) return { ok: false, code: "outside_radius", distanceM };
  return { ok: true, distanceM };
}
