// storage.ts — the paired device lives in this browser only.

export interface StoredDevice {
  token: string;
  deviceId: string;
  employeeId: string;
  employeeName: string;
  label: string | null;
  pairedAt: string;
}

const DEVICE_KEY = "attendance.device.v1";

export function loadDevice(): StoredDevice | null {
  try {
    const raw = localStorage.getItem(DEVICE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredDevice>;
    if (!value.token || typeof value.token !== "string" || value.token.length < 20) {
      localStorage.removeItem(DEVICE_KEY);
      return null;
    }
    return {
      token: value.token,
      deviceId: String(value.deviceId || ""),
      employeeId: String(value.employeeId || ""),
      employeeName: String(value.employeeName || ""),
      label: value.label ? String(value.label) : null,
      pairedAt: String(value.pairedAt || ""),
    };
  } catch {
    localStorage.removeItem(DEVICE_KEY);
    return null;
  }
}

export function saveDevice(device: StoredDevice): void {
  localStorage.setItem(DEVICE_KEY, JSON.stringify(device));
}

export function clearDevice(): void {
  localStorage.removeItem(DEVICE_KEY);
}

/** A readable default label ("iPhone · Safari") for the pairing form. */
export function suggestDeviceLabel(): string {
  const ua = navigator.userAgent;
  const platform = /iPhone/i.test(ua) ? "iPhone" : /iPad/i.test(ua) ? "iPad" : /Android/i.test(ua) ? "Android phone" : /Mac/i.test(ua) ? "Mac" : /Windows/i.test(ua) ? "Windows PC" : "Browser";
  const browser = /Edg\//i.test(ua) ? "Edge" : /Chrome\//i.test(ua) ? "Chrome" : /Safari\//i.test(ua) && !/Chrome/i.test(ua) ? "Safari" : /Firefox\//i.test(ua) ? "Firefox" : "browser";
  return `${platform} · ${browser}`;
}
