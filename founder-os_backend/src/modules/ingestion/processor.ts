// Signed Global Inbox deliveries are the sole gateway intake.
import { getRow } from './store';
import type { IngestRow, SqlDb } from './types';
import type { DigitalLeadSummary } from '../dm-leads/store';

export interface ProcessorContext {
  db: SqlDb;
  env: Record<string, unknown>;
}

export interface ProcessOutcome {
  ok: boolean;
  coreRefId?: string;
  error?: string;
  liveEvent?: string;
  skipped?: string;
  digitalLead?: DigitalLeadSummary | null;
  merged?: boolean;
}

export async function processIngestedRow(ctx: ProcessorContext, id: string): Promise<ProcessOutcome> {
  const row: IngestRow | null = await getRow(ctx.db, id);
  if (!row) return { ok: false, error: 'ingested row not found' };
  // ap_flow has its own intake: decision model → Sales Quick Capture lead.
  if (String(row.source ?? '').split(':')[0] === 'ap_flow') {
    const { processApflowIngestRow } = await import('../ap-flow/service');
    return processApflowIngestRow(ctx, row);
  }
  return { ok: false, error: 'Retired integration source' };
}
