// field-logger/storage.ts — the field phone's device token, kept on the device.
// Mirrors attendance/storage.ts: no account login, the `fl_` token IS this
// phone's credential. A different flag (`fos.field.mode`) keeps the two phone
// modes independent on one browser.
const KEY = "fos.field.device";
const MODE = "fos.field.mode";

export interface FieldStoredDevice {
  token: string;
  deviceId: string;
  memberId: string;
  memberName: string;
  label: string | null;
  pairedAt: string;
}

export function readFieldDevice(): FieldStoredDevice | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.token === "string" && parsed.token ? (parsed as FieldStoredDevice) : null;
  } catch {
    return null;
  }
}

export function saveFieldDevice(device: FieldStoredDevice): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(device)); } catch { /* private mode */ }
  setFieldMode(true);
}

export function clearFieldDevice(): void {
  try { window.localStorage.removeItem(KEY); } catch { /* private mode */ }
  setFieldMode(false);
}

/** Is this browser a paired field phone? */
export function isFieldMode(): boolean {
  if (typeof window === "undefined") return false;
  try { return window.localStorage.getItem(MODE) === "1"; } catch { return false; }
}

export function setFieldMode(on: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (on) window.localStorage.setItem(MODE, "1");
    else window.localStorage.removeItem(MODE);
  } catch { /* private mode */ }
}
