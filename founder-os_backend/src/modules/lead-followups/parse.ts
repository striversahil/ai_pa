// modules/lead-followups/parse.ts — sync-only validation for follow-up input.
// Never imports I/O. Guards bundle this file directly.
import type { FollowupAttachmentType, LeadFollowupAttachment, LeadFollowupInput } from './types';

export const FOLLOWUP_TEXT_MAX = 4000;
export const FOLLOWUP_ATTACHMENTS_MAX = 5;
export const FOLLOWUP_ATTACHMENT_NAME_MAX = 200;

const TYPES = new Set<FollowupAttachmentType>(['image', 'video', 'pdf']);

function cleanText(v: unknown): string {
  return String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, FOLLOWUP_TEXT_MAX);
}

function cleanNextAt(v: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const raw = String(v ?? '').trim();
  if (!raw) return { ok: true, value: '' };
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return { ok: false, error: 'next follow-up date/time is invalid' };
  return { ok: true, value: new Date(t).toISOString() };
}

function safeAttachmentUrl(raw: string): boolean {
  const url = raw.trim();
  if (!url || url.length > 1200) return false;
  if (url.startsWith('/api/enquiries/files/') || url.startsWith('/api/chat/files/')) return true;
  return /^https?:\/\//i.test(url);
}

function parseAttachments(raw: unknown): { ok: true; value: LeadFollowupAttachment[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'attachments must be a list' };
  if (raw.length > FOLLOWUP_ATTACHMENTS_MAX) return { ok: false, error: `too many attachments (max ${FOLLOWUP_ATTACHMENTS_MAX})` };
  const out: LeadFollowupAttachment[] = [];
  for (const item of raw) {
    const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const url = String(rec.url ?? '').trim();
    if (!safeAttachmentUrl(url)) return { ok: false, error: 'attachment link is invalid' };
    const name = String(rec.name ?? '').trim().slice(0, FOLLOWUP_ATTACHMENT_NAME_MAX) || 'Attachment';
    const kind = String(rec.type ?? rec.mime ?? '').toLowerCase();
    const type: FollowupAttachmentType = TYPES.has(kind as FollowupAttachmentType)
      ? kind as FollowupAttachmentType
      : kind.startsWith('image/') ? 'image' : kind.startsWith('video/') ? 'video' : 'pdf';
    out.push({ name, type, url });
  }
  return { ok: true, value: out };
}

export function parseFollowupInput(body: unknown): { ok: true; value: LeadFollowupInput } | { ok: false; error: string } {
  const rec = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const text = cleanText(rec.text);
  const attachments = parseAttachments(rec.attachments);
  if (!attachments.ok) return attachments;
  if (!text && !attachments.value.length) return { ok: false, error: 'write a follow-up comment or attach a file' };
  const next = cleanNextAt(rec.nextFollowUpAt);
  if (!next.ok) return next;
  return { ok: true, value: { text, nextFollowUpAt: next.value, attachments: attachments.value } };
}

/** Content mirrored into the enquiry's sales comment thread. Preserves the lead
 *  author's name in the text (EnquiryComment.agentId is numeric roster-based). */
export function mirrorCommentContent(input: {
  authorName: string; text: string; attachments: LeadFollowupAttachment[];
}): string {
  const lines: string[] = [];
  lines.push(`Lead follow-up by ${input.authorName || 'Agent'}:`);
  if (input.text) lines.push(input.text);
  for (const a of input.attachments) lines.push(`Attachment: ${a.name} — ${a.url}`);
  return lines.join('\n').slice(0, 4500);
}
