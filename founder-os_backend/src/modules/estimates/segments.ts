// One decision per estimate (including quote mirrors) across the board,
// target ledger, Analyzer and Quotes. Name keys cannot distinguish branches.
import { getD1Database } from '../../shared/prisma-d1';
import { cached } from '../../shared/cache';
import { classifyClients, loadTypeRules } from '../../automations/telecalling/client-segments-parts/io';
import type { ClientClass } from '../../automations/telecalling/client-segments-parts/types';
import { normalizeClientKey, segmentForTypes } from '../../automations/telecalling/client-segments-parts/pure';
import { customerTypesFromRow } from '../master-data/customer-schema';
import { MIRROR_ESTIMATE_ID_SQL } from '../core-quote/estimate-mirror';
import { loadSegmentOverrides } from './segment-override';

export type EstimateSegment = 'consumer' | 'reseller' | '';

/** Historical per-estimate pins take precedence over the account type. */
export function applySegmentKind(
  cls: Pick<ClientClass, 'segment' | 'source'> | undefined,
  pinned: 'consumer' | 'reseller' | '' | undefined,
): { segment: EstimateSegment; source: 'manual' | 'auto' | 'none' } {
  if (pinned) return { segment: pinned, source: 'manual' };
  return { segment: (cls?.segment ?? '') as EstimateSegment, source: (cls?.source ?? 'none') as 'manual' | 'auto' | 'none' };
}

// Resolve the ID *before* joining the master. A missing/deleted or untyped
// linked account must never inherit a namesake's segment. Include fresh
// quotations even if their Estimate projection is still missing.
const SEGMENT_ROWS = `WITH quotes AS MATERIALIZED (
  SELECT ${MIRROR_ESTIMATE_ID_SQL} AS estimateId, cq.clientName,
         COALESCE(NULLIF(cq.customerId,''), NULLIF(link.customerId,'')) AS customerId
    FROM core_quote cq
    LEFT JOIN ClientLink link ON link.kind='enquiry' AND link.refId=cq.enquiryId
), ids AS (
  SELECT estimateId FROM Estimate UNION SELECT estimateId FROM quotes
), legacy AS (
  SELECT TRIM(e.estNumber) AS number, MIN(l.customerId) AS customerId
    FROM Enquiry e JOIN ClientLink l ON l.kind='enquiry' AND l.refId=e.id
   WHERE e.unqualifiedAt = '' AND TRIM(e.estNumber) <> '' AND l.customerId <> ''
   GROUP BY TRIM(e.estNumber) HAVING COUNT(DISTINCT l.customerId) = 1
), resolved AS MATERIALIZED (
  SELECT ids.estimateId, COALESCE(e.customerName, q.clientName) AS customerName,
         COALESCE(q.customerId,
           CASE WHEN l.matchKind IN ('picked','approved') THEN NULLIF(l.customerId,'') END,
           legacy.customerId, z.id, NULLIF(l.customerId,''), NULLIF(d.zohoCustomerId,'')) AS customerId
    FROM ids LEFT JOIN quotes q ON q.estimateId=ids.estimateId
    LEFT JOIN Estimate e ON e.estimateId=ids.estimateId
    LEFT JOIN ClientLink l ON l.kind='estimate' AND l.refId=ids.estimateId
    LEFT JOIN legacy ON legacy.number=e.estimateNumber AND ids.estimateId NOT LIKE 'cq:%'
    LEFT JOIN EstimateDetail d ON d.estimateId=ids.estimateId
    LEFT JOIN core_customer z ON z.zohoCustomerId=NULLIF(d.zohoCustomerId,'')
)
SELECT r.*, c.region, c.customerTypeBase, c.customerTypesJson FROM resolved r
LEFT JOIN core_customer c ON c.id=r.customerId AND COALESCE(c.status,'') <> 'DELETED' AND c.tombstonedAt IS NULL`;

type Decision = Pick<ClientClass, 'segment' | 'source' | 'masterRegion'>;
type Decisions = Record<string, Decision>;

async function computeClassifications(): Promise<Decisions> {
  const [data, rules, pins] = await Promise.all([
    getD1Database().prepare(SEGMENT_ROWS).all(), loadTypeRules(), loadSegmentOverrides(),
  ]);
  const rows = data.results as Array<{
    estimateId: string; customerName: string; customerId: string | null; region: string | null;
    customerTypeBase: string | null; customerTypesJson: string | null;
  }>;
  const legacyNames = new Map<string, string>();
  for (const r of rows) {
    if (!r.customerId && !r.estimateId.startsWith('cq:')) legacyNames.set(r.estimateId, r.customerName);
  }
  const legacy = await classifyClients([...legacyNames.values()]);
  const out: Decisions = {};
  for (const row of rows) {
    const id = row.estimateId;
    const fallback = legacyNames.has(id) ? legacy.get(normalizeClientKey(row.customerName)) : undefined;
    const segment = row.customerId ? segmentForTypes(customerTypesFromRow(row), rules) : fallback?.segment ?? '';
    out[id] = {
      ...applySegmentKind({ segment, source: segment ? 'auto' : 'none' }, pins.get(id)),
      masterRegion: row.region ?? fallback?.masterRegion ?? '',
    };
  }
  return out;
}

export async function getEstimateClassifications(requiredIds: string[] = []): Promise<Decisions> {
  const classes = await cached('zoho:segments:linked', 30 * 60 * 1000, computeClassifications);
  // A just-created quote is read back before mirrorQuoteToEstimate invalidates
  // the previous snapshot. Resolve the missing IDs in one pass, never by name.
  return requiredIds.some(id => !classes[id]) ? computeClassifications() : classes;
}

/** Keep the public estimate API limited to segment strings. */
export async function getEstimateSegments(): Promise<Record<string, EstimateSegment>> {
  const classes = await getEstimateClassifications();
  return Object.fromEntries(Object.entries(classes).map(([id, c]) => [id, c.segment]));
}
