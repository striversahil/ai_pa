export interface StoredDevice {
  token: string;
  deviceId: string;
  employeeId: string;
  employeeName: string;
  pairedAt: string;
}

export interface StoredHrSession {
  token: string;
  expiresAt: string;
}

const DEVICE_KEY = "attendance.device.v1";
const HR_KEY = "attendance.hr.v1";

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

export function loadHrSession(): StoredHrSession | null {
  try {
    const raw = sessionStorage.getItem(HR_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredHrSession>;
    if (!value.token || !value.expiresAt) return null;
    if (Date.parse(value.expiresAt) <= Date.now()) {
      sessionStorage.removeItem(HR_KEY);
      return null;
    }
    return { token: value.token, expiresAt: value.expiresAt };
  } catch {
    sessionStorage.removeItem(HR_KEY);
    return null;
  }
}

export function saveHrSession(session: StoredHrSession): void {
  sessionStorage.setItem(HR_KEY, JSON.stringify(session));
}

export function clearHrSession(): void {
  sessionStorage.removeItem(HR_KEY);
}

export function suggestDeviceLabel(): string {
  const ua = navigator.userAgent;
  const platform = /iPhone/i.test(ua) ? "iPhone" : /iPad/i.test(ua) ? "iPad" : /Android/i.test(ua) ? "Android phone" : /Mac/i.test(ua) ? "Mac" : /Windows/i.test(ua) ? "Windows PC" : "Browser";
  const browser = /Edg\//i.test(ua) ? "Edge" : /Chrome\//i.test(ua) ? "Chrome" : /Safari\//i.test(ua) && !/Chrome/i.test(ua) ? "Safari" : /Firefox\//i.test(ua) ? "Firefox" : "browser";
  return `${platform} · ${browser}`;
}
