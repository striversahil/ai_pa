// ── Client link: persistence (D1 only) ───────────────────────────────────────
import type { AccountPayload, AccountRequest, ClientLinkRow, ClientSearchHit, LinkKind, LinkMatchKind, RequestStatus } from './types';

type Db = D1Database;

const NAME = `COALESCE(NULLIF(TRIM(c.displayName),''), TRIM(c.companyName))`;
const LIVE = `(c.status IS NULL OR c.status <> 'DELETED')`;
const ACTIVE = `(c.status IS NULL OR TRIM(c.status) = '' OR LOWER(TRIM(c.status)) = 'active')`;

function json<T>(raw: unknown, fallback: T): T {
  try { return JSON.parse(String(raw ?? '')) as T; } catch { return fallback; }
}

export interface LinkWrite {
  kind: LinkKind;
  refId: string;
  customerId: string;
  unitId?: string;
  matchKind: LinkMatchKind;
  score?: number;
  candidates?: unknown[];
  by?: string;
  byName?: string;
}

export function linkStatement(db: Db, w: LinkWrite, at = new Date().toISOString()): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO ClientLink(kind, refId, customerId, unitId, matchKind, score, candidatesJson, linkedBy, linkedByName, updatedAt)
     VALUES(?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(kind, refId) DO UPDATE SET customerId = excluded.customerId, unitId = excluded.unitId,
       matchKind = excluded.matchKind, score = excluded.score, candidatesJson = excluded.candidatesJson,
       linkedBy = excluded.linkedBy, linkedByName = excluded.linkedByName, updatedAt = excluded.updatedAt`,
  ).bind(w.kind, w.refId, w.customerId, w.unitId ?? '', w.matchKind, Number(w.score ?? 0), JSON.stringify(w.candidates ?? []), w.by ?? '', w.byName ?? '', at);
}

export async function getLink(db: Db, kind: LinkKind, refId: string): Promise<ClientLinkRow | null> {
  const r: any = await db.prepare(
    `SELECT l.*, ${NAME} AS customerName, COALESCE(u.name, '') AS unitName
       FROM ClientLink l LEFT JOIN core_customer c ON c.id = l.customerId
       LEFT JOIN "CustomerUnit" u ON u.id = l.unitId AND u.customerId = l.customerId
      WHERE l.kind = ? AND l.refId = ? LIMIT 1`,
  ).bind(kind, refId).first().catch(() => null);
  if (!r) return null;
  return {
    kind, refId, customerId: String(r.customerId ?? ''), customerName: String(r.customerName ?? ''),
    unitId: String(r.unitId ?? ''), unitName: String(r.unitName ?? ''),
    matchKind: String(r.matchKind ?? '') as LinkMatchKind, score: Number(r.score ?? 0),
    candidates: json(r.candidatesJson, []), linkedByName: String(r.linkedByName ?? ''), updatedAt: String(r.updatedAt ?? ''),
  };
}

export async function customerExists(db: Db, id: string): Promise<{ id: string; name: string } | null> {
  if (!id) return null;
  const r: any = await db.prepare(`SELECT c.id, ${NAME} AS name FROM core_customer c WHERE c.id = ? AND ${LIVE} LIMIT 1`)
    .bind(id).first().catch(() => null);
  return r ? { id: String(r.id), name: String(r.name ?? '') } : null;
}

/** Name / phone search over the live book (≤20 rows). */
export async function searchCustomers(db: Db, q: string, zone = ''): Promise<ClientSearchHit[]> {
  const term = q.trim().toLowerCase();
  if (term.length < 2) return [];
  const digits = term.replace(/\D/g, '');
  const byPhone = digits.length >= 6 ? `OR c.phonesJson LIKE ?` : '';
  const zoneSql = zone ? `AND c.zone = ?` : '';
  const args: unknown[] = [`%${term}%`, `%${term}%`];
  if (byPhone) args.push(`%${digits.slice(-10)}%`);
  if (zone) args.push(zone);
  const res: any = await db.prepare(
    `SELECT c.id, ${NAME} AS name, TRIM(c.district) AS district, c.state, c.country, c.zone,
            c.customerTypeBase AS type, c.phonesJson
       FROM core_customer c
      WHERE ${LIVE} AND ${ACTIVE} AND (LOWER(c.displayName) LIKE ? OR LOWER(c.companyName) LIKE ? ${byPhone}) ${zoneSql}
      ORDER BY (LOWER(${NAME}) = ?) DESC, LENGTH(${NAME}) ASC LIMIT 20`,
  ).bind(...args, term).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map((r) => {
    const phone = json<string[]>(r.phonesJson, [])[0] ?? '';
    const d = String(phone).replace(/\D/g, '');
    return {
      id: String(r.id), name: String(r.name ?? ''), district: String(r.district ?? ''), state: String(r.state ?? ''),
      country: String(r.country ?? ''), zone: String(r.zone ?? ''), type: String(r.type ?? ''), region: '',
      phoneTail: d ? d.slice(-4) : '',
    };
  });
}

// ── Account requests ─────────────────────────────────────────────────────────

function toRequest(r: any): AccountRequest {
  return {
    id: String(r.id), enquiryId: String(r.enquiryId ?? ''), enquiryLabel: String(r.enquiryLabel ?? ''),
    region: String(r.region ?? ''), name: String(r.name ?? ''), contactName: String(r.contactName ?? ''),
    designation: String(r.designation ?? ''),
    phone: String(r.phone ?? ''), email: String(r.email ?? ''), district: String(r.district ?? r.city ?? ''), state: String(r.state ?? ''),
    pincode: String(r.pincode ?? ''), latitude: String(r.latitude ?? ''), longitude: String(r.longitude ?? ''),
    customerType: String(r.customerType ?? ''), status: String(r.status ?? 'pending') as RequestStatus,
    customerId: String(r.customerId ?? ''), requestedByName: String(r.requestedByName ?? ''),
    decidedByName: String(r.decidedByName ?? ''), decisionNote: String(r.decisionNote ?? ''),
    createdAt: String(r.createdAt ?? ''), decidedAt: r.decidedAt ? String(r.decidedAt) : null,
    payload: (() => {
      const raw = json<Record<string, unknown> | null>(r.payloadJson, null);
      return raw && typeof raw === 'object' && Object.keys(raw).length > 0 ? raw as unknown as AccountPayload : null;
    })(),
  };
}

export async function insertRequest(db: Db, input: AccountPayload & { enquiryId: string; region: string; by: string; byName: string }): Promise<AccountRequest> {
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  const payload: AccountPayload = {
    name: input.name, contactName: input.contactName, designation: input.designation,
    phone: input.phone, phones: input.phones, email: input.email, customerType: input.customerType,
    customerTypes: input.customerTypes, emails: input.emails, gstin: input.gstin,
    country: input.country, state: input.state, district: input.district, pincode: input.pincode,
    latitude: input.latitude, longitude: input.longitude,
    shippingAddress: input.shippingAddress, billingAddress: input.billingAddress,
    officeAddress: input.officeAddress, factoryAddress: input.factoryAddress, notes: input.notes,
    units: input.units, enquiryUnitName: input.enquiryUnitName,
  };
  await db.prepare(
    `INSERT INTO ClientAccountRequest(id, enquiryId, region, name, contactName, designation, phone, email, city, state, district,
       pincode, latitude, longitude, customerType, payloadJson, status, requestedBy, requestedByName, createdAt)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'pending',?,?,?)`,
  ).bind(id, input.enquiryId, input.region, input.name, input.contactName,
    input.designation ?? '', input.phone, input.email, '',
    input.state, input.district, input.pincode ?? '', input.latitude ?? '', input.longitude ?? '',
    input.customerType, JSON.stringify(payload), input.by, input.byName, at).run();
  return (await getRequest(db, id))!;
}

const REQUEST_SELECT = `SELECT r.*, COALESCE(NULLIF(e.title,''), '') AS enquiryLabel
  FROM ClientAccountRequest r LEFT JOIN Enquiry e ON e.id = r.enquiryId`;

export async function getRequest(db: Db, id: string): Promise<AccountRequest | null> {
  const r: any = await db.prepare(`${REQUEST_SELECT} WHERE r.id = ? LIMIT 1`).bind(id).first().catch(() => null);
  return r ? toRequest(r) : null;
}

export async function requestForEnquiry(db: Db, enquiryId: string): Promise<AccountRequest | null> {
  const r: any = await db.prepare(`${REQUEST_SELECT} WHERE r.enquiryId = ? ORDER BY r.createdAt DESC LIMIT 1`)
    .bind(enquiryId).first().catch(() => null);
  return r ? toRequest(r) : null;
}

export async function listRequests(db: Db, status: string, regions: string[] | null): Promise<AccountRequest[]> {
  const where: string[] = [];
  const args: unknown[] = [];
  if (status) { where.push('r.status = ?'); args.push(status); }
  if (regions) {
    if (!regions.length) return [];
    where.push(`r.region IN (${regions.map(() => '?').join(',')})`);
    args.push(...regions);
  }
  const res: any = await db.prepare(
    `${REQUEST_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY r.createdAt DESC LIMIT 200`,
  ).bind(...args).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map(toRequest);
}

/** Store the approver-reviewed contact/company fields on the request before deciding it. */
export function updateRequestFieldsStatement(db: Db, id: string, fields: {
  name: string; contactName: string; designation: string; phone: string; email: string;
  state: string; district: string; pincode: string; customerType: string;
}): D1PreparedStatement {
  return db.prepare(
    `UPDATE ClientAccountRequest SET name = ?, contactName = ?, designation = ?, phone = ?, email = ?,
       state = ?, district = ?, pincode = ?, customerType = ?
      WHERE id = ? AND status = 'pending'`,
  ).bind(fields.name, fields.contactName, fields.designation, fields.phone, fields.email,
    fields.state, fields.district, fields.pincode, fields.customerType, id);
}

export function decideStatement(db: Db, id: string, status: RequestStatus, customerId: string, by: string, byName: string, note: string): D1PreparedStatement {
  return db.prepare(
    `UPDATE ClientAccountRequest SET status = ?, customerId = ?, decidedBy = ?, decidedByName = ?, decisionNote = ?, decidedAt = ?
      WHERE id = ? AND status = 'pending'`,
  ).bind(status, customerId, by, byName, note, new Date().toISOString(), id);
}
