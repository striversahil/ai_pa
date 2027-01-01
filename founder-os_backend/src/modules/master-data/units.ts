// units.ts — Customer Master physical units/locations (mig 0295).
//
// One customer may have several units. Client types/status/business history
// stay company-level; unit overrides are nullable (NULL = inherit company
// default, ''/[]/{} = explicit blank). Unit geography + derived region are
// unit-owned and required — there is NO company fallback region when a
// customer has units. Pure validation + raw-D1 persistence (no cache/audit
// invalidation here; service.ts orchestrates those).
import type {
  CustomerUnit, CustomerUnitInput, CustomerUnitOverrides, MasterContact,
} from './types';
import {
  cleanBlock, cleanText, normalizeEmail, normalizeGstin, normalizePhone, parseJsonList, uniqueList,
} from './parse';
import { listTypeSchemas } from './type-bases';
import { normalizeExtraValues, sectionsForTypes } from './customer-schema';
import { resolveClientLocation } from './location-resolve';
import { getD1Database } from '../../shared/prisma-d1';

type Db = any;

export class UnitError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface UnitCustomerContext {
  id: string;
  country: string;
  customerTypes: string[];
}

export interface PreparedUnit {
  id: string;
  customerId: string;
  name: string;
  nameKey: string;
  overrides: CustomerUnitOverrides;
  country: string;
  state: string;
  district: string;
  pincode: string;
  latitude: string;
  longitude: string;
  region: string;
  zone: string;
}

const has = (obj: any, key: string): boolean => !!obj && Object.prototype.hasOwnProperty.call(obj, key);

function nullableJson<T>(raw: unknown, fallback: T): T | null {
  if (raw === null || raw === undefined) return null;
  try {
    const parsed = JSON.parse(String(raw));
    return (Array.isArray(fallback) ? Array.isArray(parsed) : parsed && typeof parsed === 'object' && !Array.isArray(parsed))
      ? parsed as T
      : fallback;
  } catch {
    return fallback;
  }
}

function cleanContacts(raw: unknown): MasterContact[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((c: any) => ({
      name: cleanText(c?.name, 120),
      designation: cleanText(c?.designation, 80),
      phones: uniqueList((Array.isArray(c?.phones) ? c.phones : []).map(normalizePhone).filter(Boolean)).slice(0, 20),
      emails: uniqueList((Array.isArray(c?.emails) ? c.emails : []).map(normalizeEmail).filter(Boolean)).slice(0, 20),
    }))
    .filter((c) => c.name || c.phones.length > 0 || c.emails.length > 0)
    .slice(0, 10);
}

function overrideString(input: any, key: string, current: string | null, max: number, block = false): string | null {
  if (!has(input, key)) return current;
  const raw = input[key];
  if (raw === null || raw === undefined) return null;
  return block ? cleanBlock(raw, max) : cleanText(raw, max);
}

function overrideList(input: any, key: string, current: string[] | null, kind: 'phone' | 'email'): string[] | null {
  if (!has(input, key)) return current;
  const raw = input[key];
  if (raw === null || raw === undefined) return null;
  const list = Array.isArray(raw) ? raw : [];
  const norm = list.map(kind === 'phone' ? normalizePhone : normalizeEmail).filter(Boolean);
  return uniqueList(norm).slice(0, 20);
}

function overrideContacts(input: any, current: MasterContact[] | null): MasterContact[] | null {
  if (!has(input, 'secondaryContacts')) return current;
  const raw = input.secondaryContacts;
  if (raw === null || raw === undefined) return null;
  return cleanContacts(raw);
}

function overrideExtra(input: any, current: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!has(input, 'extra')) return current;
  const raw = input.extra;
  if (raw === null || raw === undefined) return null;
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}

function rowOverrides(row: any): CustomerUnitOverrides {
  const text = (key: string, max: number, block = false): string | null => {
    if (row?.[key] === null || row?.[key] === undefined) return null;
    return block ? cleanBlock(row[key], max) : cleanText(row[key], max);
  };
  const list = (key: string, kind: 'phone' | 'email'): string[] | null => {
    const parsed = nullableJson<string[]>(row?.[key], []);
    if (parsed === null) return null;
    return uniqueList((Array.isArray(parsed) ? parsed : [])
      .map(kind === 'phone' ? normalizePhone : normalizeEmail).filter(Boolean)).slice(0, 20);
  };
  const contacts = nullableJson<MasterContact[]>(row?.secondaryContactsJson, []);
  const extra = nullableJson<Record<string, unknown>>(row?.extraJson, {});
  return {
    contactPerson: text('contactPerson', 120),
    designation: text('designation', 80),
    phones: list('phonesJson', 'phone'),
    emails: list('emailsJson', 'email'),
    secondaryContacts: contacts === null ? null : cleanContacts(contacts),
    gstin: text('gstin', 20),
    notes: text('notes', 2000, true),
    shippingAddress: text('shippingAddress', 600, true),
    billingAddress: text('billingAddress', 600, true),
    officeAddress: text('officeAddress', 600, true),
    factoryAddress: text('factoryAddress', 600, true),
    extra,
  };
}

export function parseUnitRow(row: any): CustomerUnit {
  return {
    id: String(row?.id ?? ''),
    customerId: String(row?.customerId ?? ''),
    name: cleanText(row?.name, 120),
    country: cleanText(row?.country, 80),
    state: cleanText(row?.state, 80),
    district: cleanText(row?.district, 80),
    pincode: cleanText(row?.pincode, 12),
    latitude: cleanText(row?.latitude, 20),
    longitude: cleanText(row?.longitude, 20),
    region: cleanText(row?.region, 8),
    zone: cleanText(row?.zone, 40),
    overrides: rowOverrides(row),
    createdAt: String(row?.createdAt ?? ''),
    updatedAt: String(row?.updatedAt ?? ''),
  };
}

export async function listUnitsForCustomer(customerId: string): Promise<CustomerUnit[]> {
  const db = getD1Database() as Db;
  if (!db || !customerId) return [];
  const res: any = await db.prepare(
    `SELECT * FROM "CustomerUnit" WHERE customerId = ? ORDER BY name COLLATE NOCASE, id`,
  ).bind(customerId).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map(parseUnitRow);
}

export async function listUnitsForCustomers(customerIds: string[]): Promise<Map<string, CustomerUnit[]>> {
  const out = new Map<string, CustomerUnit[]>();
  const ids = [...new Set(customerIds.map((id) => String(id ?? '').trim()).filter(Boolean))];
  const db = getD1Database() as Db;
  if (!db || ids.length === 0) return out;
  for (let i = 0; i < ids.length; i += 100) {
    const slice = ids.slice(i, i + 100);
    const res: any = await db.prepare(
      `SELECT * FROM "CustomerUnit" WHERE customerId IN (${slice.map(() => '?').join(',')})
        ORDER BY customerId, name COLLATE NOCASE, id`,
    ).bind(...slice).all().catch(() => ({ results: [] }));
    for (const row of (res?.results ?? []) as any[]) {
      const unit = parseUnitRow(row);
      const list = out.get(unit.customerId) ?? [];
      list.push(unit);
      out.set(unit.customerId, list);
    }
  }
  return out;
}

export async function getUnit(customerId: string, unitId: string): Promise<CustomerUnit | null> {
  const db = getD1Database() as Db;
  if (!db || !customerId || !unitId) return null;
  const row: any = await db.prepare(
    `SELECT * FROM "CustomerUnit" WHERE customerId = ? AND id = ? LIMIT 1`,
  ).bind(customerId, unitId).first().catch(() => null);
  return row ? parseUnitRow(row) : null;
}

function normalizeOverrides(input: CustomerUnitInput, existing: CustomerUnitOverrides | null): CustomerUnitOverrides {
  const cur = existing ?? {
    contactPerson: null, designation: null, phones: null, emails: null, secondaryContacts: null,
    gstin: null, notes: null, shippingAddress: null, billingAddress: null, officeAddress: null,
    factoryAddress: null, extra: null,
  };
  const gstin = has(input, 'gstin')
    ? (input.gstin === null || input.gstin === undefined ? null : normalizeGstin(input.gstin))
    : cur.gstin;
  return {
    contactPerson: overrideString(input, 'contactPerson', cur.contactPerson, 120),
    designation: overrideString(input, 'designation', cur.designation, 80),
    phones: overrideList(input, 'phones', cur.phones, 'phone'),
    emails: overrideList(input, 'emails', cur.emails, 'email'),
    secondaryContacts: overrideContacts(input, cur.secondaryContacts),
    gstin,
    notes: overrideString(input, 'notes', cur.notes, 2000, true),
    shippingAddress: overrideString(input, 'shippingAddress', cur.shippingAddress, 600, true),
    billingAddress: overrideString(input, 'billingAddress', cur.billingAddress, 600, true),
    officeAddress: overrideString(input, 'officeAddress', cur.officeAddress, 600, true),
    factoryAddress: overrideString(input, 'factoryAddress', cur.factoryAddress, 600, true),
    extra: overrideExtra(input, cur.extra),
  };
}

/** Validate one unit input against the customer's shared types + geography,
 *  returning the canonical row-ready values. `existing` = patch semantics. */
export async function prepareUnit(
  db: Db,
  customer: UnitCustomerContext,
  input: CustomerUnitInput,
  existing?: CustomerUnit | null,
): Promise<PreparedUnit> {
  const name = cleanText(has(input, 'name') ? input.name : existing?.name, 120);
  if (!name) throw new UnitError('Unit name is required', 400);
  const country = cleanText(
    has(input, 'country') ? input.country : existing?.country ?? customer.country ?? 'India', 80,
  ) || 'India';
  const state = cleanText(has(input, 'state') ? input.state : existing?.state, 80);
  const district = cleanText(has(input, 'district') ? input.district : existing?.district, 80);
  const pincode = cleanText(has(input, 'pincode') ? input.pincode : existing?.pincode, 12).replace(/\s+/g, '');
  const latitude = cleanText(has(input, 'latitude') ? input.latitude : existing?.latitude, 20);
  const longitude = cleanText(has(input, 'longitude') ? input.longitude : existing?.longitude, 20);
  const location = await resolveClientLocation(db, {
    country, state, district, pincode, latitude, longitude,
  });
  if (!location.ok) throw new UnitError(`Unit "${name}": ${location.message}`, 400);
  const overrides = normalizeOverrides(input, existing?.overrides ?? null);
  if (overrides.extra !== null) {
    const schemas = await listTypeSchemas();
    const checked = normalizeExtraValues(
      sectionsForTypes(schemas, customer.customerTypes), overrides.extra, { enforceRequired: false },
    );
    if (checked.errors.length > 0) {
      throw new UnitError(`Unit "${name}": ${checked.errors.join(' · ')}`, 400);
    }
    overrides.extra = checked.values;
  }
  return {
    id: cleanText(has(input, 'id') ? input.id : existing?.id, 60) || crypto.randomUUID(),
    customerId: customer.id,
    name,
    nameKey: name.toLowerCase(),
    overrides,
    country,
    state: location.state,
    district: location.district,
    pincode: location.pincode,
    latitude: location.latitude,
    longitude: location.longitude,
    region: location.region,
    zone: location.zone,
  };
}

const UNIT_COLUMNS = [
  'id', 'customerId', 'name', 'nameKey', 'contactPerson', 'designation', 'phonesJson', 'emailsJson',
  'secondaryContactsJson', 'gstin', 'notes', 'shippingAddress', 'billingAddress', 'officeAddress',
  'factoryAddress', 'extraJson', 'country', 'state', 'district', 'pincode', 'latitude', 'longitude',
  'region', 'zone', 'createdAt', 'updatedAt',
];

function unitBinds(unit: PreparedUnit, createdAt: string, updatedAt: string): unknown[] {
  const o = unit.overrides;
  const jsonOrNull = (v: unknown) => (v === null ? null : JSON.stringify(v));
  return [
    unit.id, unit.customerId, unit.name, unit.nameKey,
    o.contactPerson, o.designation, jsonOrNull(o.phones), jsonOrNull(o.emails),
    jsonOrNull(o.secondaryContacts), o.gstin, o.notes, o.shippingAddress, o.billingAddress,
    o.officeAddress, o.factoryAddress, jsonOrNull(o.extra), unit.country, unit.state, unit.district,
    unit.pincode, unit.latitude, unit.longitude, unit.region, unit.zone, createdAt, updatedAt,
  ];
}

/** Prepared INSERT statement for createCustomer's atomic batch. */
export function prepareUnitInsert(db: Db, unit: PreparedUnit, at = new Date().toISOString()): Db {
  return db.prepare(
    `INSERT INTO "CustomerUnit" (${UNIT_COLUMNS.join(', ')}) VALUES (${UNIT_COLUMNS.map(() => '?').join(',')})`,
  ).bind(...unitBinds(unit, at, at));
}

export async function insertUnit(db: Db, unit: PreparedUnit): Promise<void> {
  await prepareUnitInsert(db, unit).run();
}

export function unitUpdateStatement(db: Db, unit: PreparedUnit, existing: CustomerUnit): Db {
  const at = new Date().toISOString();
  const b = unitBinds(unit, existing.createdAt, at);
  return db.prepare(
    `UPDATE "CustomerUnit" SET name = ?, nameKey = ?, contactPerson = ?, designation = ?,
       phonesJson = ?, emailsJson = ?, secondaryContactsJson = ?, gstin = ?, notes = ?,
       shippingAddress = ?, billingAddress = ?, officeAddress = ?, factoryAddress = ?,
       extraJson = ?, country = ?, state = ?, district = ?, pincode = ?, latitude = ?,
       longitude = ?, region = ?, zone = ?, updatedAt = ?
     WHERE id = ? AND customerId = ?`,
  ).bind(
    b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15],
    b[16], b[17], b[18], b[19], b[20], b[21], b[22], b[23], b[25], b[0], b[1],
  );
}

export async function updateUnitRow(db: Db, unit: PreparedUnit, existing: CustomerUnit): Promise<void> {
  await unitUpdateStatement(db, unit, existing).run();
}

export function unitDeleteStatement(db: Db, customerId: string, unitId: string): Db {
  return db.prepare(`DELETE FROM "CustomerUnit" WHERE id = ? AND customerId = ?`).bind(unitId, customerId);
}

export async function deleteUnitRow(db: Db, customerId: string, unitId: string): Promise<void> {
  await unitDeleteStatement(db, customerId, unitId).run();
}

/** Count references from enquiries/quotes/orders/field visits. */
export async function unitReferenceCounts(db: Db, unitId: string): Promise<{
  links: number; quotes: number; orders: number; visits: number; total: number;
}> {
  const one = async (sql: string): Promise<number> => {
    try {
      const r: any = await db.prepare(sql).bind(unitId).first();
      return Number(r?.n ?? 0) || 0;
    } catch {
      return 0;
    }
  };
  const [links, quotes, orders, visits] = await Promise.all([
    one(`SELECT COUNT(*) AS n FROM ClientLink WHERE unitId = ?`),
    one(`SELECT COUNT(*) AS n FROM core_quote WHERE customerUnitId = ?`),
    one(`SELECT COUNT(*) AS n FROM "CrmSalesOrder" WHERE customerUnitId = ?`),
    one(`SELECT COUNT(*) AS n FROM "FieldVisitSession" WHERE unitId = ?`),
  ]);
  return { links, quotes, orders, visits, total: links + quotes + orders + visits };
}

export { resolveUnitProfile, resolveCompanyProfile } from './unit-profile';
export type { ResolvedUnitProfile } from './unit-profile';
