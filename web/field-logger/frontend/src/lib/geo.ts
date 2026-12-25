// geo.ts — foreground geolocation helpers for the field phone.
//
// Android Chrome only grants geolocation from a secure origin (Pages is HTTPS)
// after a user gesture. Check-in insists on a fresh high-accuracy fix; check-out
// and live sharing accept the best available fix without trapping the staffer.
import type { DistrictChoice } from "./types";

export interface GeoFix {
  lat: number;
  lon: number;
  accuracy: number;
  capturedAt: string;
}

export interface LocalDistrict extends DistrictChoice {
  distanceMeters: number;
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2
    + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}

/** Mirror of worker district-detect.ts: nearest assigned district hub, ≤250 km. */
export function detectLocalDistrict(districts: DistrictChoice[], lat: number, lon: number): LocalDistrict | null {
  let best: DistrictChoice | null = null;
  let bestMeters = Number.POSITIVE_INFINITY;
  for (const stop of districts ?? []) {
    const meters = haversineMeters(lat, lon, stop.lat, stop.lon);
    if (meters < bestMeters) { bestMeters = meters; best = stop; }
  }
  if (!best || bestMeters > 250000) return null;
  return { ...best, distanceMeters: Math.round(bestMeters) };
}

function toFix(pos: GeolocationPosition): GeoFix {
  const lat = Number(pos.coords.latitude);
  const lon = Number(pos.coords.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("Location fix was invalid");
  return {
    lat,
    lon,
    accuracy: Number.isFinite(Number(pos.coords.accuracy)) ? Number(pos.coords.accuracy) : 0,
    capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
  };
}

export function geoErrorMessage(err: unknown): string {
  const code = Number((err as any)?.code);
  if (code === 1) return "Location permission is blocked. Allow location for this site in Chrome settings, then try again.";
  if (code === 2) return "Location is unavailable right now. Move near a window or open sky and try again.";
  if (code === 3) return "Location took too long. Check that phone Location is on and try again.";
  return err instanceof Error && err.message ? err.message : "Could not read your location";
}

export function getFreshFix(): Promise<GeoFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Location is not available on this phone"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        try { resolve(toFix(pos)); } catch (e) { reject(e); }
      },
      (err) => reject(new Error(geoErrorMessage(err))),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  });
}

export function getBestEffortFix(timeoutMs = 10000): Promise<GeoFix | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => { try { resolve(toFix(pos)); } catch { resolve(null); } },
      () => resolve(null),
      { enableHighAccuracy: true, maximumAge: 15000, timeout: timeoutMs },
    );
  });
}

export function coordLabel(lat: number | null | undefined, lon: number | null | undefined): string {
  if (typeof lat !== "number" || typeof lon !== "number") return "No GPS point";
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}
