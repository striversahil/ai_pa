// attendance-shared.ts — small pieces shared by the attendance scanner modules
// (IST clock, device/code/punch JSON, the member label, the online window).
import { qrPayload } from './attendance-punch';

/** A phone that stops reporting for this long reads as offline in HR. */
export const DEVICE_ONLINE_MS = 10 * 60 * 1000;

export function nowIso(): string {
  return new Date().toISOString();
}

export function istParts(now = new Date()): { date: string; time: string; minutes: number } {
  const parts: Record<string, string> = {};
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  for (const p of fmt.formatToParts(now)) if (p.type !== 'literal') parts[p.type] = p.value;
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${hour}:${parts.minute}`,
    minutes: Number(hour) * 60 + Number(parts.minute),
  };
}

export function memberLite(row: any) {
  return {
    id: String(row.id),
    name: row.name ?? '',
    employeeCode: row.employeeCode ?? null,
    designation: row.designation ?? null,
    department: row.department ?? null,
  };
}

export function deviceJson(row: any) {
  const lastSeenAt = row.lastSeenAt ? String(row.lastSeenAt) : null;
  return {
    id: String(row.id),
    memberId: String(row.memberId),
    label: row.label ?? null,
    platform: row.platform ?? null,
    pairedBy: row.pairedBy ?? null,
    createdAt: row.createdAt ? String(row.createdAt) : null,
    lastSeenAt,
    online: !!lastSeenAt && Date.now() - Date.parse(lastSeenAt) < DEVICE_ONLINE_MS,
  };
}

export function codeJson(row: any) {
  return {
    id: String(row.id),
    memberId: String(row.memberId),
    expiresAt: String(row.expiresAt),
    usedAt: row.usedAt ? String(row.usedAt) : null,
    createdAt: String(row.createdAt),
  };
}

export function punchJson(row: any) {
  return {
    id: String(row.id),
    memberId: String(row.memberId),
    date: String(row.date),
    kind: String(row.kind),
    accuracyM: Number(row.accuracyM),
    distanceM: Number(row.distanceM),
    capturedAt: String(row.capturedAt),
    deviceId: row.deviceId ? String(row.deviceId) : null,
  };
}

export function qrJson(row: any) {
  if (!row) return null;
  return {
    id: String(row.id), token: String(row.token), payload: qrPayload(String(row.token)),
    createdAt: row.createdAt ? String(row.createdAt) : null,
  };
}
