// Company leave + attendance policy (migration 0188; extended 0265). ONE policy
// row holds three sections, all validated here on every read and write:
//   lateRule        — late check-ins allowed per period (month/year), how long
//                     a late arrival may last before it converts to a half day,
//                     and what happens after the allowance.
//   leaveAllowances — per leave type: paid/unpaid, period (month/year), paid
//                     days, total cap, and what happens to the excess.
//   shortLeave      — short leaves allowed per period, then a half day unpaid
//                     (or just a warning).
// Defaults reproduce the pre-0188 behaviour exactly: no deductions at all.
import { HrError } from './errors';
import type { LeaveType } from './types';

export const POLICY_LATE_ACTIONS = ['half_day', 'full_day', 'warn'] as const;
export const POLICY_APPLY_TO = ['once', 'each'] as const;
export const POLICY_LEAVE_EXCESS = ['unpaid', 'block'] as const;
export const POLICY_SHORT_EXCESS = ['unpaid_half_day', 'warn'] as const;
export const POLICY_PERIODS = ['month', 'year'] as const;
export const POLICY_LATE_DURATION_ACTIONS = ['late', 'half_day'] as const;

export type PolicyLateAction = (typeof POLICY_LATE_ACTIONS)[number];
export type PolicyApplyTo = (typeof POLICY_APPLY_TO)[number];
export type PolicyLeaveExcess = (typeof POLICY_LEAVE_EXCESS)[number];
export type PolicyShortExcess = (typeof POLICY_SHORT_EXCESS)[number];
export type PolicyPeriod = (typeof POLICY_PERIODS)[number];
export type PolicyLateDurationAction = (typeof POLICY_LATE_DURATION_ACTIONS)[number];

export interface PolicyLateRule {
  allowedLates: number;
  /** Allowance window — 'month' (default) or 'year'. */
  period: PolicyPeriod;
  /** How many minutes late may last before the arrival counts as more than a
   *  late (0 = no duration cap). */
  maxLateMinutes: number;
  /** What a late longer than `maxLateMinutes` becomes. */
  beyondDurationAction: PolicyLateDurationAction;
  action: PolicyLateAction;
  applyTo: PolicyApplyTo;
  employmentType: string | null;
}

export interface PolicyLeaveAllowance {
  leaveType: LeaveType;
  /** Paid or unpaid leave type. Unpaid rows always allocate 0 paid days. */
  paid: boolean;
  /** Allowance window — 'month' (default) or 'year'. */
  period: PolicyPeriod;
  paidDaysPerPeriod: number;
  maxDaysPerPeriod: number; // 0 = no total cap
  excess: PolicyLeaveExcess;
  employmentType: string | null;
}

export interface PolicyShortLeave {
  maxPerPeriod: number;
  period: PolicyPeriod;
  excess: PolicyShortExcess;
  employmentType: string | null;
}

export interface HrPolicy {
  lateRule: PolicyLateRule;
  leaveAllowances: PolicyLeaveAllowance[];
  shortLeave: PolicyShortLeave;
}

export const DEFAULT_HR_POLICY: HrPolicy = {
  lateRule: {
    allowedLates: 0, period: 'month', maxLateMinutes: 0, beyondDurationAction: 'late',
    action: 'warn', applyTo: 'once', employmentType: null,
  },
  leaveAllowances: [],
  shortLeave: { maxPerPeriod: 0, period: 'month', excess: 'warn', employmentType: null },
};

function wholeNumber(value: unknown, field: string, min: number, max: number, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || Math.round(n) !== n || n < min || n > max) {
    throw new HrError(field + ' must be a whole number from ' + min + ' to ' + max);
  }
  return n;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string, fallback: T): T {
  if (value === undefined || value === null || value === '') return fallback;
  const text = String(value);
  if (!(allowed as readonly string[]).includes(text)) {
    throw new HrError(field + ' must be one of: ' + allowed.join(', '));
  }
  return text as T;
}

function scope(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (text.length > 40) throw new HrError(field + ' is too long');
  return text || null;
}

function cleanLateRule(raw: any): PolicyLateRule {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    allowedLates: wholeNumber(source.allowedLates, 'lateRule.allowedLates', 0, 366, DEFAULT_HR_POLICY.lateRule.allowedLates),
    period: oneOf(source.period, POLICY_PERIODS, 'lateRule.period', DEFAULT_HR_POLICY.lateRule.period),
    maxLateMinutes: wholeNumber(source.maxLateMinutes, 'lateRule.maxLateMinutes', 0, 1440, DEFAULT_HR_POLICY.lateRule.maxLateMinutes),
    beyondDurationAction: oneOf(source.beyondDurationAction, POLICY_LATE_DURATION_ACTIONS, 'lateRule.beyondDurationAction', DEFAULT_HR_POLICY.lateRule.beyondDurationAction),
    action: oneOf(source.action, POLICY_LATE_ACTIONS, 'lateRule.action', DEFAULT_HR_POLICY.lateRule.action),
    applyTo: oneOf(source.applyTo, POLICY_APPLY_TO, 'lateRule.applyTo', DEFAULT_HR_POLICY.lateRule.applyTo),
    employmentType: scope(source.employmentType, 'lateRule.employmentType'),
  };
}

function cleanAllowance(raw: any, index: number): PolicyLeaveAllowance {
  const source = raw && typeof raw === 'object' ? raw : {};
  // Leave type codes come from the Controller list (migration 0283); the code
  // shape is validated here, membership in the live list by savePolicy().
  const rawType = source.leaveType;
  let leaveType = 'other';
  if (rawType !== undefined && rawType !== null && String(rawType).trim() !== '') {
    const code = String(rawType).trim().toLowerCase();
    if (!/^[a-z0-9_]{1,40}$/.test(code)) {
      throw new HrError('leaveAllowances[' + index + '].leaveType must be a leave type code');
    }
    leaveType = code;
  }
  const paid = source.paid === undefined ? true : Boolean(source.paid);
  const period = oneOf(source.period, POLICY_PERIODS, 'leaveAllowances[' + index + '].period', 'month');
  // Legacy rows (pre-0265) stored paidDaysPerMonth / maxDaysPerMonth.
  const paidRaw = source.paidDaysPerPeriod !== undefined ? source.paidDaysPerPeriod : source.paidDaysPerMonth;
  const maxRaw = source.maxDaysPerPeriod !== undefined ? source.maxDaysPerPeriod : source.maxDaysPerMonth;
  const paidDaysPerPeriod = paid
    ? wholeNumber(paidRaw, 'leaveAllowances[' + index + '].paidDaysPerPeriod', 0, 366, 0)
    : 0;
  const maxDaysPerPeriod = wholeNumber(maxRaw, 'leaveAllowances[' + index + '].maxDaysPerPeriod', 0, 366, 0);
  if (maxDaysPerPeriod > 0 && paidDaysPerPeriod > maxDaysPerPeriod) {
    throw new HrError('paid days cannot exceed the total cap for ' + leaveType);
  }
  return {
    leaveType,
    paid,
    period,
    paidDaysPerPeriod,
    maxDaysPerPeriod,
    excess: oneOf(source.excess, POLICY_LEAVE_EXCESS, 'leaveAllowances[' + index + '].excess', 'unpaid'),
    employmentType: scope(source.employmentType, 'leaveAllowances[' + index + '].employmentType'),
  };
}

function cleanShortLeave(raw: any): PolicyShortLeave {
  const source = raw && typeof raw === 'object' ? raw : {};
  // Legacy rows stored maxPerMonth (no period).
  const maxRaw = source.maxPerPeriod !== undefined ? source.maxPerPeriod : source.maxPerMonth;
  return {
    maxPerPeriod: wholeNumber(maxRaw, 'shortLeave.maxPerPeriod', 0, 366, DEFAULT_HR_POLICY.shortLeave.maxPerPeriod),
    period: oneOf(source.period, POLICY_PERIODS, 'shortLeave.period', DEFAULT_HR_POLICY.shortLeave.period),
    excess: oneOf(source.excess, POLICY_SHORT_EXCESS, 'shortLeave.excess', DEFAULT_HR_POLICY.shortLeave.excess),
    employmentType: scope(source.employmentType, 'shortLeave.employmentType'),
  };
}

export function cleanPolicy(raw: unknown, allowedLeaveTypes?: readonly string[]): HrPolicy {
  const source = raw && typeof raw === 'object' ? raw as any : {};
  if (source.leaveAllowances !== undefined && !Array.isArray(source.leaveAllowances)) {
    throw new HrError('leaveAllowances must be a list');
  }
  const list: PolicyLeaveAllowance[] = (source.leaveAllowances ?? []).map(cleanAllowance);
  if (list.length > 24) throw new HrError('too many leave allowances');
  const seen = new Set<string>();
  for (const row of list) {
    if (allowedLeaveTypes && !allowedLeaveTypes.includes(row.leaveType)) {
      throw new HrError('unknown leave type: ' + row.leaveType);
    }
    const key = row.leaveType + '|' + (row.employmentType ?? '');
    if (seen.has(key)) {
      throw new HrError('the same leave allowance is defined twice for ' + row.leaveType
        + (row.employmentType ? ' (' + row.employmentType + ')' : ''));
    }
    seen.add(key);
  }
  return {
    lateRule: cleanLateRule(source.lateRule),
    leaveAllowances: list,
    shortLeave: cleanShortLeave(source.shortLeave),
  };
}

/** Days a leave allowance permits before it becomes extra: a total cap wins,
 *  else the paid-day allowance of a paid row; 0 = no cap (plain count only). */
export function allowanceDayCap(allowance: PolicyLeaveAllowance | null | undefined): number {
  if (!allowance) return 0;
  const max = Math.max(0, Number(allowance.maxDaysPerPeriod) || 0);
  if (max > 0) return max;
  if (!allowance.paid) return 0;
  return Math.max(0, Number(allowance.paidDaysPerPeriod) || 0);
}

/** Most-specific section wins: an employment-type rule only applies to that
 *  type; a rule with no employmentType applies to everyone. */
export function policyApplies(rule: { employmentType: string | null }, employmentType: string | null): boolean {
  return !rule.employmentType || rule.employmentType === employmentType;
}

/** Days of unpaid work created by the late rule this month (0.5 per half day). */
export function latePenaltyDays(rule: PolicyLateRule, lateCount: number): number {
  if (!Number.isFinite(lateCount) || lateCount <= 0) return 0;
  const excess = Math.max(0, lateCount - Math.max(0, rule.allowedLates || 0));
  if (excess <= 0 || rule.action === 'warn') return 0;
  const units = rule.applyTo === 'once' ? 1 : excess;
  return rule.action === 'half_day' ? units * 0.5 : units;
}

export function excessShortLeaves(rule: PolicyShortLeave, shortLeaveCount: number): number {
  if (!Number.isFinite(shortLeaveCount) || shortLeaveCount <= 0) return 0;
  const excess = Math.max(0, shortLeaveCount - Math.max(0, rule.maxPerPeriod || 0));
  return rule.excess === 'unpaid_half_day' ? excess : 0;
}

/** Status of one day from lateness alone: present (on time), late, or half
 *  day when the policy caps how long a late arrival may last. */
export function lateStatusFor(rule: PolicyLateRule, lateMins: number): 'present' | 'late' | 'half_day' {
  if (!Number.isFinite(lateMins) || lateMins <= 0) return 'present';
  const cap = Math.max(0, Number(rule.maxLateMinutes) || 0);
  if (cap > 0 && lateMins > cap && rule.beyondDurationAction === 'half_day') return 'half_day';
  return 'late';
}

/** Inclusive YYYY-MM-DD window for a policy period containing `date`. */
export function periodRange(period: PolicyPeriod, date: string): { start: string; end: string } {
  const year = Number(String(date).slice(0, 4));
  const month = Number(String(date).slice(5, 7));
  if (period === 'year') return { start: `${year}-01-01`, end: `${year}-12-31` };
  const last = new Date(Date.UTC(year, month, 0, 12)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${String(last).padStart(2, '0')}` };
}
