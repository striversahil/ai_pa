// service-parts/members.ts — employee master writes.
//
// Extracted from io.ts (which crossed the 400-line split threshold) and
// re-exported by it, so every existing import keeps working unchanged. Each save
// writes one hr.member_saved audit row (shared/audit-catalog.ts).
import { prisma } from "../../../shared/prisma";
import { cleanMemberCreate, cleanMemberPatch } from "../parse";
import { invalidateHumanResourcesCache } from "../cache";
import { createWithEmployeeCode } from "../employee-codes";
import { mirrorRosterRow } from "../../../modules/core/sync";
import { HrError } from "../errors";
import { logMemberSaved } from "../audit";

export async function createMember(input: Record<string, any>) {
  const data = cleanMemberCreate(input);
  const row = await createWithEmployeeCode((employeeCode) =>
    prisma.humanResourcesMember.create({ data: { ...data, employeeCode } }),
  );
  await invalidateHumanResourcesCache();
  await mirrorRosterRow('human_resources_member', row);
  await logMemberSaved(row, 'created');
  return row;
}

export async function updateMember(id: string, input: Record<string, any>) {
  const patch = cleanMemberPatch(input);
  const current: any = await prisma.humanResourcesMember.findUnique({ where: { id } });
  if (!current || current.deleted) throw new HrError('member not found', 404);
  const row = await prisma.humanResourcesMember.update({ where: { id }, data: patch });
  await invalidateHumanResourcesCache();
  await mirrorRosterRow('human_resources_member', row);
  await logMemberSaved(row, 'updated');
  return row;
}