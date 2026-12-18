// open-estimates.ts — ONE read for the open (`sent`) pipeline with its latest
// AI classification. The D1 Prisma shim resolves `include: classification`
// with separate chunked queries (4+ round-trips for ~184 rows); a single
// LEFT JOIN returns the same rows in one D1 call. Falls back to Prisma on
// non-D1 runtimes.
import { prisma } from '../../shared/prisma';
import { getD1Database } from '../../shared/prisma-d1';

function mapClassification(r: any): any | null {
  if (!r || r.clsEstimateId == null) return null;
  return {
    estimateId: String(r.clsEstimateId),
    meaningfulUpdate: !!r.clsMeaningfulUpdate,
    intentScore: r.clsIntentScore ?? null,
    summary: r.clsSummary ?? null,
    reasoning: r.clsReasoning ?? null,
  };
}

/** Open estimates (optionally one region) with `.classification` attached. */
export async function loadSentEstimatesWithClassification(region?: string | null): Promise<any[]> {
  const db: any = getD1Database();
  if (db?.prepare) {
    const regionFilter = typeof region === 'string' && region !== '' ? ' AND e.region = ?' : '';
    const binds = regionFilter ? [region] : [];
    const res: any = await db
      .prepare(
        `SELECT e.*,
                c.estimateId AS clsEstimateId,
                c.meaningfulUpdate AS clsMeaningfulUpdate,
                c.intentScore AS clsIntentScore,
                c.summary AS clsSummary,
                c.reasoning AS clsReasoning
           FROM Estimate e
           LEFT JOIN Classification c ON c.estimateId = e.estimateId
          WHERE e.status = 'sent'${regionFilter}
          ORDER BY e.total DESC, e.date ASC`,
      )
      .bind(...binds)
      .all();
    return (((res?.results ?? []) as any[])).map((r) => ({
      ...r,
      classification: mapClassification(r),
    }));
  }
  const where: any = { status: 'sent' };
  if (typeof region === 'string' && region !== '') where.region = region;
  return (await prisma.estimate.findMany({
    where,
    orderBy: [{ total: 'desc' }, { date: 'asc' }],
    include: { classification: true },
  })) as any[];
}
