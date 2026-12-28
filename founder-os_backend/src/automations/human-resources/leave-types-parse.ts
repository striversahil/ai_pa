// leave-types-parse.ts — pure validation for HR Controller leave types.
// No DB import so guards can bundle it directly.
import { HrError } from './errors';
import { text } from './parse';

export interface LeaveTypeCreate {
  code: string;
  name: string;
  nameKey: string;
  paidDefault: boolean;
  active: boolean;
  order: number;
}

export type LeaveTypePatch = Partial<Omit<LeaveTypeCreate, 'code'>>;

export const LEAVE_TYPE_CODE_RE = /^[a-z0-9_]{1,40}$/;

/** Built-in list used only as a fallback before migration 0283 is applied and
 *  by pure validators that have no DB (mirrors the seed in the migration). */
export const BUILTIN_LEAVE_TYPE_SEED = [
  { id: 'hr-leave-type-casual', code: 'casual', name: 'Casual', paidDefault: true, active: true, order: 1 },
  { id: 'hr-leave-type-sick', code: 'sick', name: 'Sick', paidDefault: true, active: true, order: 2 },
  { id: 'hr-leave-type-earned', code: 'earned', name: 'Earned', paidDefault: true, active: true, order: 3 },
  { id: 'hr-leave-type-unpaid', code: 'unpaid', name: 'Unpaid', paidDefault: false, active: true, order: 4 },
  { id: 'hr-leave-type-other', code: 'other', name: 'Other', paidDefault: true, active: true, order: 5 },
] as const;

export interface LeaveTypeRule {
  code: string;
  name?: string;
  paidDefault: boolean;
  active?: boolean;
}

export const BUILTIN_LEAVE_TYPE_RULES: LeaveTypeRule[] = BUILTIN_LEAVE_TYPE_SEED.map((row) => ({
  code: row.code, name: row.name, paidDefault: row.paidDefault, active: row.active,
}));

export function findLeaveTypeRule(list: LeaveTypeRule[], code: unknown): LeaveTypeRule | null {
  const wanted = String(code ?? '').trim().toLowerCase();
  return list.find((row) => row.code === wanted) ?? null;
}

export function leaveTypeNameKey(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
}

export function leaveTypeCodeFromName(value: unknown): string {
  const slug = String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return slug || 'leave';
}

export function leaveTypeCode(value: unknown, field = 'code'): string {
  const code = String(value ?? '').trim().toLowerCase();
  if (!LEAVE_TYPE_CODE_RE.test(code)) {
    throw new HrError(field + ' must be lowercase letters, digits or underscores (1–40 characters)');
  }
  return code;
}

function bool(value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value === true || value === 'true' || value === 1 || value === '1';
}

function orderValue(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || Math.round(n) !== n || n < 0 || n > 9999) {
    throw new HrError('order must be a whole number from 0 to 9999');
  }
  return n;
}

export function cleanLeaveTypeCreate(input: Record<string, any>): LeaveTypeCreate {
  const name = text(input?.name, 60);
  if (!name) throw new HrError('leave type name is required');
  const code = input?.code === undefined || input?.code === null || String(input.code).trim() === ''
    ? leaveTypeCodeFromName(name)
    : leaveTypeCode(input.code);
  return {
    code,
    name,
    nameKey: leaveTypeNameKey(name),
    paidDefault: bool(input?.paidDefault, true),
    active: bool(input?.active, true),
    order: input?.order === undefined ? 0 : orderValue(input.order),
  };
}

export function cleanLeaveTypePatch(input: Record<string, any>): LeaveTypePatch {
  const out: LeaveTypePatch = {};
  if (input?.name !== undefined) {
    const name = text(input.name, 60);
    if (!name) throw new HrError('leave type name cannot be empty');
    out.name = name;
    out.nameKey = leaveTypeNameKey(name);
  }
  if (input?.paidDefault !== undefined) out.paidDefault = bool(input.paidDefault, true);
  if (input?.active !== undefined) out.active = bool(input.active, true);
  if (input?.order !== undefined) out.order = orderValue(input.order);
  if (Object.keys(out).length === 0) throw new HrError('nothing to update');
  return out;
}

/** Accepts a leave type list from the DB or falls back to the built-in seed. */
export function leaveTypesOrBuiltin(list: Array<{ code: string }> | null | undefined) {
  return list && list.length ? list : [...BUILTIN_LEAVE_TYPE_SEED];
}
