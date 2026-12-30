// unit-service.ts — orchestration for Customer Master unit CRUD (mig 0295).
// Split from service.ts to keep both files under the 400-line rule. All writes
// validate via units.ts, audit through the shared core_log emitter, invalidate
// the master caches and propagate region changes to linked rows.
import { getCustomerRow, masterAuditEntry, masterDb } from './store';
import { invalidateMasterDataCache } from './invalidate';
import { customerTypesFromRow } from './customer-schema';
import { logInBatch } from '../../shared/core-log';
import {
  getUnit, insertUnit, listUnitsForCustomer, prepareUnit, prepareUnitInsert,
  unitDeleteStatement, unitReferenceCounts, unitUpdateStatement, updateUnitRow, UnitError,
} from './units';
import { cleanText } from './parse';
import { recomputeCustomerRegion } from '../sales-regions/region-sync';
import type { CustomerUnit, CustomerUnitInput } from './types';
import type { Actor } from './service';

async function customerContext(customerId: string) {
  const key = String(customerId ?? '').trim();
  if (!key) throw new UnitError('customer id is required', 400);
  const row = await getCustomerRow(key);
  if (!row) throw new UnitError('customer not found', 404);
  return {
    row,
    context: {
      id: key,
      country: String((row as any).country ?? ''),
      customerTypes: customerTypesFromRow(row),
    },
  };
}

function assertUniqueName(units: CustomerUnit[], name: string, exceptId = ''): void {
  const key = name.trim().toLowerCase();
  const hit = units.find((u) => u.id !== exceptId && u.name.trim().toLowerCase() === key);
  if (hit) throw new UnitError(`A unit named "${name}" already exists for this client`, 409);
}

const GEO_KEYS = ['country', 'state', 'district', 'pincode', 'latitude', 'longitude'] as const;
function geoChanged(
  before: Pick<CustomerUnit, 'country' | 'state' | 'district' | 'pincode' | 'latitude' | 'longitude'>,
  after: Pick<CustomerUnit, 'country' | 'state' | 'district' | 'pincode' | 'latitude' | 'longitude'>,
): boolean {
  return GEO_KEYS.some((k) => String(before[k] ?? '') !== String(after[k] ?? ''));
}

export async function createCustomerUnit(
  customerId: string, input: CustomerUnitInput, actor: Actor, isManager: boolean,
): Promise<CustomerUnit> {
  const { context } = await customerContext(customerId);
  const db = masterDb();
  if (!db) throw new UnitError('database not ready', 503);
  const existing = await listUnitsForCustomer(context.id);
  const prepared = await prepareUnit(db, context, input ?? {}, null);
  assertUniqueName(existing, prepared.name);
  const audit = masterAuditEntry({
    actorId: actor.id, actorName: actor.name, action: 'unit-create', entityId: prepared.id,
    label: prepared.name,
    detail: {
      customerId: context.id, name: prepared.name, region: prepared.region,
      state: prepared.state, district: prepared.district, byManager: !!isManager,
    },
  });
  await db.batch(logInBatch(db, [prepareUnitInsert(db, prepared)], audit));
  await invalidateMasterDataCache();
  return (await getUnit(context.id, prepared.id))!;
}

export async function updateCustomerUnit(
  customerId: string, unitId: string, input: CustomerUnitInput, actor: Actor, isManager: boolean,
): Promise<CustomerUnit> {
  const { context } = await customerContext(customerId);
  const db = masterDb();
  if (!db) throw new UnitError('database not ready', 503);
  const existing = await getUnit(context.id, unitId);
  if (!existing) throw new UnitError('unit not found', 404);
  const all = await listUnitsForCustomer(context.id);
  const prepared = await prepareUnit(db, context, input ?? {}, existing);
  if (!isManager && geoChanged(existing, prepared)) {
    throw new UnitError('only the sales-head can change unit country, state, district, pincode or coordinates', 403);
  }
  assertUniqueName(all, prepared.name, existing.id);
  const moved = geoChanged(existing, prepared);
  const audit = masterAuditEntry({
    actorId: actor.id, actorName: actor.name, action: 'unit-edit', entityId: existing.id,
    label: prepared.name,
    detail: {
      customerId: context.id, name: prepared.name, region: prepared.region,
      before: { name: existing.name, region: existing.region, state: existing.state, district: existing.district },
      after: { name: prepared.name, region: prepared.region, state: prepared.state, district: prepared.district },
      geographyChanged: moved,
    },
  });
  await db.batch(logInBatch(db, [unitUpdateStatement(db, prepared, existing)], audit));
  await invalidateMasterDataCache();
  if (moved) await recomputeCustomerRegion(masterDb(), context.id).catch(() => null);
  return (await getUnit(context.id, existing.id))!;
}

export async function deleteCustomerUnit(
  customerId: string, unitId: string, actor: Actor, canDelete: boolean,
): Promise<{ id: string; name: string }> {
  if (!canDelete) throw new UnitError('only the sales-head can delete client units', 403);
  const { context } = await customerContext(customerId);
  const db = masterDb();
  if (!db) throw new UnitError('database not ready', 503);
  const existing = await getUnit(context.id, unitId);
  if (!existing) throw new UnitError('unit not found', 404);
  const refs = await unitReferenceCounts(db, existing.id);
  if (refs.total > 0) {
    throw new UnitError(
      `Unit "${existing.name}" is used by ${refs.total} enquiry/quote/order/visit record(s) — keep it (rename it instead)`,
      409,
    );
  }
  const audit = masterAuditEntry({
    actorId: actor.id, actorName: actor.name, action: 'unit-delete', entityId: existing.id,
    label: existing.name,
    detail: { customerId: context.id, name: existing.name, region: existing.region },
  });
  await db.batch(logInBatch(db, [unitDeleteStatement(db, context.id, existing.id)], audit));
  await invalidateMasterDataCache();
  return { id: existing.id, name: existing.name };
}

/** Import one customer's nested Units (upsert-only; missing units untouched). */
export async function importCustomerUnits(
  customerId: string, inputs: CustomerUnitInput[],
): Promise<{ created: number; updated: number; errors: string[] }> {
  const { context } = await customerContext(customerId);
  const db = masterDb();
  if (!db) throw new UnitError('database not ready', 503);
  const existing = await listUnitsForCustomer(context.id);
  const errors: string[] = [];
  let created = 0;
  let updated = 0;
  for (const raw of inputs) {
    const requestedName = cleanText(raw?.name, 120) || '(unnamed unit)';
    try {
      const wantedId = cleanText(raw?.id, 60);
      let target = wantedId ? existing.find((u) => u.id === wantedId) ?? null : null;
      if (wantedId && !target) {
        const owner: any = await db.prepare(
          `SELECT customerId FROM "CustomerUnit" WHERE id = ? LIMIT 1`,
        ).bind(wantedId).first().catch(() => null);
        if (owner && String(owner.customerId) !== context.id) {
          throw new UnitError(`Unit ID ${wantedId} belongs to another customer`, 409);
        }
      }
      if (!target) {
        const key = cleanText(raw?.name, 120).toLowerCase();
        target = existing.find((u) => u.name.toLowerCase() === key) ?? null;
      }
      const prepared = await prepareUnit(db, context, raw, target);
      assertUniqueName(existing, prepared.name, target?.id ?? '');
      if (target) {
        await updateUnitRow(db, prepared, target);
        const idx = existing.findIndex((u) => u.id === target!.id);
        if (idx >= 0) existing[idx] = { ...target, ...prepared, overrides: prepared.overrides };
        updated++;
      } else {
        await insertUnit(db, prepared);
        existing.push({
          id: prepared.id, customerId: prepared.customerId, name: prepared.name,
          country: prepared.country, state: prepared.state, district: prepared.district,
          pincode: prepared.pincode, latitude: prepared.latitude, longitude: prepared.longitude,
          region: prepared.region, zone: prepared.zone, overrides: prepared.overrides,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        });
        created++;
      }
    } catch (e: any) {
      errors.push(`"${requestedName}": ${e?.message || 'invalid unit'}`);
    }
  }
  return { created, updated, errors };
}
