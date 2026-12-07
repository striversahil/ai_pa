// create.ts — the ONE manual new-client path behind the Customer Master UI.
//
// The transformed Zoho extract remains the normal source of a client row. A
// manual row gets a synthetic MANUAL-<uuid> identity (core_customer requires a
// non-empty unique zohoCustomerId), lands through the same prepareUpsert
// validation as an import, and is audited as 'customer-create'. Creation is
// sales-head/root only, exactly like the JSON import and field-report create.
import { cacheDelPrefix } from '../../shared/cache';
import { customerTypeLabel, normalizeCustomerTypes } from './customer-schema';
import { canonicalCountry, resolveCustomerCountry } from './countries';
import { cleanBlock, cleanText, normalizeEmail, normalizeGstin, normalizePhone } from './parse';
import {
  getCustomerDetail, invalidateMasterDataCache, MasterDataError,
} from './service';
import { getAllowedTypeBases } from './type-bases';
import { insertAudit, masterDb, prepareUpsert } from './store';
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

function toImportCustomer(input: CreateCustomerInput, types: string[], id: string): ImportCustomer {
  const company = cleanText(input.companyName, 200);
  const city = cleanText(input.cityZoho, 80);
  const phones = (Array.isArray(input.phones) ? input.phones : []).map(normalizePhone).filter(Boolean).slice(0, 20);
  const emails = (Array.isArray(input.emails) ? input.emails : []).map(normalizeEmail).filter(Boolean).slice(0, 20);
  const state = cleanText(input.state, 80);
  const addresses = [
    input.billingAddress, input.shippingAddress, input.officeAddress, input.factoryAddress,
  ].map((address) => cleanBlock(address, 600));
  const explicitCountry = canonicalCountry(input.country);
  const country = explicitCountry || resolveCustomerCountry({
    zone: input.zone, state, typeTag: '', addresses, phones, emails,
  }).country;
  return {
    id,
    zohoCustomerId: id,
    region: '',
    zone: cleanText(input.zone, 40),
    subArea: '',
    state,
    country,
    pincode: cleanText(input.pincode, 12),
    displayName: company,
    companyName: company,
    customerType: customerTypeLabel(types, ''),
    customerTypes: types,
    typeBase: types[0] ?? '',
    typeTag: '',
    status: String(input.status ?? '').trim().toLowerCase().startsWith('inactive') ? 'Inactive' : 'Active',
    contactPerson: cleanText(input.contactPerson, 120),
    designation: cleanText(input.designation, 80),
    phones,
    emails,
    secondaryContacts: [],
    shippingAddress: cleanBlock(input.shippingAddress, 600),
    billingAddress: cleanBlock(input.billingAddress, 600),
    officeAddress: cleanBlock(input.officeAddress, 600),
    factoryAddress: cleanBlock(input.factoryAddress, 600),
    latitude: '',
    longitude: '',
    gstin: normalizeGstin(input.gstin),
    owner: '',
    pipelineStage: '',
    estimateCount: 0,
    lastEstimateDate: '',
    salesOrderCount: 0,
    lastSalesOrderDate: '',
    cityZoho: city,
    cityVerified: city,
    citySource: city ? 'manual' : '',
    locationBasis: city ? 'manual' : '',
    duplicateGroup: '',
    duplicateConfidence: '',
    suggestedAction: '',
    notes: cleanBlock(input.notes, 2000),
  };
}

export async function createCustomer(input: CreateCustomerInput, actor: Actor): Promise<MasterCustomerDetail> {
  const db = masterDb();
  if (!db) throw new MasterDataError('database not ready', 503);
  const company = cleanText(input.companyName, 200);
  if (!company) throw new MasterDataError('Company name is required', 400);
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
  const row = toImportCustomer(input, types, id);
  await db.batch([prepareUpsert(db, row)]);
  await insertAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: 'customer-create',
    entityId: id,
    detail: { source: 'manual', company, customerTypes: types, zone: row.zone, state: row.state, country: row.country, city: row.cityZoho },
  });
  await invalidateMasterDataCache();
  // A new client type re-maps the leaderboard's consumer/reseller split.
  try { await cacheDelPrefix('telecalling:dashboard'); } catch { /* non-fatal */ }
  return getCustomerDetail(id);
}
