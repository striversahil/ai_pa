// attendance-punch-service.ts — the employee device path.
//
// A phone redeems an HR pairing code for a long-lived token, then punches by
// presenting BOTH proofs: the office QR and a fresh, accurate fix inside the
// geofence. Every rule is pure in attendance-punch.ts; this module is the IO.
import { randomToken, hashToken, normalizePairCode } from '../../modules/device-calls/tokens';
import { prisma } from '../../shared/prisma';
import { HrError } from './errors';
import { invalidateHumanResourcesCache } from './cache';
import { MAX_DEVICES_PER_MEMBER, getAttendanceSite } from './attendance-devices';
import { istParts, memberLite, nowIso, punchJson } from './attendance-shared';
import {
  attendanceDateFor, isFreshCapture, lateFromPunch, parseQrPayload, punchDecision, punchFillEmpty,
  punchMessage, punchMerge, validateFix, type PunchKind,
} from './attendance-punch';
import { autoStatusFromPunch } from './attendance-auto';
import { getPolicy } from './policy';
import { policyApplies, type PolicyLateRule } from './policy-parse';
import { effectiveShift } from './shifts';

export interface AttendanceDeviceAuth { device: any; member: any }


async function shifts(): Promise<any[]> {
  return prisma.humanResourcesShift.findMany({ orderBy: { order: 'asc' } }) as Promise<any[]>;
}

/** Bearer token → paired, active phone of an active employee. Fail-closed. */
export async function authenticateAttendanceDevice(c: any): Promise<AttendanceDeviceAuth | null> {
  const header = c.req.header('Authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const row: any = await prisma.attendanceDevice.findFirst({ where: { tokenHash: await hashToken(token) } });
  if (!row || row.revokedAt) return null;
  const member: any = await prisma.humanResourcesMember.findFirst({ where: { id: String(row.memberId), deleted: false } });
  if (!member || member.active === false) return null;
  const stale = !row.lastSeenAt || Date.now() - Date.parse(String(row.lastSeenAt)) > 10 * 60 * 1000;
  if (stale) {
    const touch = prisma.attendanceDevice.update({ where: { id: row.id }, data: { lastSeenAt: new Date() } });
    if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(touch.catch(() => undefined));
    else await touch.catch(() => undefined);
  }
  return { device: row, member };
}

/** Redeem a 6-digit code for a device token. Code is single-use and short-lived. */
export async function redeemPairingCode(rawCode: unknown, meta: { label?: unknown; platform?: unknown }) {
  const code = normalizePairCode(rawCode);
  // Digits only: a pairing code is six numbers typed on a keypad, so a stray
  // letter is a typo (never a code that "expired") - say what to type instead.
  if (!/^\d{6}$/.test(code)) throw new HrError('Enter the 6-digit code HR gave you');
  const row: any = await prisma.attendancePairingCode.findFirst({ where: { codeHash: await hashToken(code) } });
  if (!row || row.usedAt || String(row.expiresAt) <= nowIso()) {
    throw new HrError('That code is not valid any more. Ask HR for a new one.');
  }
  const member: any = await prisma.humanResourcesMember.findFirst({ where: { id: String(row.memberId), deleted: false } });
  if (!member || member.active === false) throw new HrError('This employee is not active in HR');
  const live = await prisma.attendanceDevice.findMany({ where: { memberId: String(member.id), revokedAt: null } }) as any[];
  if (live.length >= MAX_DEVICES_PER_MEMBER) {
    throw new HrError(`You already have ${MAX_DEVICES_PER_MEMBER} paired phones. Ask HR to unpair one first.`);
  }
  // Claim the code first: a concurrent redeem loses the race, not the phone slot.
  const claimed: any = await prisma.attendancePairingCode.updateMany({
    where: { id: row.id, usedAt: null }, data: { usedAt: new Date() },
  });
  if (!Number(claimed?.count ?? 0)) throw new HrError('That code was already used. Ask HR for a new one.');
  const token = randomToken();
  const device: any = await prisma.attendanceDevice.create({
    data: {
      memberId: String(member.id), tokenHash: await hashToken(token),
      label: String(meta?.label ?? '').trim().slice(0, 60) || null,
      platform: String(meta?.platform ?? '').trim().slice(0, 30) || null,
      pairedBy: String(member.id), lastSeenAt: new Date(),
    },
  });
  await prisma.attendancePairingCode.update({ where: { id: row.id }, data: { deviceId: String(device.id) } });
  return {
    token,
    device: { id: String(device.id), label: device.label ?? null, createdAt: String(device.createdAt) },
    member: memberLite(member),
  };
}

/** Minutes between two HH:MM stamps; 0 when the pair does not describe a day. */
function minutesBetween(start: string | null, end: string | null): number {
  const parse = (value: string | null) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(value ?? ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const from = parse(start);
  const to = parse(end);
  if (from === null || to === null || to < from) return 0;
  return to - from;
}

/** An earlier day of the employee's own record (the phone's history list). */
function historyDayJson(row: any, punches: any[]) {
  return {
    id: String(row.id),
    date: String(row.date),
    inTime: row.inTime || null,
    outTime: row.outTime || null,
    status: String(row.status ?? 'present'),
    notes: row.notes ?? null,
    workedMinutes: minutesBetween(row.inTime, row.outTime),
    updatedBy: row.updatedBy ?? null,
    updatedAt: String(row.updatedAt ?? row.createdAt ?? ''),
    punches,
  };
}

/** The phone's home screen: today's state + the employee's shift window. */
export async function attendanceDeviceToday(auth: AttendanceDeviceAuth) {
  const memberId = String(auth.member.id);
  const shift = effectiveShift(auth.member, await shifts());
  const ist = istParts();
  const date = attendanceDateFor(ist, shift);
  const [record, punches, devices, historyRows, site] = await Promise.all([
    prisma.humanResourcesAttendance.findFirst({ where: { memberId, date } }) as Promise<any>,
    prisma.attendancePunch.findMany({ where: { memberId, date } }) as Promise<any[]>,
    prisma.attendanceDevice.findMany({ where: { memberId, revokedAt: null } }) as Promise<any[]>,
    prisma.humanResourcesAttendance.findMany({
      where: { memberId, deleted: false, date: { lt: date } },
      orderBy: { date: 'desc' },
      take: 10,
    }) as Promise<any[]>,
    getAttendanceSite(),
  ]);
  // A phone only offers the punch when HR has BOTH an office and a live QR; the
  // app blocks the flow with the reason instead of letting a doomed scan start.
  const qrActive = site
    ? !!(await prisma.attendanceQr.findFirst({ where: { siteId: String(site.id), active: true } }))
    : false;
  const pastDays = historyRows.map((row) => String(row.date));
  const pastPunches = pastDays.length
    ? await prisma.attendancePunch.findMany({ where: { memberId, date: { in: pastDays } } }) as any[]
    : [];
  const punchesByDay = new Map<string, any[]>();
  for (const punch of pastPunches) {
    const day = String(punch.date);
    const list = punchesByDay.get(day) ?? [];
    list.push(punchJson(punch));
    punchesByDay.set(day, list);
  }
  const punchBy = new Map(punches.map((p) => [String(p.kind), punchJson(p)]));
  const late = lateFromPunch(record?.inTime, shift);
  return {
    member: memberLite(auth.member),
    deviceId: String(auth.device.id),
    devices: devices.length,
    site: site
      ? { id: String(site.id), name: site.name, radiusM: Number(site.radiusM), maxAccuracyM: Number(site.maxAccuracyM) }
      : null,
    qrActive,
    history: historyRows.map((row) => historyDayJson(row, punchesByDay.get(String(row.date)) ?? [])),
    today: {
      date,
      nowIst: ist.time,
      shift: shift
        ? { name: shift.name ?? '', startTime: shift.startTime, endTime: shift.endTime, graceMinutes: Number(shift.graceMinutes ?? 10) }
        : null,
      inTime: record?.inTime ?? null,
      outTime: record?.outTime ?? null,
      status: record?.status ?? null,
      lateMinutes: late && late > 0 ? late : null,
      punchedIn: String(record?.inTime ?? '').trim() !== '',
      punchedOut: String(record?.outTime ?? '').trim() !== '',
      punches: { in: punchBy.get('in') ?? null, out: punchBy.get('out') ?? null },
    },
  };
}

export interface PunchInput {
  punchId: string;
  kind: PunchKind;
  qr: unknown;
  latitude: unknown;
  longitude: unknown;
  accuracyM: unknown;
  capturedAt: string;
}

function dayJson(day: any, date: string, shift: any) {
  return {
    date,
    inTime: day?.inTime ?? null,
    outTime: day?.outTime ?? null,
    status: String(day?.status ?? 'present'),
    lateMinutes: lateFromPunch(day?.inTime, shift),
  };
}

async function replayState(memberId: string, member: any, kind: PunchKind) {
  const shift = effectiveShift(member, await shifts());
  const date = attendanceDateFor(istParts(), shift);
  const [day, punch] = await Promise.all([
    prisma.humanResourcesAttendance.findFirst({ where: { memberId, date } }) as Promise<any>,
    prisma.attendancePunch.findFirst({ where: { memberId, date, kind } }) as Promise<any>,
  ]);
  return {
    replay: true,
    kind,
    time: punch?.capturedAt ? istParts(new Date(String(punch.capturedAt))).time : null,
    distanceM: Number(punch?.distanceM ?? 0),
    accuracyM: Number(punch?.accuracyM ?? 0),
    day: dayJson(day, date, shift),
    event: null as Record<string, unknown> | null,
  };
}

/**
 * Verify both proofs and record the punch. A replay (same punchId, or the same
 * kind already punched today) returns today's stored state and writes nothing.
 */
export async function recordPunch(auth: AttendanceDeviceAuth, input: PunchInput, actor: string) {
  const memberId = String(auth.member.id);
  const replayed: any = await prisma.attendancePunch.findFirst({ where: { punchId: input.punchId } });
  if (replayed) {
    if (String(replayed.memberId) !== memberId) throw new HrError('That punch id belongs to another employee');
    return replayState(memberId, auth.member, String(replayed.kind) as PunchKind);
  }
  const token = parseQrPayload(input.qr);
  if (!token) throw new HrError(punchMessage('bad_qr'));
  const site = await getAttendanceSite();
  if (!site) throw new HrError(punchMessage('no_site'));
  const qr: any = await prisma.attendanceQr.findFirst({ where: { token, active: true } });
  if (!qr || String(qr.siteId) !== String(site.id)) throw new HrError(punchMessage('qr_inactive'));
  if (!isFreshCapture(input.capturedAt)) throw new HrError(punchMessage('stale_location'));
  const accuracyM = Number(input.accuracyM);
  const fix = validateFix(
    { latitude: Number(input.latitude), longitude: Number(input.longitude), accuracyM, capturedAt: input.capturedAt },
    site,
  );
  if (!fix.ok) {
    const err: any = new HrError(punchMessage(fix.code));
    err.code = fix.code;
    throw err;
  }
  const shift = effectiveShift(auth.member, await shifts());
  const policy = await getPolicy();
  const lateRule = policyApplies(policy.lateRule, auth.member?.employmentType ?? null) ? policy.lateRule : null;
  const ist = istParts();
  const date = attendanceDateFor(ist, shift);
  const punched = await prisma.attendancePunch.findMany({ where: { memberId, date } }) as any[];
  const decision = punchDecision({
    kind: input.kind,
    hasIn: punched.some((p) => String(p.kind) === 'in'),
    hasOut: punched.some((p) => String(p.kind) === 'out'),
  });
  if (decision === 'replay_mine') return replayState(memberId, auth.member, input.kind);
  if (decision === 'reject') {
    throw new HrError(punchMessage(input.kind === 'in' ? 'already_checked_in' : 'not_checked_in'));
  }
  const created: any = await prisma.attendancePunch.create({
    data: {
      punchId: input.punchId, memberId, date, kind: input.kind,
      latitude: Number(input.latitude), longitude: Number(input.longitude), accuracyM,
      distanceM: fix.distanceM, capturedAt: new Date(input.capturedAt),
      qrId: String(qr.id), siteId: String(site.id), deviceId: String(auth.device.id),
    },
  }).catch((e: any) => {
    // The UNIQUE(memberId,date,kind) race: another request won; replay it.
    if (String(e?.message ?? '').toUpperCase().includes('UNIQUE')) return null;
    throw e;
  });
  if (!created) return replayState(memberId, auth.member, input.kind);
  const existing: any = await prisma.humanResourcesAttendance.findFirst({ where: { memberId, date } });
  const fill = punchMerge(existing, { kind: input.kind, time: ist.time });
  let day = existing;
  if (!existing) {
    day = await prisma.humanResourcesAttendance.create({
      data: {
        memberId, date, inTime: fill.inTime ?? null, outTime: fill.outTime ?? null,
        status: autoStatusFromPunch(fill.inTime ?? null, shift, lateRule) ?? 'present',
        createdBy: actor, updatedBy: actor,
      },
    });
  } else if (!punchFillEmpty(fill)) {
    const merged = { ...existing, ...fill };
    day = await prisma.humanResourcesAttendance.update({
      where: { id: existing.id },
      data: { ...fill, status: autoStatusFromPunch(merged.inTime, shift, lateRule) ?? (String(merged.status ?? 'present') as any), deleted: false, updatedBy: actor },
    });
  }
  await invalidateHumanResourcesCache();
  return {
    replay: false,
    kind: input.kind,
    time: ist.time,
    distanceM: Math.round(fix.distanceM * 10) / 10,
    accuracyM: Math.round(accuracyM * 10) / 10,
    day: dayJson(day, date, shift),
    event: {
      member: memberLite(auth.member),
      punch: { id: String(created.id), kind: input.kind, time: ist.time, date, distanceM: Math.round(fix.distanceM * 10) / 10, accuracyM },
      device: { id: String(auth.device.id), label: auth.device.label ?? null },
      site: { id: site.id, name: site.name },
    },
  };
}

/** Punch evidence for the HR table (keyed by memberId → {in, out}). */
export async function punchesForDate(date: string): Promise<Map<string, any>> {
  const rows = await prisma.attendancePunch.findMany({ where: { date } }) as any[];
  const out = new Map<string, any>();
  for (const row of rows) {
    const key = String(row.memberId);
    const entry = out.get(key) ?? { in: null, out: null };
    entry[String(row.kind)] = punchJson(row);
    out.set(key, entry);
  }
  return out;
}
