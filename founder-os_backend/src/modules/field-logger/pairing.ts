// pairing.ts — Field Logger device pairing + city postings.
//
// A field staffer pairs a phone like attendance (6-digit numeric code,
// single-use, 10 minutes, max 2 phones) but the console lives in the Sales
// Dashboard: a sales head — or the team lead covering the staffer's region —
// issues the code AND posts the staffer to one region + city. The posting
// scopes which Customer Master rows the phone may see; visits/expenses read it
// on every call, so a re-posting re-scopes the phone immediately.
//
// Tokens are namespaced `fl_` (attendance uses `fc_`): a token from one family
// can never authenticate as the other. Only SHA-256 hashes are stored.
import { randomToken, hashToken, randomDigitCode } from '../device-calls/tokens';
import { prisma } from '../../shared/prisma';
import { memberLite, nowIso } from '../../automations/human-resources/attendance-shared';
import { loadSalesRegions, type SalesRegionRow } from '../sales-regions/regions';
import { zoneForRegion } from '../customer-push/pure';
import { districtLookupKey, routeFor } from '../campaigns/route';

export class FieldError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'FieldError';
    this.status = status;
  }
}

/** How long a sales-issued pairing code stays redeemable. */
const PAIR_CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_FIELD_DEVICES_PER_MEMBER = 2;
/** Device-token namespace: attendance mints `fc_`, field mints `fl_`. */
export const FIELD_TOKEN_PREFIX = 'fl_';

function fieldToken(): string {
  return FIELD_TOKEN_PREFIX + randomToken().slice(3);
}

/** The staffer must be an active field seat — pairing is not a backdoor login. */
async function requireFieldMember(memberId: string): Promise<any> {
  const member: any = await prisma.humanResourcesMember.findFirst({
    where: { id: String(memberId ?? ''), deleted: false },
  });
  if (!member) throw new FieldError('Employee not found', 404);
  if (member.active === false) throw new FieldError('This employee is not active');
  if (String(member.salesType ?? '') !== 'field_staff') {
    throw new FieldError('Only field staff can pair a Field Logger phone');
  }
  return member;
}

async function requireActiveRegion(code: string): Promise<SalesRegionRow> {
  const want = String(code ?? '').trim().toUpperCase();
  const regions = await loadSalesRegions(prisma as any).catch(() => []);
  const hit = (regions as SalesRegionRow[]).find((r) => String(r.code ?? '').toUpperCase() === want);
  if (!hit) throw new FieldError(`Unknown region ${want || '(blank)'}`);
  if (hit.active === false) throw new FieldError(`Region ${want} is not active`);
  return hit;
}

/** The city must sit on the region's saved district sequence (legacy route fallback). */
function canonicalDistrict(region: SalesRegionRow, city: string): string {
  const want = String(city ?? '').trim();
  if (!want) throw new FieldError('Pick the staffer city from the regional route');
  const districts = region.districts?.length ? region.districts : routeFor(zoneForRegion(region.code));
  const key = districtLookupKey(want);
  const hit = districts.find((d) => districtLookupKey(d) === key);
  if (!hit) throw new FieldError(`${want} is not in the ${region.code} district sequence`);
  return hit;
}

export function postingJson(row: any) {
  if (!row) return null;
  return {
    memberId: String(row.memberId),
    region: String(row.region),
    city: String(row.city),
    assignedBy: row.assignedBy ?? null,
    assignedAt: row.assignedAt ? String(row.assignedAt) : null,
    updatedAt: row.updatedAt ? String(row.updatedAt) : null,
  };
}

function deviceJson(row: any) {
  return {
    id: String(row.id),
    memberId: String(row.memberId),
    label: row.label ?? null,
    platform: row.platform ?? null,
    pairedBy: row.pairedBy ?? null,
    createdAt: row.createdAt ? String(row.createdAt) : null,
    lastSeenAt: row.lastSeenAt ? String(row.lastSeenAt) : null,
  };
}

function codeJson(row: any) {
  return {
    id: String(row.id),
    memberId: String(row.memberId),
    expiresAt: String(row.expiresAt),
    usedAt: row.usedAt ? String(row.usedAt) : null,
    createdAt: String(row.createdAt),
  };
}

// ── Console: codes + phones ───────────────────────────────────────────────

export async function createFieldPairingCode(memberId: string, actor: string | null) {
  const member = await requireFieldMember(memberId);
  const code = randomDigitCode(6);
  const row: any = await prisma.fieldPairingCode.create({
    data: {
      memberId: String(member.id), codeHash: await hashToken(code),
      expiresAt: new Date(Date.now() + PAIR_CODE_TTL_MS), createdBy: actor,
    },
  });
  return { code, ...codeJson(row), member: memberLite(member) };
}

export async function cancelFieldPairingCode(id: string) {
  const row: any = await prisma.fieldPairingCode.findFirst({ where: { id: String(id) } });
  if (!row) throw new FieldError('Pairing code not found', 404);
  await prisma.fieldPairingCode.update({
    where: { id: String(id) }, data: { usedAt: row.usedAt ?? new Date(), expiresAt: new Date(0) },
  });
  return { ok: true };
}

export async function listPendingFieldCodes() {
  const rows = await prisma.fieldPairingCode.findMany({
    where: { usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' },
  }) as any[];
  const ids = [...new Set(rows.map((r) => String(r.memberId)))];
  const members = ids.length
    ? await prisma.humanResourcesMember.findMany({ where: { id: { in: ids } } }) as any[]
    : [];
  const byId = new Map(members.map((m) => [String(m.id), memberLite(m)]));
  return rows.map((r) => ({ ...codeJson(r), member: byId.get(String(r.memberId)) ?? null }));
}

export async function listFieldDevices() {
  const rows = await prisma.fieldDevice.findMany({
    where: { revokedAt: null }, orderBy: { createdAt: 'desc' },
  }) as any[];
  const ids = [...new Set(rows.map((r) => String(r.memberId)))];
  const members = ids.length
    ? await prisma.humanResourcesMember.findMany({ where: { id: { in: ids } } }) as any[]
    : [];
  const byId = new Map(members.map((m) => [String(m.id), memberLite(m)]));
  return rows.map((r) => ({ ...deviceJson(r), member: byId.get(String(r.memberId)) ?? null }));
}

export async function revokeFieldDevice(id: string) {
  const row: any = await prisma.fieldDevice.findFirst({ where: { id: String(id) } });
  if (!row || row.revokedAt) throw new FieldError('Device not found', 404);
  await prisma.fieldDevice.update({ where: { id: String(id) }, data: { revokedAt: new Date() } });
  return { ok: true };
}

// ── Console: the region + city posting ────────────────────────────────────

export async function setFieldPosting(memberId: string, region: string, city: string, actor: string | null) {
  const member = await requireFieldMember(memberId);
  const active = await requireActiveRegion(region);
  const code = active.code;
  const district = canonicalDistrict(active, city);
  const now = new Date();
  const existing: any = await prisma.fieldStaffPosting.findFirst({
    where: { memberId: String(member.id) },
  }).catch(() => null);
  const data = {
    memberId: String(member.id), region: code, city: district,
    assignedBy: actor, assignedAt: now, updatedAt: now,
  };
  const row: any = existing
    ? await prisma.fieldStaffPosting.update({ where: { id: existing.id }, data })
    : await prisma.fieldStaffPosting.create({ data: { ...data, createdAt: now } });
  return { posting: postingJson(row), member: memberLite(member) };
}

export async function getFieldPosting(memberId: string) {
  const row: any = await prisma.fieldStaffPosting.findFirst({
    where: { memberId: String(memberId) },
  }).catch(() => null);
  return postingJson(row);
}

export async function listFieldPostings() {
  const rows = await prisma.fieldStaffPosting.findMany({ orderBy: { updatedAt: 'desc' } }) as any[];
  const ids = [...new Set(rows.map((r) => String(r.memberId)))];
  const members = ids.length
    ? await prisma.humanResourcesMember.findMany({ where: { id: { in: ids } } }) as any[]
    : [];
  const byId = new Map(members.map((m) => [String(m.id), memberLite(m)]));
  return rows.map((r) => ({ ...postingJson(r), member: byId.get(String(r.memberId)) ?? null }));
}

/** Active field_staff employees (HR register) — console roster source. */
export async function listActiveFieldStaff(): Promise<any[]> {
  const rows: any[] = await (prisma as any).humanResourcesMember.findMany({})
    .catch(() => []);
  return (rows as any[]).filter((m) => m
    && m.deleted !== true && m.deleted !== 1
    && m.active !== false && m.active !== 0
    && String(m.salesType ?? '') === 'field_staff');
}

// ── Phone: redeem + authenticate ──────────────────────────────────────────

export async function redeemFieldCode(rawCode: unknown, meta: { label?: unknown; platform?: unknown }) {
  const code = String(rawCode ?? '').trim().replace(/\D+/g, '').slice(0, 6);
  if (!/^\d{6}$/.test(code)) throw new FieldError('Enter the 6-digit code from the Sales Dashboard');
  const row: any = await prisma.fieldPairingCode.findFirst({ where: { codeHash: await hashToken(code) } });
  if (!row || row.usedAt || String(row.expiresAt) <= nowIso()) {
    throw new FieldError('That code is not valid any more. Ask for a new one.');
  }
  const member = await requireFieldMember(row.memberId);
  const live = await prisma.fieldDevice.findMany({
    where: { memberId: String(member.id), revokedAt: null },
  }) as any[];
  if (live.length >= MAX_FIELD_DEVICES_PER_MEMBER) {
    throw new FieldError(`You already have ${MAX_FIELD_DEVICES_PER_MEMBER} paired phones. Ask to unpair one first.`);
  }
  // Claim the code first: a concurrent redeem loses the race, not the slot.
  const claimed: any = await prisma.fieldPairingCode.updateMany({
    where: { id: row.id, usedAt: null }, data: { usedAt: new Date() },
  });
  if (!Number(claimed?.count ?? 0)) throw new FieldError('That code was already used. Ask for a new one.');
  const token = fieldToken();
  const device: any = await prisma.fieldDevice.create({
    data: {
      memberId: String(member.id), tokenHash: await hashToken(token),
      label: String(meta?.label ?? '').trim().slice(0, 60) || null,
      platform: String(meta?.platform ?? '').trim().slice(0, 30) || null,
      pairedBy: String(member.id), lastSeenAt: new Date(),
    },
  });
  await prisma.fieldPairingCode.update({ where: { id: row.id }, data: { deviceId: String(device.id) } });
  return {
    token,
    device: { id: String(device.id), label: device.label ?? null, createdAt: String(device.createdAt) },
    member: memberLite(member),
    posting: await getFieldPosting(member.id),
  };
}

/** Bearer → live device + staffer + posting. Attendance tokens never match. */
export async function authenticateFieldDevice(rawToken: unknown) {
  const token = String(rawToken ?? '');
  if (!token.startsWith(FIELD_TOKEN_PREFIX)) throw new FieldError('Pair this phone again to continue', 401);
  const device: any = await prisma.fieldDevice.findFirst({ where: { tokenHash: await hashToken(token) } });
  if (!device || device.revokedAt) throw new FieldError('Pair this phone again to continue', 401);
  const member: any = await prisma.humanResourcesMember.findFirst({
    where: { id: String(device.memberId), deleted: false },
  });
  if (!member || member.active === false || String(member.salesType ?? '') !== 'field_staff') {
    throw new FieldError('Pair this phone again to continue', 401);
  }
  await prisma.fieldDevice.update({
    where: { id: String(device.id) }, data: { lastSeenAt: new Date() },
  }).catch(() => null);
  return { device, member, posting: await getFieldPosting(member.id) };
}
