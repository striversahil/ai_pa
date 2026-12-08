export interface GeoFix {
  latitude: number;
  longitude: number;
  accuracyM: number;
  capturedAt: string;
}

export class GeoError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "GeoError";
    this.code = code;
  }
}

export function getAccurateFix(
  targetAccuracyM: number,
  timeoutMs = 25000,
  onUpdate?: (fix: GeoFix) => void,
): Promise<GeoFix> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new GeoError("This browser does not support location access.", "unsupported"));
      return;
    }
    if (!window.isSecureContext) {
      reject(new GeoError("Location needs a secure HTTPS page.", "insecure"));
      return;
    }
    let best: GeoFix | null = null;
    let settled = false;
    let watchId: number | null = null;
    const finish = (error?: GeoError) => {
      if (settled) return;
      settled = true;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      window.clearTimeout(timeout);
      if (error) reject(error);
      else if (best) resolve(best);
      else reject(new GeoError("Location was not available. Try again near a window or outdoors.", "unavailable"));
    };
    const timeout = window.setTimeout(() => {
      if (best) {
        settled = true;
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        resolve(best);
      } else {
        finish(new GeoError("Location timed out. Move near a window or outdoors and try again.", "timeout"));
      }
    }, timeoutMs);
    watchId = navigator.geolocation.watchPosition(
      (position) => {
        const fix: GeoFix = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyM: position.coords.accuracy,
          capturedAt: new Date(position.timestamp).toISOString(),
        };
        if (!best || fix.accuracyM < best.accuracyM) best = fix;
        onUpdate?.(fix);
        if (fix.accuracyM <= targetAccuracyM && !settled) {
          settled = true;
          if (watchId !== null) navigator.geolocation.clearWatch(watchId);
          window.clearTimeout(timeout);
          resolve(fix);
        }
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          finish(new GeoError("Location permission was denied. Allow location for this site in your browser settings.", "permission_denied"));
        } else if (!best) {
          finish(new GeoError("Could not get a location fix. Move near a window or outdoors and try again.", "unavailable"));
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs },
    );
  });
}
