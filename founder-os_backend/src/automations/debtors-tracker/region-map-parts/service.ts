/**
 * Debtors Tracker — region remap orchestration.
 *
 * One pass: load the Sales Customer Master index, resolve every debtors
 * client, plan batched statements and (unless dry-running) apply them. The
 * preview endpoint runs the SAME plan with `dryRun` so the panel can show the
 * exact before → after list before anything is written.
 */
import { invalidateDebtorsCache } from '../cache';
import { runStatements } from '../batch-write';
import type { SqlStatement } from '../batch-write';
import { resolveRegion } from './pure';
import {
  isConfidentKind, listRegionReview, loadDebtorRegionRows, loadMasterRegionIndex, planRegionResolution,
  regionMapCounts,
} from './store';
import type { RegionMatchKind, RemapReport } from './types';

const REMAP_ROWS_MAX = 5000;
const CHANGE_SAMPLE = 100;

/** Kinds a report counts, confident ones first. */
function countKind(report: RemapReport, kind: RegionMatchKind): void {
  switch (kind) {
    case 'suggested': report.suggested++; break;
    case 'ambiguous': report.ambiguous++; break;
    case 'unmatched': report.unmatched++; break;
    case 'international': report.international++; break;
    case 'exact': case 'stripped': case 'compact': case 'phone': case 'email': case 'fuzzy':
      report.confident++; break;
    default: break;
  }
}

/**
 * Resolve every debtors client against the Sales master.
 *
 * dryRun (default) never writes; it returns the same counters + the exact
 * before → after samples an operator confirms. A manual region is left alone
 * unless `includeManual`.
 */
export async function remapDebtorRegions(opts: {
  dryRun?: boolean; includeManual?: boolean; limit?: number;
} = {}): Promise<RemapReport> {
  const dryRun = opts.dryRun !== false;
  const includeManual = !!opts.includeManual;
  const limit = Math.max(1, Math.min(REMAP_ROWS_MAX, Math.trunc(Number(opts.limit) || REMAP_ROWS_MAX)));

  const rows = await loadDebtorRegionRows();
  const report: RemapReport = {
    dryRun, total: rows.length, scanned: 0, skippedManual: 0, confident: 0,
    suggested: 0, ambiguous: 0, unmatched: 0, international: 0, regionChanged: 0,
    provenanceUpdated: 0, byRegion: {}, changes: [],
  };

  const subject = rows.filter((row) => {
    if (!includeManual && row.regionSource === 'manual') {
      report.skippedManual++;
      return false;
    }
    return true;
  });
  if (!subject.length) return report;

  const idx = await loadMasterRegionIndex();
  const after = new Map<string, string>();
  const statements: SqlStatement[] = [];

  for (const row of subject) {
    if (report.scanned >= limit) break;
    report.scanned++;
    const match = resolveRegion({ customerName: row.customerName, phone: row.phone, email: row.email }, idx);
    countKind(report, match.kind);
    const plan = planRegionResolution(row, match);
    const region = plan ? plan.fields.region : row.region;
    after.set(row.customerKey, region);
    if (!plan) continue;
    report.provenanceUpdated++;
    if (plan.regionChanged) {
      report.regionChanged++;
      if (report.changes.length < CHANGE_SAMPLE) {
        report.changes.push({
          customerKey: row.customerKey,
          customerName: row.customerName,
          before: row.region,
          after: region,
          kind: match.kind,
          score: Math.round(Number(match.score) * 100) / 100,
          masterName: String(match.masterName ?? ''),
        });
      }
    }
    if (!dryRun) statements.push(...plan.statements);
  }

  for (const row of rows) {
    const region = after.get(row.customerKey) ?? row.region;
    if (region) report.byRegion[region] = (report.byRegion[region] ?? 0) + 1;
  }

  if (!dryRun && statements.length) {
    await runStatements(statements);
    await invalidateDebtorsCache();
  }
  return report;
}

/** One page of the accounts review list + the counters that head the card. */
export async function regionMapState(opts: { page?: number; limit?: number; q?: string; status?: string } = {}) {
  const [page, counts] = await Promise.all([listRegionReview(opts), regionMapCounts()]);
  return { ...page, counts };
}

export { isConfidentKind };
