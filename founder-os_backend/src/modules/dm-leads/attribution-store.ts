// dm-leads/attribution-store.ts — hlp_dm_lead_attribution persistence + the
// read-only core_lead facts needed by the resolver. No core_* writes live here.

import {
  emptyAttribution,
  normalizeMatch,
  type LeadAttribution,
  type LeadAttributionMatch,
} from './attribution-pure';

export interface CoreLeadFacts {
  id: string;
  stage: string;
  sourceName: string;
  contactPhone: string;
  contactEmail: string;
  contactName: string;
  clientCompany: string;
  rawText: string;
  productText: string;
  occurredAt: string;
  createdAt: string;
}

export async function getCoreLeadFacts(db: any, leadId: string): Promise<CoreLeadFacts | null> {
  try {
    if (!db || !leadId) return null;
    const row: any = await db.prepare(
      `SELECT "id", "stage", "sourceName", "contactPhone", "contactEmail", "contactName",
              "clientCompany", "rawText", "productText", "occurredAt", "createdAt"
         FROM "core_lead" WHERE "id" = ? LIMIT 1`,
    ).bind(String(leadId)).first().catch(() => null);
    if (!row) return null;
    return {
      id: String(row.id ?? ''),
      stage: String(row.stage ?? ''),
      sourceName: String(row.sourceName ?? ''),
      contactPhone: String(row.contactPhone ?? ''),
      contactEmail: String(row.contactEmail ?? ''),
      contactName: String(row.contactName ?? ''),
      clientCompany: String(row.clientCompany ?? ''),
      rawText: String(row.rawText ?? ''),
      productText: String(row.productText ?? ''),
      occurredAt: String(row.occurredAt ?? ''),
      createdAt: String(row.createdAt ?? ''),
    };
  } catch {
    return null;
  }
}

function rowToAttribution(row: any): LeadAttribution {
  let matches: LeadAttributionMatch[] = [];
  try {
    const parsed = JSON.parse(String(row?.matchesJson ?? '[]'));
    if (Array.isArray(parsed)) matches = parsed as LeadAttributionMatch[];
  } catch { /* malformed snapshot → fall through to primary columns */ }
  const kind = String(row?.kind ?? 'none');
  if (!matches.length && kind !== 'none') {
    const primary = normalizeMatch({
      kind: kind as LeadAttributionMatch['kind'],
      channelLabel: String(row?.channelLabel ?? ''),
      campaignId: String(row?.campaignId ?? ''),
      campaignName: String(row?.campaignName ?? ''),
      adId: String(row?.adId ?? ''),
      adName: String(row?.adName ?? ''),
      templateName: String(row?.templateName ?? ''),
      subject: String(row?.subject ?? ''),
      sentAt: String(row?.sentAt ?? ''),
      matchedBy: String(row?.matchedBy ?? ''),
    });
    if (primary) matches = [primary];
  }
  const primary = matches[0] ?? null;
  return {
    kind: primary?.kind ?? 'none',
    primary,
    matches,
    resolvedAt: String(row?.resolvedAt ?? ''),
  };
}

export async function getLeadAttribution(db: any, leadId: string): Promise<LeadAttribution | null> {
  try {
    if (!db || !leadId) return null;
    const row: any = await db.prepare(
      `SELECT * FROM hlp_dm_lead_attribution WHERE leadId = ? LIMIT 1`,
    ).bind(String(leadId)).first().catch(() => null);
    return row ? rowToAttribution(row) : null;
  } catch {
    return null;
  }
}

export async function getLeadAttributions(db: any, leadIds: string[]): Promise<Map<string, LeadAttribution>> {
  const out = new Map<string, LeadAttribution>();
  const ids = [...new Set((leadIds ?? []).map((id) => String(id ?? '').trim()).filter(Boolean))];
  if (!db || !ids.length) return out;
  try {
    const placeholders = ids.map(() => '?').join(',');
    const res: any = await db.prepare(
      `SELECT * FROM hlp_dm_lead_attribution WHERE leadId IN (${placeholders})`,
    ).bind(...ids).all().catch(() => null);
    for (const row of ((res?.results ?? []) as any[])) {
      const id = String(row?.leadId ?? '');
      if (id) out.set(id, rowToAttribution(row));
    }
  } catch { /* best-effort snapshot read */ }
  return out;
}

export async function saveLeadAttribution(
  db: any,
  leadId: string,
  attribution: LeadAttribution,
): Promise<void> {
  if (!db || !leadId) return;
  const now = new Date().toISOString();
  const primary = attribution.primary;
  try {
    await db.prepare(
      `INSERT INTO hlp_dm_lead_attribution
         (leadId, kind, channelLabel, campaignId, campaignName, adId, adName,
          templateName, subject, sentAt, matchedBy, matchesJson, resolvedAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(leadId) DO UPDATE SET
         kind = excluded.kind,
         channelLabel = excluded.channelLabel,
         campaignId = excluded.campaignId,
         campaignName = excluded.campaignName,
         adId = excluded.adId,
         adName = excluded.adName,
         templateName = excluded.templateName,
         subject = excluded.subject,
         sentAt = excluded.sentAt,
         matchedBy = excluded.matchedBy,
         matchesJson = excluded.matchesJson,
         resolvedAt = excluded.resolvedAt,
         updatedAt = excluded.updatedAt`,
    ).bind(
      String(leadId),
      String(attribution.kind || 'none'),
      String(primary?.channelLabel ?? ''),
      String(primary?.campaignId ?? ''),
      String(primary?.campaignName ?? ''),
      String(primary?.adId ?? ''),
      String(primary?.adName ?? ''),
      String(primary?.templateName ?? ''),
      String(primary?.subject ?? ''),
      String(primary?.sentAt ?? ''),
      String(primary?.matchedBy ?? ''),
      JSON.stringify(attribution.matches ?? []),
      String(attribution.resolvedAt ?? now),
      now,
    ).run();
  } catch { /* attribution is best-effort; capture/dashboard still work */ }
}

export async function deleteLeadAttribution(db: any, leadId: string): Promise<void> {
  try {
    await db.prepare(`DELETE FROM hlp_dm_lead_attribution WHERE leadId = ?`).bind(String(leadId)).run();
  } catch { /* best-effort cleanup */ }
}

export async function listApflowLeadIds(db: any): Promise<string[]> {
  try {
    const res: any = await db.prepare(
      `SELECT leadId FROM hlp_dm_lead
        WHERE origin = 'ap_flow' AND apflowLeadId IS NOT NULL AND apflowLeadId <> ''
        ORDER BY createdAt DESC LIMIT 1000`,
    ).all().catch(() => null);
    return ((res?.results ?? []) as any[]).map((r) => String(r.leadId ?? '')).filter(Boolean);
  } catch {
    return [];
  }
}

export function emptyStoredAttribution(): LeadAttribution {
  return emptyAttribution();
}
