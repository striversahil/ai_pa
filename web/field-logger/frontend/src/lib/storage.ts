// storage.ts — the field phone's device token, kept on the device only.
// No account login: the `fl_` token IS this phone's credential. Loss of the
// token = pair again with a fresh code from the Sales Dashboard.
const KEY = "fos.field.device";

export interface FieldStoredDevice {
  token: string;
  deviceId: string;
  memberId: string;
  memberName: string;
  label: string | null;
  pairedAt: string;
}

export function readDevice(): FieldStoredDevice | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.token === "string" && parsed.token ? (parsed as FieldStoredDevice) : null;
  } catch {
    return null;
  }
}

export function saveDevice(device: FieldStoredDevice): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(device)); } catch { /* private mode */ }
}

export function clearDevice(): void {
  try { window.localStorage.removeItem(KEY); } catch { /* private mode */ }
}
