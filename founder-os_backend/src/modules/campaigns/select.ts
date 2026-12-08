// ── Dialer campaigns: candidate selection per kind (read-only D1) ───────────
// Lead Generation: the region's zone book (live rows with a phone, optional
// client-type filter), ordered by the field-staff route (district rank, then
// business value) or by business value alone. Business value is summed from
// `business_history` accepted categories in SQL — no new core column.
import { LIVE_CUSTOMER_WHERE } from '../customer-push/store-parts/pure';
import { parseList, toIndianMobile } from '../customer-push/selection';
import { zoneForRegion } from '../customer-push/pure';
import { routeRank } from './route';
import type { Campaign } from './types';

type Db = D1Database;

export interface Candidate {
  customerId: string;
  mobile: string;
  name: string;
  rank: number;
  valuePaise: number;
}

const CITY = `COALESCE(NULLIF(TRIM(cityVerified),''),TRIM(cityZoho))`;
const VALUE_SQL = `(SELECT COALESCE(SUM(CAST(t.value AS INTEGER)),0) FROM json_tree(c.business_history) t
  WHERE t.key = 'valuePaise' AND t.fullkey LIKE '%.accepted.%')`;

/** Lead Generation candidates not yet covered in this cycle, in calling order. */
export async function leadGenCandidates(db: Db, c: Campaign): Promise<Candidate[]> {
  const zone = zoneForRegion(c.region);
  const types = c.clientTypes;
  const typeSql = types.length ? `AND c.customerTypeBase IN (${types.map(() => '?').join(',')})` : '';
  const res: any = await db.prepare(
    `SELECT c.id, c.companyName, c.displayName, c.phonesJson, c.district, ${CITY} AS city,
            ${VALUE_SQL} AS valuePaise
       FROM core_customer c
      WHERE ${LIVE_CUSTOMER_WHERE.replace(/status/g, 'c.status')} AND c.zone = ? ${typeSql}
        AND NOT EXISTS (SELECT 1 FROM DialerQueue q WHERE q.customerId = c.id
              AND q.batchId LIKE ? AND q.status <> 'recalled')`,
  ).bind(zone, ...types, `camp:${c.id}:${c.cycle}:%`).all().catch(() => ({ results: [] }));
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const r of (res?.results ?? []) as any[]) {
    const mobile = parseList(r.phonesJson).map(toIndianMobile).find(Boolean) as string | undefined;
    if (!mobile || seen.has(mobile)) continue;
    seen.add(mobile);
    out.push({
      customerId: String(r.id),
      mobile,
      name: String(r.displayName || r.companyName || 'Customer').slice(0, 160),
      rank: c.strategy === 'route' ? routeRank(zone, String(r.district ?? ''), String(r.city ?? '')) : 0,
      valuePaise: Number(r.valuePaise ?? 0),
    });
  }
  out.sort((a, b) => (a.rank - b.rank) || (b.valuePaise - a.valuePaise) || a.customerId.localeCompare(b.customerId));
  return out;
}

/** Sent estimates in the region with a contact phone, stalest note first. */
export async function estimateCandidates(db: Db, c: Campaign): Promise<Candidate[]> {
  const res: any = await db.prepare(
    `SELECT e.id, e.customerName, e.contactPhone,
            (SELECT MAX(m.id) FROM Comment m WHERE m.estimateId = e.id) AS lastNote
       FROM Estimate e WHERE e.status = 'sent' AND e.region = ? AND TRIM(COALESCE(e.contactPhone,'')) <> ''
      ORDER BY lastNote IS NOT NULL, lastNote ASC`,
  ).bind(c.region).all().catch(() => ({ results: [] }));
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const r of (res?.results ?? []) as any[]) {
    const mobile = toIndianMobile(r.contactPhone);
    if (!mobile || seen.has(mobile)) continue;
    seen.add(mobile);
    out.push({ customerId: '', mobile, name: String(r.customerName ?? 'Customer').slice(0, 160), rank: 0, valuePaise: 0 });
  }
  return out;
}
