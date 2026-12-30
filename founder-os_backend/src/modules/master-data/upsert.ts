// upsert.ts — the canonical Customer Master write for imports and creates.
//
// Split out of store.ts (400-line rule) and re-exported there, so callers keep
// importing from './store'. The founder's 2026-12-10 import rule: a matching
// id overwrites every field the FILE CARRIES (`ImportCustomer.present`), even
// when the carried value is empty; keys absent from the file keep the stored
// value. Business history, call logs and receivables are not columns here and
// can never be touched by this path.
import { getD1Database } from '../../shared/prisma-d1';
import { composeCustomerSearchText } from './search-text';
import type { ImportCustomer } from './types';

/** One prepared upsert. */
export function prepareUpsert(db: any, c: ImportCustomer): any {
  const iso = new Date().toISOString();
  const present = Array.isArray(c.present) ? new Set(c.present) : null;
  // No presence list = a manual/field-report create: every column is explicit.
  const carries = (field: string) => !present || present.has(field);
  const overwrite = (column: string, field: string) => (
    `${column} = CASE WHEN ${carries(field) ? 1 : 0} THEN excluded.${column} ELSE core_customer.${column} END`
  );

  // ONE column list drives both the placeholders and the bound values, so a
  // newly imported field can never silently shift the bind order.
  const cols = [
    'id', 'zohoCustomerId', 'region', 'zone', 'subArea', 'state', 'country', 'district', 'pincode',
    'displayName', 'companyName', 'customerType', 'customerTypesJson', 'extraJson', 'customerTypeBase',
    'customerTypeTag', 'status', 'contactPerson', 'designation', 'phonesJson', 'emailsJson',
    'secondaryContactsJson', 'shippingAddress', 'officeAddress', 'factoryAddress', 'latitude',
    'longitude', 'billingAddress', 'gstin', 'owner', 'pipelineStage', 'estimateCount',
    'lastEstimateDate', 'salesOrderCount', 'lastSalesOrderDate', 'cityZoho', 'cityVerified',
    'citySource', 'locationBasis', 'duplicateGroup', 'duplicateConfidence', 'suggestedAction',
    'notes', 'searchText', 'createdAt', 'updatedAt',
  ];

  const updates = [
    overwrite('region', 'region'),
    overwrite('zone', 'zone'),
    overwrite('subArea', 'subArea'),
    overwrite('state', 'state'),
    overwrite('country', 'country'),
    overwrite('district', 'district'),
    overwrite('pincode', 'pincode'),
    overwrite('displayName', 'company'),
    overwrite('companyName', 'company'),
    overwrite('customerType', 'customerTypes'),
    overwrite('customerTypesJson', 'customerTypes'),
    overwrite('customerTypeBase', 'customerTypes'),
    overwrite('customerTypeTag', 'customerTypes'),
    overwrite('status', 'status'),
    overwrite('contactPerson', 'contactPerson'),
    overwrite('designation', 'designation'),
    overwrite('phonesJson', 'phones'),
    overwrite('emailsJson', 'emails'),
    overwrite('secondaryContactsJson', 'secondaryContacts'),
    overwrite('shippingAddress', 'shippingAddress'),
    overwrite('officeAddress', 'officeAddress'),
    overwrite('factoryAddress', 'factoryAddress'),
    overwrite('latitude', 'latitude'),
    overwrite('longitude', 'longitude'),
    overwrite('billingAddress', 'billingAddress'),
    overwrite('gstin', 'gstin'),
    overwrite('owner', 'owner'),
    overwrite('pipelineStage', 'pipelineStage'),
    overwrite('estimateCount', 'estimateCount'),
    overwrite('lastEstimateDate', 'lastEstimateDate'),
    overwrite('salesOrderCount', 'salesOrderCount'),
    overwrite('lastSalesOrderDate', 'lastSalesOrderDate'),
    overwrite('cityZoho', 'cityZoho'),
    overwrite('cityVerified', 'cityVerified'),
    overwrite('citySource', 'citySource'),
    overwrite('locationBasis', 'locationBasis'),
    overwrite('duplicateGroup', 'duplicateGroup'),
    overwrite('duplicateConfidence', 'duplicateConfidence'),
    overwrite('suggestedAction', 'suggestedAction'),
    overwrite('notes', 'notes'),
    overwrite('extraJson', 'extra'),
    'searchText = excluded.searchText',
    'updatedAt = excluded.updatedAt',
  ];

  return db
    .prepare(
      `INSERT INTO core_customer (${cols.join(', ')})
       VALUES (${cols.map(() => '?').join(',')})
       ON CONFLICT(id) DO UPDATE SET
         ${updates.join(',\n         ')}`,
    )
    .bind(
      c.id, c.zohoCustomerId, c.region, c.zone, c.subArea, c.state, c.country, c.district ?? '',
      c.pincode, c.displayName, c.companyName, c.customerType, JSON.stringify(c.customerTypes ?? []),
      JSON.stringify(c.extra ?? {}), c.typeBase, c.typeTag, c.status,
      c.contactPerson, c.designation, JSON.stringify(c.phones), JSON.stringify(c.emails),
      JSON.stringify(c.secondaryContacts ?? []), c.shippingAddress, c.officeAddress,
      c.factoryAddress, c.latitude, c.longitude, c.billingAddress, c.gstin, c.owner,
      c.pipelineStage, c.estimateCount,
      c.lastEstimateDate || null, c.salesOrderCount, c.lastSalesOrderDate || null,
      c.cityZoho, c.cityVerified, c.citySource, c.locationBasis, c.duplicateGroup,
      c.duplicateConfidence, c.suggestedAction, c.notes ?? '',
      composeCustomerSearchText(c as unknown as Record<string, unknown>), iso, iso,
    );
}

/** Batch upsert (50 statements per D1 batch — same as the debtors bulk path;
 *  8.7k rows ≈ 175 round trips, so large imports are chunked per request). */
export async function upsertCustomers(customers: ImportCustomer[]): Promise<void> {
  const db = getD1Database();
  if (!db) throw new Error('database not ready');
  const CHUNK = 50;
  for (let i = 0; i < customers.length; i += CHUNK) {
    const batch = customers.slice(i, i + CHUNK).map((c) => prepareUpsert(db, c));
    await db.batch(batch);
  }
}
