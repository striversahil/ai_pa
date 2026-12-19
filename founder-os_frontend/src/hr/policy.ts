// mirror: founder-os_backend/src/automations/human-resources/policy-parse.ts
// Keep these calculations identical to the backend — the preview HR sees must
// match what attendance + payroll actually apply.
import type {
  HrPolicy, HrPolicyLateRule, HrPolicyLeaveAllowance, HrPolicyShortLeave, PolicyPeriod,
} from "./types";

export function policyApplies(
  rule: { employmentType: string | null },
  employmentType: string | null,
): boolean {
  return !rule.employmentType || rule.employmentType === employmentType;
}

export function latePenaltyDays(rule: HrPolicyLateRule, lateCount: number): number {
  if (!Number.isFinite(lateCount) || lateCount <= 0) return 0;
  const excess = Math.max(0, lateCount - Math.max(0, rule.allowedLates || 0));
  if (excess <= 0 || rule.action === "warn") return 0;
  const units = rule.applyTo === "once" ? 1 : excess;
  return rule.action === "half_day" ? units * 0.5 : units;
}

/** Status of one day from lateness alone: present / late / half_day. */
export function lateStatusFor(rule: HrPolicyLateRule, lateMins: number): "present" | "late" | "half_day" {
  if (!Number.isFinite(lateMins) || lateMins <= 0) return "present";
  const cap = Math.max(0, Number(rule.maxLateMinutes) || 0);
  if (cap > 0 && lateMins > cap && rule.beyondDurationAction === "half_day") return "half_day";
  return "late";
}

export function excessShortLeaves(rule: HrPolicyShortLeave, shortLeaveCount: number): number {
  if (!Number.isFinite(shortLeaveCount) || shortLeaveCount <= 0) return 0;
  const excess = Math.max(0, shortLeaveCount - Math.max(0, rule.maxPerPeriod || 0));
  return rule.excess === "unpaid_half_day" ? excess : 0;
}

export function allowanceFor(
  policy: HrPolicy,
  leaveType: string,
  employmentType: string | null,
): HrPolicyLeaveAllowance | null {
  const rows = policy.leaveAllowances.filter((row) => row.leaveType === leaveType);
  return rows.find((row) => row.employmentType && row.employmentType === employmentType)
    ?? rows.find((row) => !row.employmentType)
    ?? null;
}

/** Inclusive YYYY-MM-DD window for a policy period containing `date`. */
export function periodRange(period: PolicyPeriod, date: string): { start: string; end: string } {
  const year = Number(String(date).slice(0, 4));
  const month = Number(String(date).slice(5, 7));
  if (period === "year") return { start: `${year}-01-01`, end: `${year}-12-31` };
  const last = new Date(Date.UTC(year, month, 0, 12)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${String(last).padStart(2, "0")}` };
}
