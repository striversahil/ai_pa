// ap-flow/service.ts — ap_flow Global Inbox lead intake.
//
// One staged row (hlp_ingested_data source='ap_flow') → decision model
// (`typesafe/jev-1.16` via the unified AI gateway's OpenRouter Decisions
// endpoint) → if it is a lead, a Sales Quick Capture lead through the locked
// core's createCaptureLead(), tagged in hlp_dm_lead(origin='ap_flow') and
// assigned to the active Sales Head.
import { getGateway } from '../../shared/ai-gateway';
import { getAppSettings, parseAiProvidersJson } from '../../shared/app-settings';
import { createCaptureLead } from '../core/leads';
import { markFailed, markProcessed } from '../ingestion/store';
import type { IngestRow } from '../ingestion/types';
import { recordWorkflowReceipt } from '../workflows/receipts';
import {
  finalizeApflowLead,
  findDmLeadByApflowId,
  getDigitalLeadSummary,
  releaseApflowClaim,
  reserveApflowLead,
  type DigitalLeadSummary,
} from '../dm-leads/store';
import { resolveSalesHeadId } from '../dm-leads/sales-head';
import { saveExplicitApflowAttribution } from '../dm-leads/attribution';
import {
  findUnattendedApflowLeadByContact,
  mergeInboundMessageIntoCapture,
  type MergeInboundMessage,
} from './merge';
import {
  APFLOW_DECISION_MODEL,
  buildCaptureInput,
  buildDecisionQuestions,
  buildDecisionState,
  inboundMessageAsLead,
  parseApflowAttribution,
  parseApflowDecision,
  parseApflowEvent,
  parseApflowInboundMessage,
  shouldDeferApflowLead,
  type ApflowDecision,
  type ApflowLead,
} from './pure';

export interface ApflowProcessOutcome {
  ok: boolean;
  error?: string;
  coreRefId?: string;
  liveEvent?: string;
  digitalLead?: DigitalLeadSummary | null;
  merged?: boolean;
}

function payloadFromRow(row: IngestRow): any {
  try { return JSON.parse(String(row.rawPayload ?? '{}')); } catch { return {}; }
}

/** The Decisions API lives on OpenRouter; pick the enabled provider that owns
 *  it (the model listed explicitly, else an OpenRouter base URL). */
function decisionProviderId(cfg: ReturnType<typeof parseAiProvidersJson>): string {
  const providers: any[] = (cfg as any)?.providers ?? [];
  const hit = providers.find((p) => {
    if (!p || p?.enabled === false) return false;
    const models = Array.isArray(p?.models) && p.models.length ? p.models : [p?.model];
    if (Array.isArray(models) && models.includes(APFLOW_DECISION_MODEL)) return true;
    return /openrouter\.ai/i.test(String(p?.baseUrl ?? p?.baseURL ?? ''));
  });
  return String(hit?.id ?? '');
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
  const provider = decisionProviderId(cfg);
  if (!provider) throw new Error(`decision model ${APFLOW_DECISION_MODEL} needs an enabled OpenRouter provider in Settings`);
  const out = await gw.decide({
    provider,
    model: APFLOW_DECISION_MODEL,
    questions: buildDecisionQuestions(),
    state: buildDecisionState(lead),
    timeoutMs: 30_000,
    totalTimeoutMs: 45_000,
    maxAttempts: 2,
  });
  return parseApflowDecision(out);
}

async function captureAcceptedApflowLead(
  ctx: { db: any; env: Record<string, unknown> },
  row: IngestRow,
  lead: ApflowLead,
  decision: ApflowDecision,
  mergeMessage?: MergeInboundMessage | null,
): Promise<ApflowProcessOutcome> {
  const db = ctx.db;
  const reservation = await reserveApflowLead(db, lead.id);
  if (reservation.kind !== 'claimed') {
    let existing = reservation.kind === 'existing' ? reservation.leadId : '';
    // A simultaneous first message lost the claim while the winner is still
    // finishing createCaptureLead — wait briefly and merge instead of dropping it.
    if (mergeMessage && !existing) {
      for (let attempt = 0; attempt < 4 && !existing; attempt += 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
        existing = await findDmLeadByApflowId(db, lead.id);
      }
    }
    if (mergeMessage && existing) {
      const merged = await mergeInboundMessageIntoCapture(db, existing, mergeMessage);
      const explicit = parseApflowAttribution(payloadFromRow(row));
      if (explicit) await saveExplicitApflowAttribution(db, existing, explicit);
      await markProcessed(
        db,
        row.id,
        JSON.stringify({
          duplicate: true,
          mergedInto: existing,
          apflowLeadId: lead.id,
          captureLeadId: existing,
          merged: merged.merged,
        }),
        existing,
      );
      return {
        ok: true,
        coreRefId: existing,
        ...(merged.merged ? { merged: true, liveEvent: 'leads' } : {}),
      };
    }
    await markProcessed(
      db,
      row.id,
      JSON.stringify({
        duplicate: true,
        inProgress: reservation.kind === 'busy',
        apflowLeadId: lead.id,
        captureLeadId: existing,
      }),
      existing,
    );
    return { ok: true, coreRefId: existing, liveEvent: existing ? 'leads' : undefined };
  }
  try {
    const salesHeadId = await resolveSalesHeadId(db);
    const created = await createCaptureLead(db, buildCaptureInput(lead, salesHeadId), {
      name: 'ap_flow',
      role: 'agent',
      regions: null,
    });
    if (!created.ok || !created.id) throw new Error(created.error ?? 'capture failed');
    await finalizeApflowLead(db, reservation.claimId, created.id, JSON.stringify(decision));
    await markProcessed(
      db,
      row.id,
      JSON.stringify({ decision, apflowLeadId: lead.id, captureLeadId: created.id }),
      created.id,
    );
    let attributionPayload: any = null;
    try { attributionPayload = JSON.parse(String(row.rawPayload ?? '{}')); } catch { /* ignore */ }
    await saveExplicitApflowAttribution(db, created.id, parseApflowAttribution(attributionPayload));
    const digitalLead = await getDigitalLeadSummary(db, created.id);
    return { ok: true, coreRefId: created.id, liveEvent: 'leads', digitalLead };
  } catch (e: any) {
    await releaseApflowClaim(db, reservation.claimId);
    const error = String(e?.message ?? e ?? 'capture failed');
    await markFailed(db, row.id, error);
    return { ok: false, error };
  }
}

async function processApflowInboundMessage(
  ctx: { db: any; env: Record<string, unknown> },
  row: IngestRow,
  payload: any,
): Promise<ApflowProcessOutcome> {
  const db = ctx.db;
  const msg = parseApflowInboundMessage(payload);
  if (!msg) {
    await markProcessed(db, row.id, JSON.stringify({ skipped: 'not an inbound message', eventType: payload?.type ?? row.eventType }), '');
    return { ok: true };
  }
  const apflowLeadId = msg.leadId || msg.conversationId;
  if (msg.contactPhone && msg.channel.toUpperCase() === 'WHATSAPP') {
    const { stopOnReply } = await import('./messaging/service');
    await stopOnReply(db,msg.contactPhone,payload.created_at || row.receivedAt).catch(() => console.warn('[ap_flow] reply check failed'));
  }
  if (!apflowLeadId) {
    await markProcessed(db, row.id, JSON.stringify({ skipped: 'inbound message has no lead/conversation id', messageId: msg.messageId }), '');
    return { ok: true };
  }
  const mergeMessage: MergeInboundMessage = {
    body: msg.body,
    contactName: msg.contactName,
    company: msg.company,
    contactPhone: msg.contactPhone,
    contactEmail: msg.contactEmail,
  };
  const existing = await findDmLeadByApflowId(db, apflowLeadId);
  if (existing) {
    const merged = await mergeInboundMessageIntoCapture(db, existing, mergeMessage);
    const explicit = parseApflowAttribution(payload);
    if (explicit) await saveExplicitApflowAttribution(db, existing, explicit);
    await markProcessed(
      db,
      row.id,
      JSON.stringify({
        duplicate: true,
        apflowLeadId,
        captureLeadId: existing,
        messageId: msg.messageId,
        merged: merged.merged,
      }),
      existing,
    );
    return {
      ok: true,
      coreRefId: existing,
      ...(merged.merged ? { merged: true, liveEvent: 'leads' } : {}),
    };
  }
  if (!msg.body.trim()) {
    await markProcessed(db, row.id, JSON.stringify({ skipped: 'inbound message has no text content', apflowLeadId, messageId: msg.messageId }), '');
    return { ok: true };
  }
  const contactLeadId = await findUnattendedApflowLeadByContact(db, mergeMessage);
  if (contactLeadId) {
    const merged = await mergeInboundMessageIntoCapture(db, contactLeadId, mergeMessage);
    const explicit = parseApflowAttribution(payload);
    if (explicit) await saveExplicitApflowAttribution(db, contactLeadId, explicit);
    await markProcessed(
      db,
      row.id,
      JSON.stringify({
        mergedInto: contactLeadId,
        apflowLeadId,
        messageId: msg.messageId,
        merged: merged.merged,
      }),
      contactLeadId,
    );
    return {
      ok: true,
      coreRefId: contactLeadId,
      ...(merged.merged ? { merged: true, liveEvent: 'leads' } : {}),
    };
  }
  const lead = inboundMessageAsLead(msg);
  let decision: ApflowDecision;
  try {
    decision = await decideApflowLead(ctx.env, lead);
  } catch (e: any) {
    const error = `decision failed: ${String(e?.message ?? e ?? 'unknown')}`;
    await markFailed(db, row.id, error);
    return { ok: false, error };
  }
  if (!decision.isLead) {
    await markProcessed(db, row.id, JSON.stringify({ decision, apflowLeadId, captureLeadId: '', messageId: msg.messageId }), '');
    return { ok: true };
  }
  return captureAcceptedApflowLead(ctx, row, lead, decision, mergeMessage);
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
  const eventType = parsed.eventType || String(row.eventType ?? '');
  if (eventType === 'message.status_updated' || eventType === 'email.event') {
    try { await recordWorkflowReceipt(db, eventType, payload); } catch (e: any) {
      console.error('[workflows] receipt failed', e?.message);
    }
    await markProcessed(db, row.id, JSON.stringify({ skipped: 'workflow delivery receipt', eventType }), '');
    return { ok: true };
  }
  if (eventType === 'message.inbound') return processApflowInboundMessage(ctx, row, payload);
  if (!parsed.lead || (eventType && eventType !== 'lead.created')) {
    await markProcessed(
      db,
      row.id,
      JSON.stringify({ skipped: 'not a lead.created event', eventType, eventId: parsed.eventId }),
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

  // WhatsApp lead.created is emitted before the inbound message exists and
  // carries only the contact identity — defer to message.inbound.
  if (shouldDeferApflowLead(lead)) {
    await markProcessed(
      db,
      row.id,
      JSON.stringify({ deferred: 'awaiting message.inbound', apflowLeadId: lead.id, eventType }),
      '',
    );
    return { ok: true };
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

  return captureAcceptedApflowLead(ctx, row, lead, decision);
}
