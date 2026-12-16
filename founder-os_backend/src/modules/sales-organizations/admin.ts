// modules/sales-organizations/admin.ts — the sales-head's business-unit controls.
//
// The catalog is a small table (like the region catalog): a stable `code` that
// the segmented rows already store, the display fields the head edits, and the
// single `isDefault` flag that pre-selects the enquiry form. Exactly one active
// default is enforced here, never only in the UI.
import { clearDefault, insertOrganization, listOrganizations, organizationByCode, updateOrganizationRow } from './store';
import type { SalesOrganization } from './types';

const CODE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const txt = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const bad = (message: string, status = 400) => Object.assign(new Error(message), { status });

/** Every BU, default first (the catalog the Controller + enquiry form read). */
export async function organizations(): Promise<SalesOrganization[]> {
  return listOrganizations();
}

/** The BU a new enquiry pre-selects: the marked default, else the first active. */
export async function defaultOrgCode(): Promise<string> {
  const rows = await listOrganizations();
  return (rows.find((o) => o.isDefault && o.active) ?? rows.find((o) => o.active) ?? rows[0])?.code ?? '';
}

/** Validate a BU code a client sent. '' is allowed and means "unmapped". */
export async function resolveOrgCode(raw: unknown): Promise<string> {
  const code = txt(raw, 64);
  if (!code) return '';
  const row = await organizationByCode(code);
  if (!row) throw bad(`Unknown business unit: ${code}`, 400);
  return row.code;
}

export async function createOrganization(body: any, actor: string): Promise<SalesOrganization> {
  const code = txt(body?.code, 64);
  if (!CODE_RE.test(code)) throw bad('Code must be 1–64 letters, digits, dashes or underscores');
  const name = txt(body?.name, 120);
  if (!name) throw bad('Name is required');
  if (await organizationByCode(code)) throw bad(`Business unit ${code} already exists`, 409);
  const rows = await listOrganizations();
  // The first unit is always the default so the enquiry form is never empty.
  const makeDefault = rows.length === 0 || body?.isDefault === true;
  if (makeDefault) await clearDefault();
  await insertOrganization({
    id: crypto.randomUUID(), code, name, shortName: txt(body?.shortName, 40),
    active: body?.active !== false,
    sortOrder: Number.isFinite(Number(body?.sortOrder)) ? Math.max(0, Math.trunc(Number(body.sortOrder))) : rows.length,
    isDefault: makeDefault, createdBy: actor, updatedBy: actor,
  });
  return (await organizationByCode(code))!;
}

export async function updateOrganization(code: string, body: any, actor: string): Promise<SalesOrganization> {
  const row = await organizationByCode(code);
  if (!row) throw bad(`Unknown business unit: ${code}`, 404);
  const data: Record<string, unknown> = { updatedBy: actor };
  if (body?.name !== undefined) {
    const name = txt(body.name, 120);
    if (!name) throw bad('Name cannot be empty');
    data.name = name;
  }
  if (body?.shortName !== undefined) data.shortName = txt(body.shortName, 40);
  if (body?.sortOrder !== undefined) data.sortOrder = Math.max(0, Math.trunc(Number(body.sortOrder) || 0));
  if (body?.active !== undefined) {
    const active = !!body.active;
    if (!active && row.isDefault) throw bad('Mark another business unit as default before deactivating this one');
    data.active = active;
  }
  if (body?.isDefault !== undefined) {
    if (!body.isDefault && row.isDefault) throw bad('Pick a different default business unit instead of clearing this one');
    if (body.isDefault) {
      if (!row.active && body?.active !== true) throw bad('An inactive business unit cannot be the default');
      await clearDefault();
      data.isDefault = true;
    }
  }
  await updateOrganizationRow(code, data);
  return (await organizationByCode(code))!;
}
