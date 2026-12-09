// attendance/geo.ts — browser geolocation as a promise with the options the
// punch needs (high accuracy, short timeout). Never throws a raw DOM error.

export interface BrowserFix { latitude: number; longitude: number; accuracyM: number; capturedAt: string }

export function currentFix(timeoutMs = 15000): Promise<BrowserFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("This phone cannot read GPS. Use a phone with location services."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracyM: pos.coords.accuracy,
        capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
      }),
      (err) => reject(new Error(errorText(err))),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

function errorText(err: GeolocationPositionError): string {
  if (err.code === err.PERMISSION_DENIED) return "Location permission is blocked. Allow it in the browser settings and try again.";
  if (err.code === err.POSITION_UNAVAILABLE) return "GPS is unavailable. Step outside or near a window and try again.";
  if (err.code === err.TIMEOUT) return "GPS timed out. Try again.";
  return "Could not read your location.";
}
