// create.ts — the ONE manual new-client path behind the Customer Master UI.
//
// The transformed Zoho extract remains the normal source of a client row. A
// manual row gets a synthetic MANUAL-<uuid> identity (core_customer requires a
// non-empty unique zohoCustomerId), lands through the same prepareUpsert
// validation as an import, and is audited as 'customer-create'. Creation is
// sales-head/root only, exactly like the JSON import and field-report create.
import { cacheDelPrefix } from '../../shared/cache';
import { resolveClientLocation } from './location-resolve';
import { customerTypeLabel, normalizeCustomerTypes } from './customer-schema';
import { canonicalCountry } from './countries';
import { cleanBlock, cleanText, normalizeEmail, normalizeGstin } from './parse';
import { validateAccountMandatory } from './account-fields';
import {
  getCustomerDetail, invalidateMasterDataCache, MasterDataError,
} from './service';
import { getAllowedTypeBases } from './type-bases';
import { insertAudit, masterDb, prepareUpsert } from './store';
import { prepareUnit, prepareUnitInsert, UnitError, type PreparedUnit } from './units';
import type { CreateCustomerInput, ImportCustomer, MasterCustomerDetail } from './types';

type Actor = { id: string; name: string };

function manualId(): string {
  const uuid = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  return 'MANUAL-' + uuid;
}

/** Normalize the submitted type names against the live allowed vocabulary. */
async function cleanTypes(raw: unknown): Promise<string[]> {
  const requested = normalizeCustomerTypes(raw);
  if (requested.length === 0) throw new MasterDataError('Choose at least one client type', 400);
  const allowed = await getAllowedTypeBases();
  const canonical = new Map(allowed.map((entry) => [entry.base.toLowerCase(), entry.base]));
  const out: string[] = [];
  for (const type of requested) {
    const hit = canonical.get(type.toLowerCase());
    if (!hit) throw new MasterDataError('Unknown client type: ' + type, 400);
    out.push(hit);
  }
  return out;
}

function toImportCustomer(
  input: CreateCustomerInput, types: string[], id: string, region: string, zone: string,
  district: string, country: string, state: string, pincode: string, latitude: string, longitude: string,
  contactPerson: string, designation: string, phones: string[],
): ImportCustomer {
  const company = cleanText(input.companyName, 200);
  const emails = (Array.isArray(input.emails) ? input.emails : []).map(normalizeEmail).filter(Boolean).slice(0, 20);
  return {
    id,
    zohoCustomerId: id,
    region,
    zone,
    subArea: '',
    state,
    country,
    district,
    pincode: cleanText(pincode, 12),
    displayName: company,
    companyName: company,
    customerType: customerTypeLabel(types, ''),
    customerTypes: types,
    typeBase: types[0] ?? '',
    typeTag: '',
    status: String(input.status ?? '').trim().toLowerCase().startsWith('inactive') ? 'Inactive' : 'Active',
    contactPerson,
    designation,
    phones,
    emails,
    secondaryContacts: [],
    shippingAddress: cleanBlock(input.shippingAddress, 600),
    billingAddress: cleanBlock(input.billingAddress, 600),
    officeAddress: cleanBlock(input.officeAddress, 600),
    factoryAddress: cleanBlock(input.factoryAddress, 600),
    latitude: cleanText(latitude, 20),
    longitude: cleanText(longitude, 20),
    gstin: normalizeGstin(input.gstin),
    owner: '',
    pipelineStage: '',
    estimateCount: 0,
    lastEstimateDate: '',
    salesOrderCount: 0,
    lastSalesOrderDate: '',
    cityZoho: '',
    cityVerified: '',
    citySource: '',
    locationBasis: '',
    duplicateGroup: '',
    duplicateConfidence: '',
    suggestedAction: '',
    notes: cleanBlock(input.notes, 2000),
  };
}

export async function createCustomer(input: CreateCustomerInput, actor: Actor): Promise<MasterCustomerDetail> {
  const db = masterDb();
  if (!db) throw new MasterDataError('database not ready', 503);
  const required = validateAccountMandatory({
    companyName: input.companyName,
    contactPerson: input.contactPerson,
    designation: input.designation,
    phones: input.phones,
    state: input.state,
  });
  if (!required.ok) throw new MasterDataError(required.message, 400);
  const { companyName: company, contactPerson, designation, phones, state: requiredState } = required.value;
  const emails = (Array.isArray(input.emails) ? input.emails : []).map(normalizeEmail).filter(Boolean).slice(0, 20);
  const country = canonicalCountry(input.country) || 'India';
  const location = await resolveClientLocation(db, {
    country, state: requiredState, district: input.district ?? '', pincode: input.pincode ?? '',
    latitude: input.latitude ?? '', longitude: input.longitude ?? '',
  });
  if (!location.ok) {
    let message = location.message;
    if (location.code === 'district_required') message = 'District / city is required for this state';
    if (location.code === 'district_unknown') message = 'Choose a district from the Sales region district map';
    throw new MasterDataError(message, 400);
  }
  const { state, district, pincode, latitude, longitude, region, zone } = location;
  const types = await cleanTypes(input.customerTypes);
  const duplicate: any = await db.prepare(
    'SELECT "id", "companyName" FROM core_customer WHERE LOWER(TRIM("companyName")) = LOWER(TRIM(?)) ' +
    "AND status <> 'DELETED' LIMIT 1",
  ).bind(company).first();
  if (duplicate) {
    throw new MasterDataError(
      'A client named "' + String(duplicate.companyName ?? company) + '" already exists in Customer Master',
      409,
    );
  }
  const id = manualId();
  const row = toImportCustomer(input, types, id, region, zone, district, country, state, pincode, latitude, longitude,
    contactPerson, designation, phones);
  // Optional units created atomically with the client; each owns its own
  // geography/region and validates against the same shared client types.
  const rawUnits = Array.isArray(input.units) ? input.units : [];
  if (rawUnits.length > 20) throw new MasterDataError('at most 20 units per client', 400);
  const preparedUnits: PreparedUnit[] = [];
  const seenNames = new Set<string>();
  for (const raw of rawUnits) {
    const prepared = await prepareUnit(db, { id, country, customerTypes: types }, raw, null);
    if (seenNames.has(prepared.nameKey)) {
      throw new UnitError(`A unit named "${prepared.name}" appears twice`, 400);
    }
    seenNames.add(prepared.nameKey);
    preparedUnits.push(prepared);
  }
  await db.batch([
    prepareUpsert(db, row),
    ...preparedUnits.map((unit) => prepareUnitInsert(db, unit)),
  ]);
  await insertAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: 'customer-create',
    entityId: id,
    detail: {
      source: 'manual', company, customerTypes: types, zone: row.zone, state: row.state,
      district: row.district, region: row.region, country: row.country,
      units: preparedUnits.map((u) => ({ id: u.id, name: u.name, region: u.region })),
    },
  });
  await invalidateMasterDataCache();
  // A new client type re-maps the leaderboard's consumer/reseller split.
  try { await cacheDelPrefix('telecalling:dashboard'); } catch { /* non-fatal */ }
  return getCustomerDetail(id);
}
