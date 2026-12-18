// modules/sales-organizations/store.ts — persistence only for the BU catalog.
//
// Writes go through the d1-prisma model (`prisma.salesOrganization`); reads are
// plain findMany. Mirrors modules/sales-regions/regions.ts (the region catalog) so the two
// Controller catalogs behave the same.
import { prisma } from '../../shared/prisma';
import { toOrganization, type SalesOrganization } from './types';

const db = () => prisma as any;

/** Every BU: the default first, then the head's own order. */
export async function listOrganizations(): Promise<SalesOrganization[]> {
  const rows = await db().salesOrganization
    .findMany({ orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }] })
    .catch(() => []);
  return (rows as any[]).map(toOrganization);
}

export async function organizationByCode(code: string): Promise<SalesOrganization | null> {
  const key = String(code ?? '').trim();
  if (!key) return null;
  const row = await db().salesOrganization.findUnique({ where: { code: key } }).catch(() => null);
  return row ? toOrganization(row) : null;
}

export async function insertOrganization(data: Record<string, unknown>): Promise<void> {
  await db().salesOrganization.create({ data });
}

export async function updateOrganizationRow(code: string, data: Record<string, unknown>): Promise<void> {
  await db().salesOrganization.update({ where: { code }, data });
}

/** Exactly one default: clear the flag everywhere before it is set again. */
export async function clearDefault(): Promise<void> {
  await db().salesOrganization.updateMany({ where: { isDefault: true }, data: { isDefault: false } }).catch(() => null);
}
