// core-quote/client-defaults.ts — Customer Master values copied into a quote
// draft (create + return-to-Quote-Stage review). Region still comes from the
// customer's saved geography; nothing is derived here.
import type { ClientSearchHit } from '../client-link/types';

type Db = D1Database;

const NAME = `COALESCE(NULLIF(TRIM(c.displayName),''), TRIM(c.companyName))`;
const LIVE = `(c.status IS NULL OR c.status <> 'DELETED') AND c.tombstonedAt IS NULL`;

function jsonList(raw: unknown): string[] {
  try {
    const value = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(value) ? value.map(String).filter(Boolean) : [];
  } catch { return []; }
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
}

export async function quoteClientDefaults(db: Db | undefined, customerId: string): Promise<QuoteClientDefaults | null> {
  const id = String(customerId ?? '').trim();
  if (!db || !id) return null;
  const r: any = await db.prepare(
    `SELECT c.id, ${NAME} AS name, c.companyName, c.district, c.state, c.country, c.zone,
            c.customerTypeBase, c.region, c.contactPerson, c.phonesJson, c.emailsJson,
            c.billingAddress, c.shippingAddress
       FROM core_customer c WHERE c.id = ? AND ${LIVE} LIMIT 1`,
  ).bind(id).first().catch(() => null);
  if (!r) return null;
  const phones = jsonList(r.phonesJson);
  const emails = jsonList(r.emailsJson);
  return {
    client: {
      id: String(r.id), name: String(r.name ?? ''), district: String(r.district ?? ''),
      state: String(r.state ?? ''), country: String(r.country ?? ''), zone: String(r.zone ?? ''),
      type: String(r.customerTypeBase ?? ''), region: String(r.region ?? ''), phoneTail: phones[0]?.replace(/\D/g, '').slice(-4) ?? '',
    },
    clientName: String(r.name ?? ''),
    contactName: String(r.contactPerson ?? ''),
    contactEmail: emails[0] ?? '',
    contactPhone: phones[0] ?? '',
    billingAddress: String(r.billingAddress ?? ''),
    shippingAddress: String(r.shippingAddress ?? ''),
    region: String(r.region ?? ''),
  };
}
