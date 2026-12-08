// store.ts — persistence for the customer master (D1, raw SQL).
//
// Worker-only module: the master table is a new surface, and Express is frozen
// (founder decision), so there is no Prisma-shim path to maintain. Reads are
// keyset-paginated because D1 caps rows per query; the dashboard payload is
// KV-cached (service.ts), so this cost is paid once per cache window.
import { getD1Database } from '../../shared/prisma-d1';
import { writeLog } from '../../shared/core-log';
import type { ImportCustomer, MasterDataAuditEntry, MasterRegion, DuplicateReview } from './types';
import { toRegion } from './parse';

/** D1 binding (null outside the Worker / before initD1). */
export function masterDb(): any {
  return getD1Database();
}

export const LIST_COLUMNS = [
  'id', 'zohoCustomerId', 'region', 'zone', 'subArea', 'state', 'country', 'district', 'pincode',
  'displayName', 'companyName', 'customerType', 'customerTypesJson', 'customerTypeBase', 'customerTypeTag',
  'status', 'contactPerson', 'designation', 'phonesJson', 'emailsJson', 'gstin', 'owner',
  'pipelineStage', 'estimateCount', 'lastEstimateDate', 'salesOrderCount', 'lastSalesOrderDate',
  'cityZoho', 'cityVerified', 'duplicateGroup', 'duplicateConfidence', 'suggestedAction',
  'duplicateReview', 'notes', 'secondaryContactsJson', 'shippingAddress', 'billingAddress',
  'officeAddress', 'factoryAddress', 'latitude', 'longitude',
].join(', ');

const DETAIL_COLUMNS = `${LIST_COLUMNS}, extraJson, citySource, locationBasis, reviewedBy, reviewedAt, updatedAt, business_history`;

/** Every live customer row, keyset-paginated on the primary key (D1 row caps).
 *  Tombstones (`status='DELETED'`) are excluded: deletes tombstone instead of
 *  removing rows, so the book only ever renders live rows. */
export async function listAllCustomers(): Promise<any[]> {
  const db = masterDb();
  if (!db) return [];
  const out: any[] = [];
  let cursor = '';
  for (let page = 0; page < 40; page++) {
    const res = await db
      .prepare(`SELECT ${LIST_COLUMNS} FROM core_customer WHERE id > ? AND ${LIVE_WHERE} ORDER BY id LIMIT 500`)
      .bind(cursor)
      .all();
    const rows: any[] = res?.results ?? [];
    if (rows.length === 0) break;
    out.push(...rows);
    cursor = String(rows[rows.length - 1]?.id ?? '');
    if (rows.length < 500) break;
  }
  return out;
}

export async function listRegions(): Promise<MasterRegion[]> {
  const db = masterDb();
  if (!db) return [];
  const res = await db.prepare('SELECT * FROM MasterRegion ORDER BY region').all();
  return (res?.results ?? []).map(toRegion);
}

export async function getCustomerRow(id: string): Promise<any | null> {
  const db = masterDb();
  if (!db) return null;
  const row = await db.prepare(`SELECT ${DETAIL_COLUMNS} FROM core_customer WHERE id = ? AND ${LIVE_WHERE}`).bind(id).first();
  return row ?? null;
}

/** Existing live ids — lets an import report inserted vs updated without
 *  guessing. Tombstones excluded: a revived id reports as inserted, exactly
 *  like the old hard-delete behavior. */
export async function listCustomerIds(): Promise<Set<string>> {
  const db = masterDb();
  if (!db) return new Set();
  const res = await db.prepare(`SELECT id FROM core_customer WHERE ${LIVE_WHERE}`).all();
  return new Set(((res?.results ?? []) as any[]).map((r) => String(r.id)));
}

export async function countCustomers(): Promise<number> {
  const db = masterDb();
  if (!db) return 0;
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM core_customer WHERE ${LIVE_WHERE}`).first();
  return Number((row as any)?.n ?? 0) || 0;
}

/** Live-book predicate: tombstones (`status='DELETED'`) are excluded everywhere
 *  the book renders. Deletes tombstone instead of removing rows (collapse
 *  0136), so every read carries this filter — book membership is identical to
 *  the old hard-delete behavior. */
export const LIVE_WHERE = `("status" IS NULL OR "status" <> 'DELETED')`;

// ── Writes ──────────────────────────────────────────────────────────────────

/** Column whitelist: patch key → MasterCustomer column. Anything else is
 *  ignored, so a crafted PATCH can never touch Zoho counters or the audit
 *  trail. `phones`/`emails` land in their JSON columns. */
export const PATCH_COLUMNS: Record<string, string> = {
  companyName: 'companyName',
  contactPerson: 'contactPerson',
  designation: 'designation',
  phones: 'phonesJson',
  emails: 'emailsJson',
  gstin: 'gstin',
  pincode: 'pincode',
  zone: 'zone',
  cityZoho: 'cityZoho',
  cityVerified: 'cityVerified',
  shippingAddress: 'shippingAddress',
  billingAddress: 'billingAddress',
  officeAddress: 'officeAddress',
  factoryAddress: 'factoryAddress',
  latitude: 'latitude',
  longitude: 'longitude',
  secondaryContacts: 'secondaryContactsJson',
  status: 'status',
  notes: 'notes',
  region: 'region',
  subArea: 'subArea',
  state: 'state',
  country: 'country',
  district: 'district',
  customerType: 'customerType',
  customerTypes: 'customerTypesJson',
  extra: 'extraJson',
  customerTypeBase: 'customerTypeBase',
  customerTypeTag: 'customerTypeTag',
};

/** Fields that reassign ownership / geography — sales-head only. */
export const MANAGER_ONLY_FIELDS = new Set(['region', 'subArea', 'state', 'country', 'district']);

export function patchToColumns(patch: Record<string, unknown>): { columns: string[]; values: any[] } {
  const columns: string[] = [];
  const values: any[] = [];
  for (const [key, column] of Object.entries(PATCH_COLUMNS)) {
    if (!(key in patch)) continue;
    const raw = (patch as any)[key];
    let value: any;
    if (key === 'phones') value = JSON.stringify(Array.isArray(raw) ? raw.map(String).filter(Boolean) : []);
    else if (key === 'emails') value = JSON.stringify(Array.isArray(raw) ? raw.map(String).filter(Boolean) : []);
    else if (key === 'secondaryContacts') {
      const list = Array.isArray(raw) ? raw : [];
      value = JSON.stringify(list.map((c: any) => ({
        name: String(c?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
        designation: String(c?.designation ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
        phones: Array.isArray(c?.phones) ? c.phones.map(String).filter(Boolean).slice(0, 20) : [],
      })).filter((c) => c.name || c.phones.length).slice(0, 10));
    }
    else if (key === 'customerTypes') value = JSON.stringify(Array.isArray(raw) ? raw.map(String).filter(Boolean) : []);
    else if (key === 'extra') value = JSON.stringify(raw && typeof raw === 'object' ? raw : {});
    else value = raw === null || raw === undefined ? '' : String(raw);
    columns.push(column);
    values.push(value);
  }
  return { columns, values };
}

export async function updateCustomerRow(
  id: string,
  columns: string[],
  values: any[],
  actor?: { id: string; reason: string },
): Promise<void> {
  const db = masterDb();
  if (!db) throw new Error('database not ready');
  const sets = columns.map((c) => `${c} = ?`);
  sets.push('updatedAt = ?');
  // Unification stamp: who wrote + why (collapse 0136). Set on every edit so
  // the book carries its own audit trail instead of a side table.
  sets.push('actorId = ?', 'actorReason = ?');
  const iso = new Date().toISOString();
  await db
    .prepare(`UPDATE core_customer SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...values, iso, actor?.id ?? '', actor?.reason ?? '', id)
    .run();
}

export async function markDuplicateGroupRow(group: string, review: DuplicateReview, actor: string): Promise<number> {
  const db = masterDb();
  if (!db) throw new Error('database not ready');
  const iso = new Date().toISOString();
  const res = await db
    .prepare(
      `UPDATE core_customer
         SET duplicateReview = ?, reviewedBy = ?, reviewedAt = ?, updatedAt = ?,
             actorId = ?, actorReason = 'duplicate-review'
       WHERE duplicateGroup = ?`,
    )
    .bind(review, review === 'open' ? '' : actor, review === 'open' ? null : iso, iso, review === 'open' ? '' : actor, group)
    .run();
  return Number(res?.meta?.changes ?? res?.changes ?? 0) || 0;
}

/** Tombstone delete — managers only (service guards pipeline rows). The row
 *  stays with `status='DELETED'` + `tombstonedAt` (never row-deleted), so
 *  history and audit survive; every book read excludes tombstones via
 *  LIVE_WHERE, so the served book is identical to the old hard-delete. The
 *  Zoho re-import will NOT resurrect the row (upsert matches on id; a
 *  tombstoned id present in a future extract revives it — same as the old
 *  behavior where a carried id re-inserted). */
export async function deleteCustomerRow(id: string, actor?: { id: string; reason: string }): Promise<boolean> {
  const db = masterDb();
  if (!db) throw new Error('database not ready');
  const iso = new Date().toISOString();
  const res = await db
    .prepare(
      `UPDATE core_customer
         SET status = 'DELETED', tombstonedAt = ?, actorId = ?, actorReason = ?, updatedAt = ?
       WHERE id = ? AND ${LIVE_WHERE}`,
    )
    .bind(iso, actor?.id ?? '', actor?.reason ?? 'delete', iso, id)
    .run();
  return (Number((res as any)?.meta?.changes ?? (res as any)?.changes ?? 0) || 0) > 0;
}

/** Upsert one customer (source columns only — local review survives; notes are
 *  seeded only when the stored row has none, so hand-written notes always win
 *  while lead imports still land their requirement text on fresh rows).
 *
 *  Hand-kept fields — the type tag, the verified city (+ its source and basis) —
 *  are updated only when the file actually carries them. A Zoho export has no
 *  such columns, so a re-import used to blank every tag and verification the
 *  team had typed by hand. The district is not written here at all. */
export function prepareUpsert(db: any, c: ImportCustomer): any {
  const iso = new Date().toISOString();
  // ONE column list drives both the placeholders and the bound values, so a
  // newly imported field can never silently shift the bind order.
  const cols = [
    'id', 'zohoCustomerId', 'region', 'zone', 'subArea', 'state', 'country', 'pincode', 'displayName',
    'companyName', 'customerType', 'customerTypesJson', 'extraJson', 'customerTypeBase',
    'customerTypeTag', 'status', 'contactPerson', 'designation', 'phonesJson', 'emailsJson',
    'secondaryContactsJson', 'shippingAddress', 'officeAddress', 'factoryAddress', 'latitude',
    'longitude', 'billingAddress', 'gstin', 'owner', 'pipelineStage', 'estimateCount',
    'lastEstimateDate', 'salesOrderCount', 'lastSalesOrderDate', 'cityZoho', 'cityVerified',
    'citySource', 'locationBasis', 'duplicateGroup', 'duplicateConfidence', 'suggestedAction',
    'notes', 'createdAt', 'updatedAt',
  ];
  return db
    .prepare(
      `INSERT INTO core_customer (${cols.join(', ')})
       VALUES (${cols.map(() => '?').join(',')})
       ON CONFLICT(id) DO UPDATE SET
         region = excluded.region, zone = excluded.zone, subArea = excluded.subArea,
         state = excluded.state,
         country = CASE WHEN excluded.country IN ('', 'Unknown')
                         AND core_customer.country NOT IN ('', 'Unknown')
                        THEN core_customer.country ELSE excluded.country END,
         pincode = excluded.pincode, displayName = excluded.displayName,
         companyName = excluded.companyName, customerType = excluded.customerType,
         customerTypesJson = CASE WHEN core_customer.customerTypesJson IS NULL
                                    OR core_customer.customerTypesJson IN ('', '[]')
                                  THEN excluded.customerTypesJson
                                  ELSE core_customer.customerTypesJson END,
         customerTypeBase = excluded.customerTypeBase,
         status = excluded.status, contactPerson = excluded.contactPerson,
         designation = excluded.designation, phonesJson = excluded.phonesJson,
         emailsJson = excluded.emailsJson,
         secondaryContactsJson = CASE WHEN excluded.secondaryContactsJson IN ('', '[]')
           THEN core_customer.secondaryContactsJson ELSE excluded.secondaryContactsJson END,
         shippingAddress = CASE WHEN excluded.shippingAddress = ''
           THEN core_customer.shippingAddress ELSE excluded.shippingAddress END,
         officeAddress = CASE WHEN excluded.officeAddress = ''
           THEN core_customer.officeAddress ELSE excluded.officeAddress END,
         factoryAddress = CASE WHEN excluded.factoryAddress = ''
           THEN core_customer.factoryAddress ELSE excluded.factoryAddress END,
         latitude = CASE WHEN excluded.latitude = ''
           THEN core_customer.latitude ELSE excluded.latitude END,
         longitude = CASE WHEN excluded.longitude = ''
           THEN core_customer.longitude ELSE excluded.longitude END,
         billingAddress = CASE WHEN excluded.billingAddress = ''
           THEN core_customer.billingAddress ELSE excluded.billingAddress END,
         gstin = excluded.gstin, owner = excluded.owner, pipelineStage = excluded.pipelineStage,
         estimateCount = excluded.estimateCount, lastEstimateDate = excluded.lastEstimateDate,
         salesOrderCount = excluded.salesOrderCount, lastSalesOrderDate = excluded.lastSalesOrderDate,
         cityZoho = excluded.cityZoho,
         cityVerified = CASE WHEN excluded.cityVerified = '' THEN core_customer.cityVerified
                             ELSE excluded.cityVerified END,
         citySource = CASE WHEN excluded.citySource = '' THEN core_customer.citySource
                           ELSE excluded.citySource END,
         locationBasis = CASE WHEN excluded.locationBasis = '' THEN core_customer.locationBasis
                             ELSE excluded.locationBasis END,
         customerTypeTag = CASE WHEN excluded.customerTypeTag = '' THEN core_customer.customerTypeTag
                                ELSE excluded.customerTypeTag END,
         duplicateGroup = excluded.duplicateGroup,
         duplicateConfidence = excluded.duplicateConfidence,
         suggestedAction = excluded.suggestedAction,
         notes = CASE WHEN core_customer.notes IS NULL OR core_customer.notes = ''
                      THEN excluded.notes ELSE core_customer.notes END,
         updatedAt = excluded.updatedAt`,
    )
    .bind(
      c.id, c.zohoCustomerId, c.region, c.zone, c.subArea, c.state, c.country, c.pincode,
      c.displayName, c.companyName, c.customerType, JSON.stringify(c.customerTypes ?? []), '{}',
      c.typeBase, c.typeTag, c.status,
      c.contactPerson, c.designation, JSON.stringify(c.phones), JSON.stringify(c.emails),
      JSON.stringify(c.secondaryContacts ?? []), c.shippingAddress, c.officeAddress,
      c.factoryAddress, c.latitude, c.longitude, c.billingAddress, c.gstin, c.owner,
      c.pipelineStage, c.estimateCount,
      c.lastEstimateDate || null, c.salesOrderCount, c.lastSalesOrderDate || null,
      c.cityZoho, c.cityVerified, c.citySource, c.locationBasis, c.duplicateGroup,
      c.duplicateConfidence, c.suggestedAction, c.notes ?? '', iso, iso,
    );
}

/** Batch upsert (chunks of 20 — well under D1 per-batch limits). */
export async function upsertCustomers(customers: ImportCustomer[]): Promise<void> {
  const db = masterDb();
  if (!db) throw new Error('database not ready');
  const CHUNK = 20;
  for (let i = 0; i < customers.length; i += CHUNK) {
    const batch = customers.slice(i, i + CHUNK).map((c) => prepareUpsert(db, c));
    await db.batch(batch);
  }
}

export async function upsertRegions(regions: MasterRegion[]): Promise<void> {
  const db = masterDb();
  if (!db?.batch || regions.length === 0) return;
  const iso = new Date().toISOString();
  await db.batch(
    regions.map((r) =>
      db
        .prepare(
          `INSERT INTO MasterRegion (region, zone, coverage, salesPerson, allottedName, createdAt, updatedAt)
           VALUES (?,?,?,?,?,?,?)
           ON CONFLICT(region) DO UPDATE SET
             zone = excluded.zone, coverage = excluded.coverage,
             salesPerson = excluded.salesPerson, allottedName = excluded.allottedName,
             updatedAt = excluded.updatedAt`,
        )
        .bind(r.region, r.zone, r.coverage, r.salesPerson, r.allottedName, iso, iso),
    ),
  );
}

/** Customer Master audit → the shared core_log (mig 0218; MasterDataAudit is
 *  now a read-only view of it). `refLabel` carries the client name so the
 *  trail reads without a join. */
export async function insertAudit(entry: MasterDataAuditEntry): Promise<void> {
  await writeLog(masterDb(), {
    domain: 'master-data',
    entityType: auditEntityType(entry.action),
    entityId: entry.entityId,
    refLabel: entry.label ?? '',
    action: entry.action,
    actorId: entry.actorId,
    actorName: entry.actorName,
    note: entry.note ?? null,
    changes: (entry.detail ?? {}) as Record<string, unknown>,
  });
}

function auditEntityType(action: string): string {
  if (action.startsWith('editor-')) return 'user';
  if (action === 'customer-schema') return 'customer-schema';
  if (action === 'duplicate-review') return 'duplicate-group';
  if (action === 'import' || action === 'wipe') return 'book';
  return 'customer';
}

/** Last import/edit stamp for the header ("updated X ago"). */
export async function lastAuditAt(): Promise<string> {
  const db = masterDb();
  if (!db) return '';
  const row = await db.prepare('SELECT MAX(createdAt) AS at FROM MasterDataAudit').first();
  return String((row as any)?.at ?? '');
}

// Per-type additional-information schemas live in their own file to keep this
// one under the 400-line cap; re-exported so callers keep importing ./store.
export {
  listCustomerTypeSchemaRows, getCustomerTypeSchemaRow, upsertCustomerTypeSchemaRow,
  countCustomersWithType, deleteCustomerTypeSchemaRow,
} from "./store-schemas";
