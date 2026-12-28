// leave-types.ts — HR Controller leave type persistence (migration 0283).
// The live list feeds Policy allowances, HR leave records and employee leave
// applications. `code` is immutable; renaming changes only the display name.
import { prisma } from '../../shared/prisma';
import { HrError } from './errors';
import { invalidateHumanResourcesCache } from './cache';
import { logHr } from './audit';
import {
  cleanLeaveTypeCreate, cleanLeaveTypePatch, type LeaveTypePatch,
} from './leave-types-parse';

export function leaveTypeJson(row: any) {
  const paid = row.paidDefault !== false && row.paidDefault !== 0 && row.paidDefault !== '0';
  const active = row.active !== false && row.active !== 0 && row.active !== '0';
  return {
    id: String(row.id),
    code: String(row.code ?? ''),
    name: String(row.name ?? ''),
    paidDefault: paid,
    active,
    order: Number(row.order) || 0,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
  };
}

export async function listLeaveTypes(opts: { activeOnly?: boolean } = {}) {
  const rows = (await (prisma as any).humanResourcesLeaveType.findMany({
    orderBy: { order: 'asc' },
  })) as any[];
  const list = (rows ?? []).map(leaveTypeJson).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  return opts.activeOnly ? list.filter((row) => row.active) : list;
}

export async function activeLeaveTypeCodes(): Promise<string[]> {
  const list = await listLeaveTypes({ activeOnly: true });
  return list.map((row) => row.code);
}

async function allRows(): Promise<any[]> {
  return ((await (prisma as any).humanResourcesLeaveType.findMany({})) as any[]) ?? [];
}

function duplicateName(rows: any[], nameKey: string, exceptId?: string) {
  return rows.find((row) => String(row.nameKey ?? row.name ?? '').trim().toLowerCase() === nameKey
    && (!exceptId || String(row.id) !== exceptId));
}

export async function createLeaveType(input: Record<string, any>, actor: string | null) {
  const data = cleanLeaveTypeCreate(input ?? {});
  const rows = await allRows();
  if (duplicateName(rows, data.nameKey)) throw new HrError('a leave type with this name already exists', 409);
  if (rows.some((row) => String(row.code) === data.code)) throw new HrError('a leave type with this code already exists', 409);
  if (input?.order === undefined) {
    data.order = rows.reduce((max, row) => Math.max(max, Number(row.order) || 0), 0) + 1;
  }
  const row: any = await (prisma as any).humanResourcesLeaveType.create({
    data: { ...data, createdBy: actor, updatedBy: actor },
  });
  await invalidateHumanResourcesCache();
  await logHr({
    entityType: 'leave_type', entityId: String(row.id), refLabel: data.name,
    eventType: 'hr.leave_type_saved', actorName: actor ?? undefined, source: 'UI', to: 'created',
  }).catch(() => {});
  return leaveTypeJson(row);
}

export async function updateLeaveType(id: string, input: Record<string, any>, actor: string | null) {
  const current: any = await (prisma as any).humanResourcesLeaveType.findUnique({ where: { id: String(id) } });
  if (!current) throw new HrError('leave type not found', 404);
  const patch: LeaveTypePatch = cleanLeaveTypePatch(input ?? {});
  const rows = await allRows();
  if (patch.nameKey) {
    const dup = duplicateName(rows, patch.nameKey, String(id));
    if (dup) throw new HrError('a leave type with this name already exists', 409);
  }
  if (patch.active === false && current.active !== false) {
    const activeOthers = rows.filter((row) => String(row.id) !== String(id)
      && row.active !== false && row.active !== 0 && row.active !== '0');
    if (activeOthers.length === 0) throw new HrError('at least one active leave type is required', 409);
  }
  const row: any = await (prisma as any).humanResourcesLeaveType.update({
    where: { id: String(id) }, data: { ...patch, updatedBy: actor },
  });
  await invalidateHumanResourcesCache();
  const action = patch.active === false ? 'archived' : patch.active === true && current.active === false ? 'restored' : 'updated';
  await logHr({
    entityType: 'leave_type', entityId: String(id), refLabel: String(row.name ?? current.name ?? ''),
    eventType: 'hr.leave_type_saved', actorName: actor ?? undefined, source: 'UI', to: action,
  }).catch(() => {});
  return leaveTypeJson(row);
}

/** DELETE archives: historical leaves and policy allowances keep their code. */
export async function archiveLeaveType(id: string, actor: string | null) {
  return updateLeaveType(id, { active: false }, actor);
}

/** Leave types for validation/applications: codes with their paid default. */
export async function leaveTypeRules(opts: { activeOnly?: boolean; includeCode?: string | null } = {}) {
  const list = await listLeaveTypes();
  const active = list.filter((row) => row.active || (opts.includeCode && row.code === opts.includeCode));
  return (opts.activeOnly === false ? list : active).map((row) => ({
    code: row.code, name: row.name, paidDefault: row.paidDefault, active: row.active,
  }));
}
