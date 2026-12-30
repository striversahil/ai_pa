// core-quote/client-defaults.ts — Customer Master values copied into a quote
// draft (create + return-to-Quote-Stage review). With a unitId, contact /
// addresses come from the unit's resolved profile (overrides over company
// defaults); geography/region ALWAYS come from the unit itself.
import type { ClientSearchHit } from '../client-link/types';
import { parseUnitRow, resolveCompanyProfile, resolveUnitProfile } from '../master-data/units';
import { customerRegionInfo } from '../sales-regions/region-sync';

type Db = D1Database;

const NAME = `COALESCE(NULLIF(TRIM(c.displayName),''), TRIM(c.companyName))`;
const LIVE = `(c.status IS NULL OR c.status <> 'DELETED') AND c.tombstonedAt IS NULL`;

/** Validate a customer's unit choice for a quote. Customers with units MUST
 *  pick one (no company default region); customers without units keep ''. */
export async function resolveQuoteUnitChoice(
  db: Db | undefined, customerId: string, requestedUnitId: unknown,
): Promise<{ hasUnits: boolean; unitId: string; unitName: string }> {
  const id = String(customerId ?? '').trim();
  if (!db || !id) return { hasUnits: false, unitId: '', unitName: '' };
  const res: any = await db.prepare(
    `SELECT id, name FROM "CustomerUnit" WHERE customerId = ? ORDER BY name COLLATE NOCASE, id`,
  ).bind(id).all().catch(() => ({ results: [] }));
  const units = (res?.results ?? []) as Array<{ id: string; name: string }>;
  if (!units.length) return { hasUnits: false, unitId: '', unitName: '' };
  const wanted = String(requestedUnitId ?? '').trim();
  if (!wanted) return { hasUnits: true, unitId: '', unitName: '' };
  const hit = units.find((u) => String(u.id) === wanted);
  return hit
    ? { hasUnits: true, unitId: String(hit.id), unitName: String(hit.name ?? '') }
    : { hasUnits: true, unitId: '', unitName: '' };
}

export interface QuoteClientDefaults {
  client: ClientSearchHit;
  clientName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  billingAddress: string;
  shippingAddress: string;
  region: string;
  customerUnitId: string;
  customerUnitName: string;
}

export async function quoteClientDefaults(
  db: Db | undefined, customerId: string, unitId = '',
): Promise<QuoteClientDefaults | null> {
  const id = String(customerId ?? '').trim();
  if (!db || !id) return null;
  const r: any = await db.prepare(
    `SELECT c.id, ${NAME} AS name, c.companyName, c.district, c.state, c.country, c.zone,
            c.customerTypeBase, c.region, c.contactPerson, c.phonesJson, c.emailsJson,
            c.billingAddress, c.shippingAddress, c.secondaryContactsJson, c.gstin, c.notes,
            c.officeAddress, c.factoryAddress, c.extraJson
       FROM core_customer c WHERE c.id = ? AND ${LIVE} LIMIT 1`,
  ).bind(id).first().catch(() => null);
  if (!r) return null;
  const uid = String(unitId ?? '').trim();
  let unit: any = null;
  if (uid) {
    const row: any = await db.prepare(
      `SELECT * FROM "CustomerUnit" WHERE id = ? AND customerId = ? LIMIT 1`,
    ).bind(uid, id).first().catch(() => null);
    if (row) unit = parseUnitRow(row);
  }
  const profile = unit ? resolveUnitProfile(r, unit) : resolveCompanyProfile(r);
  const info = await customerRegionInfo(db, id, unit ? unit.id : '').catch(() => null);
  return {
    client: {
      id: String(r.id), name: String(r.name ?? ''),
      district: String(profile.district ?? r.district ?? ''), state: String(profile.state ?? r.state ?? ''),
      country: String(profile.country ?? r.country ?? ''), zone: String(profile.zone ?? r.zone ?? ''),
      type: String(r.customerTypeBase ?? ''), region: info?.region ?? String(r.region ?? ''),
      phoneTail: profile.phones[0]?.replace(/\D/g, '').slice(-4) ?? '',
    },
    clientName: String(r.name ?? ''),
    contactName: profile.contactPerson,
    contactEmail: profile.emails[0] ?? '',
    contactPhone: profile.phones[0] ?? '',
    billingAddress: profile.billingAddress,
    shippingAddress: profile.shippingAddress,
    region: info?.region ?? String(r.region ?? ''),
    customerUnitId: unit?.id ?? '',
    customerUnitName: unit?.name ?? '',
  };
}
