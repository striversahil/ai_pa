// attendance-devices.ts — HR side of the attendance scanner.
//
// Office site + QR rotation, single-use pairing codes and the paired-phone
// list. The employee path (redeem a code, punch) is attendance-punch-service.ts;
// the rules are pure in attendance-punch.ts.
import { randomToken, hashToken, randomDigitCode } from '../../modules/device-calls/tokens';
import { prisma } from '../../shared/prisma';
import { HrError } from './errors';
import { invalidateHumanResourcesCache } from './cache';
import { codeJson, deviceJson, memberLite, nowIso, punchJson, qrJson } from './attendance-shared';

/** How long an HR-issued pairing code stays redeemable. */
const PAIR_CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_DEVICES_PER_MEMBER = 2;

// ── HR: office site + QR ────────────────────────────────────────────────────

export async function getAttendanceSite(): Promise<any | null> {
  const row: any = await prisma.attendanceSite.findFirst({ where: { active: true } });
  if (!row) return null;
  return {
    id: String(row.id),
    name: row.name ?? 'Office',
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    radiusM: Number(row.radiusM ?? 150),
    maxAccuracyM: Number(row.maxAccuracyM ?? 60),
  };
}

export async function saveAttendanceSite(input: any, actor: string | null) {
  const latitude = Number(input?.latitude);
  const longitude = Number(input?.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) throw new HrError('Pick the office location on the map');
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) throw new HrError('Pick the office location on the map');
  const radiusM = Math.round(Number(input?.radiusM ?? 150));
  const maxAccuracyM = Math.round(Number(input?.maxAccuracyM ?? 60));
  if (!(radiusM >= 20 && radiusM <= 5000)) throw new HrError('Radius must be between 20 m and 5000 m');
  if (!(maxAccuracyM >= 10 && maxAccuracyM <= 500)) throw new HrError('Accuracy limit must be between 10 m and 500 m');
  const name = String(input?.name ?? '').trim().slice(0, 80) || 'Office';
  const existing: any = await prisma.attendanceSite.findFirst({ where: { active: true } });
  const data = { name, latitude, longitude, radiusM, maxAccuracyM, active: true, updatedBy: actor };
  const row: any = existing
    ? await prisma.attendanceSite.update({ where: { id: existing.id }, data })
    : await prisma.attendanceSite.create({ data: { ...data, createdBy: actor } });
  await invalidateHumanResourcesCache();
  return { id: String(row.id), name, latitude, longitude, radiusM, maxAccuracyM };
}

async function activeQr(siteId: string | null): Promise<any | null> {
  if (!siteId) return null;
  return prisma.attendanceQr.findFirst({ where: { siteId, active: true } }) as Promise<any | null>;
}

/** Current office QR (created on first read so HR always has one to print). */
export async function getOfficeQr(actor: string | null) {
  const site = await getAttendanceSite();
  if (!site) return { site: null, qr: null };
  const current = await activeQr(site.id);
  if (current) return { site, qr: qrJson(current) };
  const created: any = await prisma.attendanceQr.create({
    data: { siteId: site.id, token: randomToken().slice(3), active: true, createdBy: actor },
  });
  return { site, qr: qrJson(created) };
}

/** Rotate: the oldest active code stops working, a new one starts. */
export async function rotateOfficeQr(actor: string | null) {
  const site = await getAttendanceSite();
  if (!site) throw new HrError('Set the office location first');
  const now = nowIso();
  const current = await activeQr(site.id);
  if (current) await prisma.attendanceQr.update({ where: { id: current.id }, data: { active: false, rotatedAt: now } });
  const created: any = await prisma.attendanceQr.create({
    data: { siteId: site.id, token: randomToken().slice(3), active: true, createdBy: actor },
  });
  return { site, qr: qrJson(created) };
}

// ── HR: pairing codes + paired phones ──────────────────────────────────────

export async function createPairingCode(memberId: string, actor: string | null) {
  const member: any = await prisma.humanResourcesMember.findFirst({ where: { id: memberId, deleted: false } });
  if (!member) throw new HrError('Employee not found');
  if (member.active === false) throw new HrError('This employee is not active');
  // Digits only: the phone's keypad is numeric (randomPairCode is the DIALER's
  // alphanumeric code and cannot be typed on that screen).
  const code = randomDigitCode(6);
  const row: any = await prisma.attendancePairingCode.create({
    data: {
      memberId: String(member.id), codeHash: await hashToken(code),
      expiresAt: new Date(Date.now() + PAIR_CODE_TTL_MS), createdBy: actor,
    },
  });
  return { code, ...codeJson(row), member: memberLite(member) };
}

export async function cancelPairingCode(id: string) {
  const row: any = await prisma.attendancePairingCode.findFirst({ where: { id } });
  if (!row) throw new HrError('Pairing code not found');
  await prisma.attendancePairingCode.update({ where: { id }, data: { usedAt: row.usedAt ?? new Date(), expiresAt: new Date(0) } });
  return { ok: true };
}

/** Codes HR generated that are still waiting for a phone (never the code itself). */
export async function listPendingPairingCodes() {
  const rows = await prisma.attendancePairingCode.findMany({
    where: { usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' },
  }) as any[];
  const ids = [...new Set(rows.map((r) => String(r.memberId)))];
  const members = ids.length
    ? await prisma.humanResourcesMember.findMany({ where: { id: { in: ids } } }) as any[]
    : [];
  const byId = new Map(members.map((m) => [String(m.id), memberLite(m)]));
  return rows.map((r) => ({ ...codeJson(r), member: byId.get(String(r.memberId)) ?? null }));
}

export async function listAttendanceDevices() {
  const rows = await prisma.attendanceDevice.findMany({
    where: { revokedAt: null }, orderBy: { createdAt: 'desc' },
  }) as any[];
  const ids = [...new Set(rows.map((r) => String(r.memberId)))];
  const members = ids.length
    ? await prisma.humanResourcesMember.findMany({ where: { id: { in: ids } } }) as any[]
    : [];
  const byId = new Map(members.map((m) => [String(m.id), memberLite(m)]));
  return rows.map((r) => ({ ...deviceJson(r), member: byId.get(String(r.memberId)) ?? null }));
}

export async function revokeAttendanceDevice(id: string, actor: string | null, by: 'hr' | 'employee') {
  const row: any = await prisma.attendanceDevice.findFirst({ where: { id } });
  if (!row || row.revokedAt) throw new HrError('Device not found');
  await prisma.attendanceDevice.update({ where: { id }, data: { revokedAt: new Date() } });
  return { ok: true, event: { memberId: String(row.memberId), deviceId: String(row.id), label: row.label ?? null, actor, by } };
}

export async function listPunches(from: string, to: string, memberId?: string | null) {
  const where: any = { date: { gte: from, lte: to } };
  if (memberId) where.memberId = memberId;
  const rows = await prisma.attendancePunch.findMany({ where, orderBy: { createdAt: 'desc' }, take: 500 }) as any[];
  return rows.map(punchJson);
}