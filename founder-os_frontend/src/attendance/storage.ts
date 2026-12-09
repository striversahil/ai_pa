// attendance/storage.ts — the phone's device token, kept on the device only.
// No account login: the token IS this phone's credential (same model as the
// dialer app). Loss of the token = pair again with a fresh HR code.

const KEY = "fos.attendance.device";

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
}

export function clearDevice(): void {
  try { window.localStorage.removeItem(KEY); } catch { /* private mode */ }
}
