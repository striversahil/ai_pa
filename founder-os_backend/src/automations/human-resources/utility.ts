// utility.ts — HR Utility persistence: contact directory + daily cleaning
// checklist. One check row per (task, date) so the list starts fresh every day
// and history stays readable by date.
import { prisma } from '../../shared/prisma';
import { HrError } from './errors';
import { istDateStr } from './parse';
import { invalidateHumanResourcesCache } from './cache';
import { logHr } from './audit';
import {
  cleanCleaningTaskCreate, cleanCleaningTaskPatch, cleanContactCreate, cleanContactPatch,
  validUtilityDate,
} from './utility-parse';

export function utilityContactJson(row: any) {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    purpose: String(row.purpose ?? ''),
    phone: String(row.phone ?? ''),
    order: Number(row.order) || 0,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
  };
}

export function cleaningTaskJson(row: any) {
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    order: Number(row.order) || 0,
    active: row.active !== false,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
  };
}

// ── Contacts ────────────────────────────────────────────────────────────────

export async function listUtilityContacts() {
  const rows = (await prisma.humanResourcesUtilityContact.findMany({
    where: { deleted: false }, orderBy: { order: 'asc' },
  })) as any[];
  return rows.map(utilityContactJson);
}

export async function createUtilityContact(input: Record<string, any>, actor: string | null) {
  const data = cleanContactCreate(input ?? {});
  const row: any = await (prisma as any).humanResourcesUtilityContact.create({
    data: { ...data, createdBy: actor, updatedBy: actor },
  });
  await invalidateHumanResourcesCache();
  await logHr({
    entityType: 'utility_contact', entityId: String(row.id), refLabel: data.name,
    eventType: 'hr.utility_contact_saved', actorName: actor ?? undefined, source: 'UI', to: 'created',
  }).catch(() => {});
  return utilityContactJson(row);
}

export async function updateUtilityContact(id: string, input: Record<string, any>, actor: string | null) {
  const current: any = await (prisma as any).humanResourcesUtilityContact.findUnique({ where: { id: String(id) } });
  if (!current || current.deleted) throw new HrError('contact not found', 404);
  const patch = cleanContactPatch(input ?? {});
  const row: any = await (prisma as any).humanResourcesUtilityContact.update({
    where: { id: String(id) }, data: { ...patch, updatedBy: actor },
  });
  await invalidateHumanResourcesCache();
  await logHr({
    entityType: 'utility_contact', entityId: String(row.id), refLabel: String(row.name ?? ''),
    eventType: 'hr.utility_contact_saved', actorName: actor ?? undefined, source: 'UI', to: 'updated',
  }).catch(() => {});
  return utilityContactJson(row);
}

export async function deleteUtilityContact(id: string, actor: string | null) {
  const current: any = await (prisma as any).humanResourcesUtilityContact.findUnique({ where: { id: String(id) } });
  if (!current || current.deleted) throw new HrError('contact not found', 404);
  await (prisma as any).humanResourcesUtilityContact.update({
    where: { id: String(id) }, data: { deleted: true, updatedBy: actor },
  });
  await invalidateHumanResourcesCache();
  await logHr({
    entityType: 'utility_contact', entityId: String(id), refLabel: String(current.name ?? ''),
    eventType: 'hr.utility_contact_removed', actorName: actor ?? undefined, source: 'UI',
  }).catch(() => {});
}

// ── Cleaning checklist ──────────────────────────────────────────────────────

async function ensureCleaningTask(id: string) {
  const row: any = await (prisma as any).humanResourcesCleaningTask.findUnique({ where: { id: String(id) } });
  if (!row || row.deleted) throw new HrError('checklist task not found', 404);
  return row;
}

export async function listCleaningChecklist(dateInput?: unknown) {
  const date = validUtilityDate(dateInput ?? istDateStr());
  const [tasks, checks] = await Promise.all([
    (prisma as any).humanResourcesCleaningTask.findMany({
      where: { deleted: false }, orderBy: { order: 'asc' },
    }) as Promise<any[]>,
    (prisma as any).humanResourcesCleaningCheck.findMany({ where: { date } }) as Promise<any[]>,
  ]);
  const checkBy = new Map<string, any>(checks.map((c) => [String(c.taskId), c]));
  const visible = tasks.filter((t) => t.active !== false || checkBy.has(String(t.id)));
  const items = visible.map((t) => {
    const check = checkBy.get(String(t.id));
    return {
      ...cleaningTaskJson(t),
      done: check?.done === true,
      markedBy: check?.markedBy ?? null,
      markedAt: check?.markedAt ?? null,
    };
  });
  return {
    date,
    tasks: items,
    summary: {
      total: items.length,
      done: items.filter((item) => item.done).length,
    },
  };
}

export async function createCleaningTask(input: Record<string, any>, actor: string | null) {
  const data = cleanCleaningTaskCreate(input ?? {});
  const row: any = await (prisma as any).humanResourcesCleaningTask.create({
    data: { ...data, createdBy: actor, updatedBy: actor },
  });
  await invalidateHumanResourcesCache();
  await logHr({
    entityType: 'cleaning_task', entityId: String(row.id), refLabel: data.title,
    eventType: 'hr.cleaning_task_saved', actorName: actor ?? undefined, source: 'UI', to: 'created',
  }).catch(() => {});
  return cleaningTaskJson(row);
}

export async function updateCleaningTask(id: string, input: Record<string, any>, actor: string | null) {
  await ensureCleaningTask(id);
  const patch = cleanCleaningTaskPatch(input ?? {});
  const row: any = await (prisma as any).humanResourcesCleaningTask.update({
    where: { id: String(id) }, data: { ...patch, updatedBy: actor },
  });
  await invalidateHumanResourcesCache();
  await logHr({
    entityType: 'cleaning_task', entityId: String(row.id), refLabel: String(row.title ?? ''),
    eventType: 'hr.cleaning_task_saved', actorName: actor ?? undefined, source: 'UI', to: 'updated',
  }).catch(() => {});
  return cleaningTaskJson(row);
}

export async function deleteCleaningTask(id: string, actor: string | null) {
  const current = await ensureCleaningTask(id);
  await (prisma as any).humanResourcesCleaningTask.update({
    where: { id: String(id) }, data: { deleted: true, updatedBy: actor },
  });
  await invalidateHumanResourcesCache();
  await logHr({
    entityType: 'cleaning_task', entityId: String(id), refLabel: String(current.title ?? ''),
    eventType: 'hr.cleaning_task_removed', actorName: actor ?? undefined, source: 'UI',
  }).catch(() => {});
}

export async function setCleaningMark(input: Record<string, any>, actor: string | null) {
  const taskId = String(input?.taskId ?? '').trim();
  if (!taskId) throw new HrError('taskId is required');
  const date = validUtilityDate(input?.date ?? istDateStr());
  const task = await ensureCleaningTask(taskId);
  const done = Boolean(input?.done);
  const existing: any = await (prisma as any).humanResourcesCleaningCheck.findFirst({
    where: { taskId, date },
  });
  const markedAt = new Date();
  let row: any;
  if (existing) {
    row = await (prisma as any).humanResourcesCleaningCheck.update({
      where: { id: String(existing.id) },
      data: { done, markedBy: actor, markedAt, updatedAt: markedAt },
    });
  } else {
    row = await (prisma as any).humanResourcesCleaningCheck.create({
      data: { taskId, date, done, markedBy: actor, markedAt },
    });
  }
  await invalidateHumanResourcesCache();
  await logHr({
    entityType: 'cleaning_task', entityId: taskId, refLabel: String(task.title ?? taskId),
    eventType: 'hr.cleaning_marked', actorName: actor ?? undefined, source: 'UI',
    note: date, to: done ? 'done' : 'pending',
  }).catch(() => {});
  return {
    taskId,
    date,
    done: row?.done === true,
    markedBy: row?.markedBy ?? null,
    markedAt: row?.markedAt ?? null,
  };
}
