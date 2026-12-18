// client-region.ts — the ONE way an estimate gets a region: link it to an
// ACTIVE Customer Master client; region derives from that client's district
// (domestic) / state (non-domestic). Direct region-only assignment is refused.
import { logStatement, type LogEntry } from '../../shared/core-log';
import { linkStatement } from '../client-link/store';
import { customerRegionInfo } from '../sales-regions/region-sync';

type Db = D1Database;
type Actor = { id: string; name: string };

export class EstimateRegionError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

interface CustomerRow {
  id: string; name: string; status: string; country: string; state: string; district: string;
}

const LIVE_ACTIVE = `("status" IS NULL OR TRIM("status") = '' OR LOWER(TRIM("status")) = 'active')`;

async function activeCustomer(db: Db, customerId: string): Promise<CustomerRow> {
  const row: any = await db.prepare(
    `SELECT id, COALESCE(NULLIF(TRIM(displayName), ''), TRIM(companyName), '') AS name,
            COALESCE("status", '') AS status, COALESCE(country, '') AS country,
            COALESCE(state, '') AS state, COALESCE(district, '') AS district
       FROM core_customer WHERE id = ? AND ${LIVE_ACTIVE} LIMIT 1`,
  ).bind(customerId).first().catch(() => null);
  if (!row) throw new EstimateRegionError('Pick an active Customer Master client — inactive/deleted clients cannot be mapped', 400);
  return {
    id: String(row.id), name: String(row.name ?? ''), status: String(row.status ?? ''),
    country: String(row.country ?? ''), state: String(row.state ?? ''), district: String(row.district ?? ''),
  };
}

export interface EstimateLinkResult {
  ok: true; estimateId: string; customerId: string; customerName: string;
  region: string; previousRegion: string; previousCustomerId: string; previousCustomerName: string;
  wasUnmapped: boolean;
}

export async function linkEstimateToCustomer(
  db: Db, estimateId: string, customerIdRaw: unknown, actor: Actor,
): Promise<EstimateLinkResult> {
  const estId = String(estimateId ?? '').trim();
  const customerId = String(customerIdRaw ?? '').trim();
  if (!estId) throw new EstimateRegionError('estimateId is required', 400);
  if (!customerId) throw new EstimateRegionError('Map an active Customer Master client first — region alone is not accepted', 400);
  const est: any = await db.prepare(
    `SELECT estimateId, estimateNumber, customerName, region FROM "Estimate" WHERE estimateId = ? LIMIT 1`,
  ).bind(estId).first().catch(() => null);
  if (!est) throw new EstimateRegionError('estimate not found', 404);
  const customer = await activeCustomer(db, customerId);
  const info = await customerRegionInfo(db, customer.id);
  const region = String(info?.region ?? '');
  if (!region) {
    throw new EstimateRegionError('That client has no mapped Sales region — set its district in Customer Master / Sales Controller first', 400);
  }
  const prevLink: any = await db.prepare(
    `SELECT l.customerId AS id, COALESCE(NULLIF(TRIM(c.displayName), ''), TRIM(c.companyName), '') AS name
       FROM ClientLink l LEFT JOIN core_customer c ON c.id = l.customerId
      WHERE l.kind = 'estimate' AND l.refId = ? AND l.customerId <> '' LIMIT 1`,
  ).bind(estId).first().catch(() => null);
  const previousCustomerId = String(prevLink?.id ?? '');
  const previousCustomerName = String(prevLink?.name ?? '');
  const previousRegion = String(est.region ?? '');
  const at = new Date().toISOString();
  const entry: LogEntry = {
    domain: 'estimate',
    entityType: 'estimate',
    entityId: estId,
    refId: customer.id,
    refLabel: String(est.estimateNumber || estId),
    action: 'client-linked',
    eventType: 'estimate.client_linked',
    actorId: actor.id,
    actorName: actor.name,
    source: 'UI',
    changes: {
      fields: ['customerName', 'region'],
      before: { customerName: previousCustomerName || 'Not linked', region: previousRegion || 'Unmapped' },
      after: { customerName: customer.name, region },
      estimateNumber: String(est.estimateNumber ?? ''),
      estimateCustomerName: String(est.customerName ?? ''),
      oldClientId: previousCustomerId,
      newClientId: customer.id,
      regionSource: 'customer-district',
    },
  };
  const stmts = [
    linkStatement(db, {
      kind: 'estimate', refId: estId, customerId: customer.id, matchKind: 'picked', score: 1,
      by: actor.id, byName: actor.name,
    }, at),
    logStatement(db, entry),
  ];
  // Also leave the move on the OLD client's audit trail.
  if (previousCustomerId && previousCustomerId !== customer.id) {
    stmts.push(logStatement(db, { ...entry, refId: previousCustomerId }));
  }
  await db.batch(stmts);
  return {
    ok: true, estimateId: estId, customerId: customer.id, customerName: customer.name,
    region, previousRegion, previousCustomerId, previousCustomerName,
    wasUnmapped: !previousRegion,
  };
}
