// Persistence for the company policy singleton (migration 0188) and the
// decision-time paid-day allocation for one leave request.
import { prisma } from '../../shared/prisma';
import { HrError } from './errors';
import { invalidateHumanResourcesCache } from './cache';
import { cleanPolicy, DEFAULT_HR_POLICY, periodRange, type HrPolicy } from './policy-parse';
import { allowanceFor } from './policy-eval';
import { round2 } from './salary';

export const POLICY_ID = 'company';

export function parsePolicyConfig(raw: unknown): HrPolicy {
  try {
    return cleanPolicy(typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw ?? {}));
  } catch {
    return DEFAULT_HR_POLICY;
  }
}

export async function getPolicy(): Promise<HrPolicy> {
  const row: any = await prisma.humanResourcesPolicy.findUnique({ where: { id: POLICY_ID } });
  if (!row) return DEFAULT_HR_POLICY;
  return parsePolicyConfig(row.config);
}

export function policyPdfJson(row: any) {
  if (!row?.pdfKvKey) return null;
  return {
    fileName: String(row.pdfFileName ?? 'policy.pdf'),
    size: Number(row.pdfSize) || 0,
    uploadedBy: String(row.pdfUploadedBy ?? ''),
    uploadedAt: row.pdfUploadedAt ?? null,
    url: '/api/human-resources/policy/pdf/file',
  };
}

export async function policyPayload() {
  const [policy, row] = await Promise.all([
    getPolicy(),
    prisma.humanResourcesPolicy.findUnique({ where: { id: POLICY_ID } }) as Promise<any>,
  ]);
  return {
    policy,
    updatedAt: row?.updatedAt ?? null,
    updatedBy: row?.updatedBy ?? null,
    pdf: policyPdfJson(row),
  };
}

/** Attach (or replace) the policy PDF. Returns the previous KV key so the
 *  route can delete the old bytes. */
export async function savePolicyPdf(input: {
  fileName: string; size: number; kvKey: string; uploadedBy: string | null;
}) {
  const existing: any = await prisma.humanResourcesPolicy.findUnique({ where: { id: POLICY_ID } });
  const data = {
    pdfFileName: String(input.fileName ?? 'policy.pdf').slice(0, 200),
    pdfSize: Number(input.size) || 0,
    pdfKvKey: String(input.kvKey),
    pdfUploadedBy: String(input.uploadedBy ?? '').slice(0, 200),
    pdfUploadedAt: new Date().toISOString(),
  };
  if (existing) {
    await prisma.humanResourcesPolicy.update({ where: { id: POLICY_ID }, data });
  } else {
    await prisma.humanResourcesPolicy.create({
      data: { id: POLICY_ID, config: JSON.stringify(DEFAULT_HR_POLICY), ...data },
    });
  }
  await invalidateHumanResourcesCache();
  return { oldKvKey: existing?.pdfKvKey ? String(existing.pdfKvKey) : null, pdf: policyPdfJson(data) };
}

export async function removePolicyPdf() {
  const existing: any = await prisma.humanResourcesPolicy.findUnique({ where: { id: POLICY_ID } });
  const oldKvKey = existing?.pdfKvKey ? String(existing.pdfKvKey) : null;
  if (existing?.pdfKvKey) {
    await prisma.humanResourcesPolicy.update({
      where: { id: POLICY_ID },
      data: { pdfFileName: null, pdfSize: null, pdfKvKey: null, pdfUploadedBy: null, pdfUploadedAt: null },
    });
  }
  await invalidateHumanResourcesCache();
  return { oldKvKey };
}

export async function getPolicyPdfRow(): Promise<{ fileName: string; kvKey: string } | null> {
  const row: any = await prisma.humanResourcesPolicy.findUnique({ where: { id: POLICY_ID } });
  if (!row?.pdfKvKey) return null;
  return { fileName: String(row.pdfFileName ?? 'policy.pdf'), kvKey: String(row.pdfKvKey) };
}

export async function savePolicy(input: unknown, actor: string | null) {
  const policy = cleanPolicy(input);
  await prisma.humanResourcesPolicy.upsert({
    where: { id: POLICY_ID },
    create: { id: POLICY_ID, config: JSON.stringify(policy), updatedBy: actor },
    update: { config: JSON.stringify(policy), updatedBy: actor },
  });
  await invalidateHumanResourcesCache();
  return policyPayload();
}

/** Paid days for one leave row, capped by the month's allowance. Returns NULL
 *  when no allowance exists for that type (legacy `paid` flag decides). A
 *  `block` allowance refuses the approval instead of silently going unpaid. */
export async function allocatePaidDays(input: {
  memberId: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  days: number;
  durationType: string;
  paid: boolean;
  employmentType: string | null;
  exceptId?: string;
}): Promise<number | null> {
  const policy = await getPolicy();
  const allowance = allowanceFor(policy, input.leaveType, input.employmentType);
  if (!allowance) return null;
  const days = round2(Number(input.days) || 0);
  if (days <= 0) return 0;
  if (allowance.paid === false) return 0;
  const period = allowance.period === 'year' ? 'year' : 'month';
  const { start, end } = periodRange(period, input.startDate);
  const rows = (await prisma.humanResourcesLeave.findMany({
    where: {
      memberId: input.memberId, leaveType: input.leaveType, deleted: false,
      status: 'approved', startDate: { gte: start, lte: end },
    },
  })) as any[];
  const others = rows.filter((row) => String(row.id) !== String(input.exceptId ?? ''));
  const usedPaid = others.reduce((sum, row) => sum
    + (row.paidDays === null || row.paidDays === undefined
      ? (row.paid !== false ? Number(row.days) || 0 : 0)
      : Number(row.paidDays) || 0), 0);
  const usedTotal = others.reduce((sum, row) => sum + (Number(row.days) || 0), 0);
  const windowLabel = period === 'year' ? 'this year' : 'this month';
  const cap = allowance.maxDaysPerPeriod;
  if (cap > 0 && usedTotal + days > cap && allowance.excess === 'block') {
    throw new HrError(windowLabel + '\'s ' + input.leaveType + ' leave cap is ' + cap
      + ' day(s) and ' + round2(usedTotal) + ' is already approved');
  }
  const paid = round2(Math.min(days, Math.max(0, allowance.paidDaysPerPeriod - usedPaid)));
  if (allowance.excess === 'block' && paid < days) {
    throw new HrError(windowLabel + '\'s paid ' + input.leaveType
      + ' allowance is used up — reject the request or record it as unpaid');
  }
  return paid;
}
