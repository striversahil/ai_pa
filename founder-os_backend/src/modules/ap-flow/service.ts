// ap-flow/service.ts — ap_flow Global Inbox lead intake.
//
// One staged row (hlp_ingested_data source='ap_flow') → decision model
// (`typesafe/jev-1.16` via the unified AI gateway) → if it is a lead, a Sales
// Quick Capture lead through the locked core's createCaptureLead(), tagged in
// hlp_dm_lead(origin='ap_flow') and assigned to the active Sales Head.
import { getGateway } from '../../shared/ai-gateway';
import { getAppSettings, parseAiProvidersJson } from '../../shared/app-settings';
import { createCaptureLead } from '../core/leads';
import { markFailed, markProcessed } from '../ingestion/store';
import type { IngestRow } from '../ingestion/types';
import { findDmLeadByApflowId, recordDmLeadOrigin } from '../dm-leads/store';
import { resolveSalesHeadId } from '../dm-leads/sales-head';
import {
  APFLOW_DECISION_MODEL,
  buildCaptureInput,
  buildDecisionMessages,
  parseApflowDecision,
  parseApflowEvent,
  type ApflowDecision,
  type ApflowLead,
} from './pure';

export interface ApflowProcessOutcome {
  ok: boolean;
  error?: string;
  coreRefId?: string;
  liveEvent?: string;
}

export async function decideApflowLead(
  env: Record<string, unknown>,
  lead: ApflowLead,
): Promise<ApflowDecision> {
  const gw = getGateway(env as any);
  let settings: Record<string, string> = {};
  try {
    settings = await getAppSettings();
    gw.configureFromSettings(settings as any);
  } catch { /* use last good pool */ }
  if (gw.keyCount === 0) throw new Error('AI gateway has no keys configured');
  const cfg = parseAiProvidersJson(String(settings?.['ai:providers'] ?? ''));
  const provider = cfg?.providers?.find((p: any) => {
    if (p?.enabled === false) return false;
    const models = p?.models?.length ? p.models : [p?.model];
    return Array.isArray(models) && models.includes(APFLOW_DECISION_MODEL);
  })?.id;
  const raw = await gw.completeJson<any>({
    messages: buildDecisionMessages(lead),
    model: APFLOW_DECISION_MODEL,
    ...(provider ? { provider } : {}),
    temperature: 0,
    reasoningOff: true,
    json: true,
    timeoutMs: 30_000,
    ttftMs: 20_000,
    totalTimeoutMs: 45_000,
    maxAttempts: 2,
  });
  return parseApflowDecision(raw);
}

export async function processApflowIngestRow(
  ctx: { db: any; env: Record<string, unknown> },
  row: IngestRow,
): Promise<ApflowProcessOutcome> {
  const db = ctx.db;
  let payload: any = {};
  try {
    payload = JSON.parse(String(row.rawPayload ?? '{}'));
  } catch {
    await markFailed(db, row.id, 'ap_flow payload is not JSON');
    return { ok: false, error: 'ap_flow payload is not JSON' };
  }
  const parsed = parseApflowEvent(payload);
  if (!parsed.lead || (parsed.eventType && parsed.eventType !== 'lead.created')) {
    await markProcessed(
      db,
      row.id,
      JSON.stringify({ skipped: 'not a lead.created event', eventType: parsed.eventType, eventId: parsed.eventId }),
      '',
    );
    return { ok: true };
  }
  const lead = parsed.lead;

  // Idempotency: a replay after capture creation must never duplicate the lead.
  const existing = await findDmLeadByApflowId(db, lead.id);
  if (existing) {
    await markProcessed(
      db,
      row.id,
      JSON.stringify({ duplicate: true, apflowLeadId: lead.id, captureLeadId: existing }),
      existing,
    );
    return { ok: true, coreRefId: existing, liveEvent: 'leads' };
  }

  let decision: ApflowDecision;
  try {
    decision = await decideApflowLead(ctx.env, lead);
  } catch (e: any) {
    const error = `decision failed: ${String(e?.message ?? e ?? 'unknown')}`;
    await markFailed(db, row.id, error);
    return { ok: false, error };
  }

  if (!decision.isLead) {
    await markProcessed(
      db,
      row.id,
      JSON.stringify({ decision, apflowLeadId: lead.id, captureLeadId: '' }),
      '',
    );
    return { ok: true };
  }

  try {
    const salesHeadId = await resolveSalesHeadId(db);
    const created = await createCaptureLead(db, buildCaptureInput(lead, salesHeadId), {
      name: 'ap_flow',
      role: 'agent',
      regions: null,
    });
    if (!created.ok || !created.id) throw new Error(created.error ?? 'capture failed');
    await recordDmLeadOrigin(db, {
      leadId: created.id,
      origin: 'ap_flow',
      apflowLeadId: lead.id,
      decisionJson: JSON.stringify(decision),
    });
    await markProcessed(
      db,
      row.id,
      JSON.stringify({ decision, apflowLeadId: lead.id, captureLeadId: created.id }),
      created.id,
    );
    return { ok: true, coreRefId: created.id, liveEvent: 'leads' };
  } catch (e: any) {
    const error = String(e?.message ?? e ?? 'capture failed');
    await markFailed(db, row.id, error);
    return { ok: false, error };
  }
}
