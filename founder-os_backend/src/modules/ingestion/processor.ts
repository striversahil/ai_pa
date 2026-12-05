// processor.ts — the ONLY writer from a staged row into a domain store.
//
// lead      → Enquiry via the canonical enquiry intake (never a direct
//             core_lead write; the ERP core stays locked).
// message   → Message (wamid is UNIQUE, so a retry is a no-op).
// estimate  → normalized + linked (coreRefId). Estimate rows themselves are
//             written by the zoho-sync runner, which owns org/status rules.

import { prisma } from '../../shared/prisma-d1';
import { getAppSetting } from '../../shared/app-settings';
import { createEnquiryStore } from '../enquiries/store';
import { enquiryCreate } from '../enquiries/routes';
import { getProviderManifest } from '../integrations/gateway/manifest';
import { mapInbound } from './mappers';
import { normalizeIndianPhone } from './pure';
import { getRow, markFailed, markProcessed } from './store';
import { extractSubmission } from '../field-reporting/providers';
import { createDraftFromSubmission } from '../field-reporting/drafts';
import { sourceLookup } from '../field-reporting/sources';
import type { CanonicalEmail, CanonicalEstimate, CanonicalLead, CanonicalMessage, IngestRow, SqlDb } from './types';

export interface ProcessorContext {
  db: SqlDb;
  env: Record<string, unknown>;
}

export interface ProcessOutcome {
  ok: boolean;
  coreRefId?: string;
  error?: string;
  /** Set by the configured-form branch so the webhook broadcasts the right */
  /** live surface instead of the provider's generic enquiry event. */
  liveEvent?: string;
  fieldReportDraftId?: string;
  skipped?: string;
}

function systemViewer(source: string): any {
  // The intake only reads isRoot + scopes; an ingestion actor is neither root
  // nor able to see procurement margins, so it gets the plainest viewer.
  return {
    user: { id: 'ingestion', email: '', name: `Ingestion (${source})` },
    scopes: [],
    roles: [],
    isRoot: false,
    isAdmin: false,
  };
}

/** Integration lead intake kill switch (Setting enquiries:integration_intake,
 * default OFF — founder decision 2026-12-03: portal/form leads must stop
 * landing in Sales Enquiries). A halted submission is still staged, then
 * marked processed with a skip reason: nothing retries, nothing is lost, and
 * re-enabling the switch never back-floods the pipeline. Fail-closed: an
 * unreadable setting halts rather than admits.
 * Manual (POST /api/enquiries) and field-staff enquiries never pass here. */
async function intakePaused(): Promise<boolean> {
  try {
    return (await getAppSetting('enquiries:integration_intake')) !== 'on';
  } catch {
    return true;
  }
}

async function existingEnquiryId(db: SqlDb, phone: string): Promise<string> {
  if (!phone) return '';
  const digits = phone.replace(/[^0-9]/g, '').slice(-10);
  const hit = await db
    .prepare('SELECT "id" FROM "Enquiry" WHERE "contactPhone" IN (?, ?) ORDER BY "createdAt" DESC LIMIT 1')
    .bind(phone, digits)
    .first<{ id: string }>();
  return String(hit?.id ?? '');
}

async function routeLead(ctx: ProcessorContext, lead: CanonicalLead): Promise<{ ref: string; linked: boolean }> {
  const phone = normalizeIndianPhone(lead.phone) || lead.phone;
  const existing = await existingEnquiryId(ctx.db, phone);
  if (existing) return { ref: existing, linked: true };

  const created = await enquiryCreate(createEnquiryStore(ctx.env), systemViewer(lead.source), {
    source: 'B2B',
    contactName: lead.contactName,
    clientCompany: lead.company,
    contactPhone: phone,
    contactEmail: lead.email,
    location: [lead.city, lead.state].filter(Boolean).join(', '),
    title: lead.productInterest || `Portal lead — ${lead.source}`,
    description: lead.rawNotes,
    sourceLead: `${lead.source}${lead.instanceKey && lead.instanceKey !== 'default' ? `:${lead.instanceKey}` : ''}`,
    priority: lead.priority,
    // External captures enter the core ledger unqualified (founder decision):
    // the core mirror derives status=unqualified from this enquiry.
    qualified: false,
  });
  if (created.status !== 201) {
    throw new Error(`enquiry intake rejected the lead: ${(created.body as any)?.error ?? created.status}`);
  }
  return { ref: String((created.body as any)?.id ?? ''), linked: false };
}

async function routeMessage(message: CanonicalMessage): Promise<{ ref: string; linked: boolean }> {
  if (!message.externalId) throw new Error('message has no provider id');
  try {
    await prisma.message.create({
      data: {
        id: crypto.randomUUID(),
        wahaMessageId: `wa:${message.externalId}`,
        chatId: message.from || message.contactName,
        sender: 'contact',
        body: message.text || `[${message.mediaUrl || 'media'}]`,
        timestamp: new Date(message.timestamp),
      },
    });
    return { ref: message.externalId, linked: false };
  } catch (error: any) {
    // UNIQUE wamid = the exact same message again; that is a success, not a
    // failure, or Meta's retries would fill the dead-letter queue.
    if (/UNIQUE|constraint/i.test(String(error?.message ?? ''))) {
      return { ref: message.externalId, linked: true };
    }
    throw error;
  }
}

function routeEstimate(estimate: CanonicalEstimate): { ref: string; linked: boolean } {
  const ref = estimate.estimateNumber || estimate.externalId;
  if (!ref) throw new Error('estimate has no number or id');
  return { ref, linked: false };
}

async function routeEmail(email: CanonicalEmail): Promise<{ ref: string; linked: boolean }> {
  if (!email.externalId && !email.subject) throw new Error('email has no message id or subject');
  const existing = await prisma.email.findFirst({
    where: { sender: email.from || email.fromName, subject: email.subject, body: email.body },
  }).catch(() => null);
  if (existing) return { ref: String((existing as any).id ?? ''), linked: true };
  const created = await prisma.email.create({
    data: {
      id: crypto.randomUUID(),
      subject: email.subject.slice(0, 500),
      sender: (email.from || email.fromName || 'unknown').slice(0, 300),
      body: email.body,
      processed: false,
    },
  });
  return { ref: String((created as any)?.id ?? ''), linked: false };
}

export async function processIngestedRow(ctx: ProcessorContext, id: string): Promise<ProcessOutcome> {
  const row: IngestRow | null = await getRow(ctx.db, id);
  if (!row) return { ok: false, error: 'ingested row not found' };
  let payload: Record<string, any> = {};
  try {
    payload = JSON.parse(row.rawPayload || '{}');
  } catch {
    await markFailed(ctx.db, id, 'raw payload is not JSON');
    return { ok: false, error: 'raw payload is not JSON' };
  }

  // Configured field-report form: this branch runs BEFORE lead mapping so a
  // daily visit report can never fall into the enquiry intake (or its halt).
  const providerKey = String(row.source).split(':')[0];
  const accountKey = String(row.instanceKey || String(row.source).split(':')[1] || '');
  let formSubmission: any = null;
  try { formSubmission = extractSubmission(providerKey, payload); } catch { formSubmission = null; }
  if (formSubmission) {
    const lookup = await sourceLookup(ctx.db, providerKey, accountKey, String(formSubmission.formId ?? ''));
    if (lookup.paused) {
      await markProcessed(ctx.db, id, JSON.stringify({ skipped: 'source_paused', formId: formSubmission.formId }), '');
      return { ok: true, liveEvent: 'integrations', skipped: 'source_paused' };
    }
    if (lookup.source) {
      try {
        const result = await createDraftFromSubmission(ctx.db, lookup.source, formSubmission, row.receivedAt);
        await markProcessed(
          ctx.db, id,
          JSON.stringify({ kind: 'field_report', draftId: result.draft.id, created: result.created }),
          result.draft.id,
        );
        return {
          ok: true, coreRefId: result.draft.id, fieldReportDraftId: result.draft.id,
          liveEvent: 'field-staff',
        };
      } catch (error: any) {
        const message = String(error?.message ?? 'field report ingestion failed');
        await markFailed(ctx.db, id, message);
        return { ok: false, error: message };
      }
    }
  }

  const mapped = mapInbound(row.source, payload, {
    source: row.source,
    instanceKey: row.instanceKey,
    receivedAt: row.receivedAt,
  });
  const canonical = mapped.lead ?? mapped.estimate ?? mapped.message ?? mapped.email ?? null;
  const normalized = JSON.stringify({ canonical, warnings: mapped.warnings });

  try {
    // Lead intake halt: stage + acknowledge, create nothing. Messages,
    // emails and estimates keep flowing (the switch is lead-only).
    if (canonical?.kind === 'lead' && (await intakePaused())) {
      await markProcessed(ctx.db, id, JSON.stringify({ skipped: 'intake_paused', canonical }), '');
      return { ok: true };
    }
    if (!canonical) {
      // Delivery-status callbacks and provider pings: staged + acknowledged.
      await markProcessed(ctx.db, id, normalized, '');
      return { ok: true };
    }
    const base = String(row.source).split(':')[0];
    const sink = getProviderManifest(base)?.inbound.targetSink;
    if (sink === 'raw_store_only') {
      await markProcessed(ctx.db, id, normalized, '');
      return { ok: true };
    }
    const routed =
      canonical.kind === 'email' ? await routeEmail(canonical)
      : canonical.kind === 'lead' ? await routeLead(ctx, canonical)
      : canonical.kind === 'message' ? await routeMessage(canonical)
      : routeEstimate(canonical);
    await markProcessed(ctx.db, id, normalized, routed.ref);
    return { ok: true, coreRefId: routed.ref };
  } catch (error: any) {
    const message = String(error?.message ?? 'processing failed');
    await markFailed(ctx.db, id, message);
    return { ok: false, error: message };
  }
}
