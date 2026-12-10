// attendance/storage.ts — the phone's device token, kept on the device only.
// No account login: the token IS this phone's credential (same model as the
// dialer app). Loss of the token = pair again with a fresh HR code.

const KEY = "fos.attendance.device";
// Device mode is a flag, not a route: the phone opens the same app URL and
// DeviceGate renders the punch screen instead of the dashboard.
const MODE = "fos.attendance.mode";

export interface StoredDevice {
  token: string;
  deviceId: string;
  memberId: string;
  memberName: string;
  label: string | null;
  pairedAt: string;
}

export function readDevice(): StoredDevice | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.token === "string" && parsed.token ? (parsed as StoredDevice) : null;
  } catch {
    return null;
  }
}

export function saveDevice(device: StoredDevice): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(device)); } catch { /* private mode */ }
  setDeviceMode(true);
}

export function clearDevice(): void {
  try { window.localStorage.removeItem(KEY); } catch { /* private mode */ }
  setDeviceMode(false);
}

/** Is this browser a paired attendance phone? */
export function isDeviceMode(): boolean {
  if (typeof window === "undefined") return false;
  try { return window.localStorage.getItem(MODE) === "1"; } catch { return false; }
}

export function setDeviceMode(on: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (on) window.localStorage.setItem(MODE, "1");
    else window.localStorage.removeItem(MODE);
  } catch { /* private mode */ }
}
