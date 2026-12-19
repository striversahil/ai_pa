// customers.ts — the small read surface field staff need for matching.
//
// Field staff are deliberately not given the whole Customer Master book: this
// returns the minimum identity fields for a picker and the confirmed reports
// card for one customer. Writes still go through master-data’s service.
import { masterDb } from "../master-data/store";
import { confirmedForCustomer } from "./store";
import type { FieldReportDraft } from "./types";

export interface CustomerChoice {
  id: string; name: string; company: string; city: string; region: string; typeBase: string;
}

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

export async function searchCustomerChoices(q: string, city = ""): Promise<CustomerChoice[]> {
  const db = masterDb();
  const term = text(q);
  if (!db || term.length < 2) return [];
  const like = "%" + term.replace(/[%_]/g, "") + "%";
  // A posted phone only ever sees its route-synced district.
  const scope = text(city) ? 'AND "district" = ? ' : "";
  const binds = text(city) ? [like, like, like, text(city)] : [like, like, like];
  const res = await db.prepare(
    'SELECT "id","companyName","district","region","customerTypeBase" ' +
    'FROM core_customer WHERE "status" <> \'DELETED\' AND ' +
    '("companyName" LIKE ? OR "contactPerson" LIKE ? OR "phonesJson" LIKE ?) ' +
    scope +
    'ORDER BY "companyName" ASC LIMIT 20',
  ).bind(...binds).all();
  return ((res?.results ?? []) as any[]).map((row) => ({
    id: text(row.id), name: text(row.companyName), company: text(row.companyName),
    city: text(row.district), region: text(row.region),
    typeBase: text(row.customerTypeBase),
  }));
}

/** Compact posted-city client index for the phone's offline check-in search. */
export async function listCustomerChoicesForCity(city: string, limit = 1500): Promise<CustomerChoice[]> {
  const db = masterDb();
  const scope = text(city);
  if (!db || !scope) return [];
  const res = await db.prepare(
    'SELECT "id","companyName","district","region","customerTypeBase" ' +
    'FROM core_customer WHERE "status" <> \'DELETED\' AND "district" = ? ' +
    'ORDER BY "companyName" ASC LIMIT ?',
  ).bind(scope, Math.max(1, Math.min(3000, limit))).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map((row) => ({
    id: text(row.id), name: text(row.companyName), company: text(row.companyName),
    city: text(row.district), region: text(row.region),
    typeBase: text(row.customerTypeBase),
  }));
}

export async function customerFieldReports(customerId: string): Promise<{
  customer: CustomerChoice | null; drafts: FieldReportDraft[];
}> {
  const db = masterDb();
  if (!db) return { customer: null, drafts: [] };
  const row: any = await db.prepare(
    'SELECT "id","companyName","district","region","customerTypeBase" ' +
    'FROM core_customer WHERE "id" = ? LIMIT 1',
  ).bind(customerId).first();
  return {
    customer: row ? {
      id: text(row.id), name: text(row.companyName), company: text(row.companyName),
      city: text(row.district), region: text(row.region),
      typeBase: text(row.customerTypeBase),
    } : null,
    drafts: await confirmedForCustomer(db, customerId, 20),
  };
}
