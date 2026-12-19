// utility-parse.ts — pure validation for the HR Utility tab (contact details
// and the daily cleaning checklist). No DB import.
import { HrError } from './errors';
import { isValidDate, nullableText, nonNegative, text } from './parse';

export interface UtilityContactInput {
  name: string;
  purpose: string;
  phone: string;
  order: number;
}

export type UtilityContactPatch = Partial<UtilityContactInput>;

export interface CleaningTaskInput {
  title: string;
  description: string;
  order: number;
  active: boolean;
}

export type CleaningTaskPatch = Partial<CleaningTaskInput>;

export function cleanContactCreate(input: Record<string, any>): UtilityContactInput {
  const name = text(input?.name, 120);
  if (!name) throw new HrError('name is required');
  return {
    name,
    purpose: text(input?.purpose, 200),
    phone: text(input?.phone, 40),
    order: Math.floor(nonNegative(input?.order ?? 0, 'order', 9999)),
  };
}

export function cleanContactPatch(input: Record<string, any>): UtilityContactPatch {
  const out: UtilityContactPatch = {};
  if (input?.name !== undefined) {
    const name = text(input.name, 120);
    if (!name) throw new HrError('name cannot be empty');
    out.name = name;
  }
  if (input?.purpose !== undefined) out.purpose = text(input.purpose, 200);
  if (input?.phone !== undefined) out.phone = text(input.phone, 40);
  if (input?.order !== undefined) out.order = Math.floor(nonNegative(input.order, 'order', 9999));
  if (Object.keys(out).length === 0) throw new HrError('nothing to update');
  return out;
}

export function cleanCleaningTaskCreate(input: Record<string, any>): CleaningTaskInput {
  const title = text(input?.title, 160);
  if (!title) throw new HrError('title is required');
  return {
    title,
    description: text(input?.description, 500),
    order: Math.floor(nonNegative(input?.order ?? 0, 'order', 9999)),
    active: input?.active === undefined ? true : Boolean(input.active),
  };
}

export function cleanCleaningTaskPatch(input: Record<string, any>): CleaningTaskPatch {
  const out: CleaningTaskPatch = {};
  if (input?.title !== undefined) {
    const title = text(input.title, 160);
    if (!title) throw new HrError('title cannot be empty');
    out.title = title;
  }
  if (input?.description !== undefined) out.description = nullableText(input.description, 500) ?? '';
  if (input?.order !== undefined) out.order = Math.floor(nonNegative(input.order, 'order', 9999));
  if (input?.active !== undefined) out.active = Boolean(input.active);
  if (Object.keys(out).length === 0) throw new HrError('nothing to update');
  return out;
}

export function validUtilityDate(value: unknown): string {
  const date = String(value ?? '').slice(0, 10);
  if (!isValidDate(date)) throw new HrError('date must be YYYY-MM-DD');
  return date;
}
