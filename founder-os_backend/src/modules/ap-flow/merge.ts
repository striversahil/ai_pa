// ap-flow/merge.ts — merge a new Global Inbox message into an UNATTENDED
// digital Quick Capture lead (stage 'new' only). Uses the locked core's
// updateCaptureLead() so core rules (New-only edit, 2000-char cap, audit) stay
// in one place. Qualified/unqualified leads are never touched.

import { updateCaptureLead } from '../core/leads';
import { getCoreLeadFacts } from '../dm-leads/attribution-store';
import { listUnattendedApflowLeads } from '../dm-leads/store';
import { normalizeEmail, phoneKey } from '../dm-leads/attribution-pure';
import { blankCaptureContactPatch, mergeCaptureRawText } from './merge-pure';

export interface MergeInboundMessage {
  body: string;
  contactName?: string;
  company?: string;
  contactPhone?: string;
  contactEmail?: string;
}

export interface MergeResult {
  merged: boolean;
  leadId: string;
  reason?: string;
}

export async function mergeInboundMessageIntoCapture(
  db: any,
  leadId: string,
  message: MergeInboundMessage,
): Promise<MergeResult> {
  const body = String(message?.body ?? '').replace(/\r\n/g, '\n').trim();
  if (!body) return { merged: false, leadId, reason: 'empty' };
  const facts = await getCoreLeadFacts(db, leadId);
  if (!facts) return { merged: false, leadId, reason: 'missing' };
  if (facts.stage !== 'new') return { merged: false, leadId, reason: 'not-new' };
  const mergedRaw = mergeCaptureRawText(facts.rawText, body);
  if (!mergedRaw || mergedRaw === facts.rawText) return { merged: false, leadId, reason: 'unchanged' };
  const contactPatch = blankCaptureContactPatch(facts, {
    contactName: message.contactName,
    clientCompany: message.company,
    contactPhone: message.contactPhone,
    contactEmail: message.contactEmail,
  });
  const patch: Record<string, unknown> = { rawText: mergedRaw, ...contactPatch };
  if (facts.productText) patch.productText = facts.productText;
  const updated = await updateCaptureLead(db, leadId, patch as any);
  if (!updated.ok) return { merged: false, leadId, reason: updated.error ?? 'update-failed' };
  return { merged: true, leadId };
}

/** Same customer messaging from a fresh ap_flow conversation while an
 *  unattended New digital lead exists — match by phone/email so it merges. */
export async function findUnattendedApflowLeadByContact(
  db: any,
  message: MergeInboundMessage,
): Promise<string> {
  const pk = phoneKey(message?.contactPhone);
  const em = normalizeEmail(message?.contactEmail);
  if (!pk && !em) return '';
  const rows = await listUnattendedApflowLeads(db);
  const hit = rows.find((row) =>
    (!!pk && phoneKey(row.contactPhone) === pk)
    || (!!em && normalizeEmail(row.contactEmail) === em),
  );
  return hit?.leadId ?? '';
}
