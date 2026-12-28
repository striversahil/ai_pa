// modules/lead-followups/audit.ts — core_log entry for lead follow-ups.
import { writeLog, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export interface LeadFollowupLogInput {
  leadId: string;
  leadNo?: string;
  authorName: string;
  text: string;
  createdAt?: string;
}

export function leadFollowupEntry(a: LeadFollowupLogInput): LogEntry {
  return {
    domain: 'lead',
    entityType: 'lead',
    entityId: String(a.leadId),
    refLabel: String(a.leadNo ?? ''),
    action: 'followup_added',
    eventType: 'lead.followup_added',
    actorName: String(a.authorName ?? ''),
    actorType: a.authorName ? 'USER' : 'UNKNOWN',
    source: 'UI',
    note: String(a.text ?? '').slice(0, 2000),
    correlationId: String(a.leadId),
    createdAt: a.createdAt,
  };
}

export async function logLeadFollowup(a: LeadFollowupLogInput): Promise<void> {
  await writeLog(getD1Database(), leadFollowupEntry(a));
}
