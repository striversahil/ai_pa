// modules/lead-followups/service.ts — list/add follow-ups + enquiry mirroring.
import { logLeadFollowup } from './audit';
import {
  getCaptureLeadRef, getFollowup, insertFollowup, listFollowups,
  mirrorFollowupsToEnquiry,
} from './store';
import { parseFollowupInput } from './parse';
import type { CaptureLeadRef, LeadFollowup } from './types';

export { listFollowups };

export interface AddFollowupActor { id: string; name: string }

export interface AddFollowupResult {
  followup: LeadFollowup;
  enquiryId: string;
  mirroredCommentIds: string[];
}

export async function addLeadFollowup(
  db: any, lead: CaptureLeadRef, body: unknown, actor: AddFollowupActor,
): Promise<{ ok: true; result: AddFollowupResult } | { ok: false; error: string }> {
  const parsed = parseFollowupInput(body);
  if (!parsed.ok) return parsed;
  const now = new Date().toISOString();
  const followup = await insertFollowup(db, {
    leadId: lead.id,
    authorId: String(actor.id ?? '').slice(0, 80),
    authorName: String(actor.name ?? 'agent').slice(0, 120),
    text: parsed.value.text,
    nextFollowUpAt: parsed.value.nextFollowUpAt,
    attachmentsJson: JSON.stringify(parsed.value.attachments),
    createdAt: now,
  });
  let mirroredCommentIds: string[] = [];
  if (lead.enquiryId) {
    mirroredCommentIds = await mirrorFollowupsToEnquiry(db, lead.id, lead.enquiryId).catch(() => []);
  }
  await logLeadFollowup({
    leadId: lead.id, leadNo: lead.leadNo, authorName: followup.authorName,
    text: followup.text || followup.attachments.map((a) => a.name).join(', '), createdAt: now,
  }).catch(() => {});
  const saved = (await getFollowup(db, followup.id).catch(() => null)) ?? followup;
  return { ok: true, result: { followup: saved, enquiryId: lead.enquiryId, mirroredCommentIds } };
}

export async function mirrorLeadFollowupsToEnquiry(db: any, leadId: string, enquiryId: string): Promise<string[]> {
  return mirrorFollowupsToEnquiry(db, leadId, enquiryId).catch(() => []);
}

export { getCaptureLeadRef };
