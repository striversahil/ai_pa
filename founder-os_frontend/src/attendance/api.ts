// attendance/api.ts — every fetch for the attendance scanner lives here.
// Components receive data through the hooks; they never call fetch.
import { jsonRequest, readError } from "@/hr/api";
import type {
  AttendanceDeviceRow, AttendanceSite, DeviceMe, NewPairingCode, OfficeQr, PairingCode,
  PairResult, PunchLogRow, PunchResult,
} from "./types";

const HR = "/api/human-resources/attendance";
const DEVICE = "/api/attendance";

async function read<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

// ── HR ─────────────────────────────────────────────────────────────────────

export async function getSite(): Promise<{ site: AttendanceSite | null; qr: OfficeQr | null }> {
  return read(await fetch(`${HR}/site`, { cache: "no-store" }));
}

export async function saveSite(input: Partial<AttendanceSite>): Promise<{ site: AttendanceSite }> {
  return read(await jsonRequest(`${HR}/site`, "PUT", input));
}

export async function rotateQr(): Promise<{ site: AttendanceSite | null; qr: OfficeQr }> {
  return read(await jsonRequest(`${HR}/qr`, "POST", {}));
}

export async function listPairingCodes(): Promise<PairingCode[]> {
  const body = await read<{ codes: PairingCode[] }>(await fetch(`${HR}/pairing-codes`, { cache: "no-store" }));
  return body.codes ?? [];
}

export async function createPairingCode(memberId: string): Promise<NewPairingCode> {
  return read(await jsonRequest(`${HR}/pairing-codes`, "POST", { memberId }));
}

export async function cancelPairingCode(id: string): Promise<void> {
  await read(await jsonRequest(`${HR}/pairing-codes/${id}`, "DELETE"));
}

export async function listDevices(): Promise<AttendanceDeviceRow[]> {
  const body = await read<{ devices: AttendanceDeviceRow[] }>(await fetch(`${HR}/devices`, { cache: "no-store" }));
  return body.devices ?? [];
}

export async function revokeDevice(id: string): Promise<void> {
  await read(await jsonRequest(`${HR}/devices/${id}`, "DELETE"));
}

export async function listPunches(from: string, to: string): Promise<PunchLogRow[]> {
  const body = await read<{ punches: PunchLogRow[] }>(
    await fetch(`${HR}/punches?from=${from}&to=${to}`, { cache: "no-store" }),
  );
  return body.punches ?? [];
}

// ── Employee phone ─────────────────────────────────────────────────────────

export async function pairDevice(input: { code: string; label?: string; platform?: string }): Promise<PairResult> {
  return read(await jsonRequest(`${DEVICE}/pair`, "POST", input));
}

export async function getDeviceMe(token: string): Promise<DeviceMe> {
  return read(await fetch(`${DEVICE}/me`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }));
}

export interface PunchBody {
  punchId: string;
  kind: "in" | "out";
  qr: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
  capturedAt: string;
}

export async function sendPunch(token: string, body: PunchBody): Promise<PunchResult> {
  const res = await fetch(`${DEVICE}/punch`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  return read<PunchResult>(res);
}

export async function unpairDevice(token: string): Promise<void> {
  const res = await fetch(`${DEVICE}/unpair`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  await read(res);
}
