// customers.ts — the small read surface field staff need for matching.
//
// Field staff are deliberately not given the whole Customer Master book: this
// returns the minimum identity fields for a picker and the confirmed reports
// card for one customer. Writes still go through master-data’s service.
import { masterDb } from "../master-data/store";
import { cleanText, normalizeEmail, normalizePhone, parseJsonList, uniqueList } from "../master-data/parse";
import { confirmedForCustomer } from "./store";
import { customerTypesFromRow } from "../master-data/customer-schema";
import type { FieldReportDraft, ReportContact } from "./types";

export interface CustomerChoiceUnit {
  id: string; name: string; district: string; state: string; region: string;
}
export interface CustomerChoice {
  id: string; name: string; company: string; city: string; state: string; region: string; typeBase: string;
  units?: CustomerChoiceUnit[];
  contacts?: ReportContact[];
}

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

/** Primary master client type: first customerTypesJson entry, else legacy base. */
function primaryType(row: any): string {
  const types = customerTypesFromRow(row);
  return text(types[0] ?? row?.customerTypeBase);
}

function rowContacts(row: any): ReportContact[] {
  const out: ReportContact[] = [];
  const primary: ReportContact = {
    name: cleanText(row?.contactPerson, 200),
    designation: cleanText(row?.designation, 120),
    phones: uniqueList(parseJsonList(row?.phonesJson).map(normalizePhone)).slice(0, 20),
    emails: uniqueList(parseJsonList(row?.emailsJson).map(normalizeEmail)).slice(0, 20),
    primary: true,
  };
  if (primary.name || primary.phones.length || primary.emails.length || primary.designation) out.push(primary);
  let secondary: any[] = [];
  try {
    const parsed = JSON.parse(String(row?.secondaryContactsJson ?? "[]") || "[]");
    if (Array.isArray(parsed)) secondary = parsed;
  } catch { secondary = []; }
  for (const raw of secondary.slice(0, 10)) {
    const contact: ReportContact = {
      name: cleanText(raw?.name, 200),
      designation: cleanText(raw?.designation, 120),
      phones: uniqueList((Array.isArray(raw?.phones) ? raw.phones : []).map(normalizePhone).filter(Boolean)).slice(0, 20),
      emails: uniqueList((Array.isArray(raw?.emails) ? raw.emails : []).map(normalizeEmail).filter(Boolean)).slice(0, 20),
      primary: false,
    };
    if (contact.name || contact.phones.length || contact.emails.length) out.push(contact);
  }
  return out;
}

function toChoice(row: any): CustomerChoice {
  return {
    id: text(row.id), name: text(row.companyName), company: text(row.companyName),
    city: text(row.district), state: text(row.state), region: text(row.region), typeBase: primaryType(row),
    contacts: rowContacts(row),
  };
}

async function attachUnits(db: any, rows: CustomerChoice[]): Promise<CustomerChoice[]> {
  if (!rows.length) return rows;
  const out = rows.map((r) => ({ ...r, units: [] as CustomerChoiceUnit[] }));
  const byId = new Map(out.map((r) => [r.id, r]));
  for (let i = 0; i < out.length; i += 80) {
    const ids = out.slice(i, i + 80).map((r) => r.id);
    const res: any = await db.prepare(
      `SELECT id, customerId, name, district, state, region FROM "CustomerUnit"
        WHERE customerId IN (${ids.map(() => '?').join(',')}) ORDER BY name COLLATE NOCASE, id`,
    ).bind(...ids).all().catch(() => ({ results: [] }));
    for (const u of (res?.results ?? []) as any[]) {
      const hit = byId.get(text(u.customerId));
      if (hit) hit.units!.push({
        id: text(u.id), name: text(u.name), district: text(u.district),
        state: text(u.state), region: text(u.region),
      });
    }
  }
  return out;
}

export async function searchCustomerChoices(q: string, scopeValue = "", scopeBy: "state" | "district" = "state"): Promise<CustomerChoice[]> {
  const db = masterDb();
  const term = text(q);
  if (!db || term.length < 2) return [];
  const like = "%" + term.replace(/[%_]/g, "") + "%";
  // State is the phone's access scope; district is never used to hide clients.
  const scoped = text(scopeValue);
  const column = scopeBy === "district" ? '"district"' : '"state"';
  const scope = scoped ? `AND ${column} = ? ` : "";
  const binds = scoped ? [like, like, like, scoped] : [like, like, like];
  const res = await db.prepare(
    'SELECT "id","companyName","district","state","region","customerTypeBase","customerTypesJson",' +
    '"contactPerson","designation","phonesJson","emailsJson","secondaryContactsJson" ' +
    'FROM core_customer WHERE "status" <> \'DELETED\' AND ' +
    '("companyName" LIKE ? OR "contactPerson" LIKE ? OR "phonesJson" LIKE ?) ' +
    scope +
    'ORDER BY "companyName" ASC LIMIT 20',
  ).bind(...binds).all();
  return attachUnits(db, ((res?.results ?? []) as any[]).map(toChoice));
}

const CHOICE_COLUMNS = '"id","companyName","district","state","region","customerTypeBase","customerTypesJson",' +
  '"contactPerson","designation","phonesJson","emailsJson","secondaryContactsJson"';

/** Complete client index for one state (phone offline check-in search). */
export async function listCustomerChoicesForState(state: string): Promise<CustomerChoice[]> {
  const db = masterDb();
  const scope = text(state);
  if (!db || !scope) return [];
  const res: any = await db.prepare(
    `SELECT ${CHOICE_COLUMNS} FROM core_customer WHERE "status" <> 'DELETED' AND "state" = ? ` +
    'ORDER BY "companyName" ASC',
  ).bind(scope).all().catch(() => ({ results: [] }));
  return attachUnits(db, ((res?.results ?? []) as any[]).map(toChoice));
}

/** Compact district-scoped client index (legacy callers only). */
export async function listCustomerChoicesForDistrict(district: string, limit = 1500): Promise<CustomerChoice[]> {
  const db = masterDb();
  const scope = text(district);
  if (!db || !scope) return [];
  const res: any = await db.prepare(
    `SELECT ${CHOICE_COLUMNS} FROM core_customer WHERE "status" <> 'DELETED' AND "district" = ? ` +
    'ORDER BY "companyName" ASC LIMIT ?',
  ).bind(scope, Math.max(1, Math.min(3000, limit))).all().catch(() => ({ results: [] }));
  return attachUnits(db, ((res?.results ?? []) as any[]).map(toChoice));
}

/** Back-compat alias for the old posted-city caller. */
export async function listCustomerChoicesForCity(city: string, limit = 1500): Promise<CustomerChoice[]> {
  return listCustomerChoicesForDistrict(city, limit);
}

export async function customerFieldReports(customerId: string): Promise<{
  customer: CustomerChoice | null; drafts: FieldReportDraft[];
}> {
  const db = masterDb();
  if (!db) return { customer: null, drafts: [] };
  const row: any = await db.prepare(
    'SELECT "id","companyName","district","region","customerTypeBase","customerTypesJson" ' +
    'FROM core_customer WHERE "id" = ? LIMIT 1',
  ).bind(customerId).first();
  return {
    customer: row ? toChoice(row) : null,
    drafts: await confirmedForCustomer(db, customerId, 20),
  };
}
