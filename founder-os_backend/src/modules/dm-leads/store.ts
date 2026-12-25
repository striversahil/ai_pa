// dm-leads/store.ts — hlp_dm_lead persistence + DM lead reads (raw D1).
//
// Helpers reference core_lead.id only. No core_* writes live here.

export interface DmLeadOriginInput {
  leadId: string;
  origin: 'ap_flow' | 'manual';
  apflowLeadId?: string | null;
  decisionJson?: string;
}

export async function recordDmLeadOrigin(db: any, input: DmLeadOriginInput): Promise<void> {
  const now = new Date().toISOString();
  await db.prepare(
    `INSERT INTO hlp_dm_lead (leadId, origin, apflowLeadId, decisionJson, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(leadId) DO UPDATE SET
       origin = excluded.origin,
       apflowLeadId = excluded.apflowLeadId,
       decisionJson = excluded.decisionJson,
       updatedAt = excluded.updatedAt`,
  ).bind(
    String(input.leadId),
    String(input.origin),
    input.apflowLeadId ? String(input.apflowLeadId) : null,
    String(input.decisionJson ?? ''),
    now,
    now,
  ).run();
}

export async function findDmLeadByApflowId(db: any, apflowLeadId: string): Promise<string> {
  try {
    const row: any = await db.prepare(
      `SELECT leadId FROM hlp_dm_lead WHERE apflowLeadId = ? LIMIT 1`,
    ).bind(String(apflowLeadId)).first().catch(() => null);
    return String(row?.leadId ?? '');
  } catch {
    return '';
  }
}

export async function listDmLeadsInRange(db: any, from: string, to: string): Promise<any[]> {
  try {
    const res: any = await db.prepare(
      `SELECT l.* FROM "core_lead" l
         INNER JOIN hlp_dm_lead d ON d.leadId = l."id"
        WHERE l."stage" <> '' AND l."occurredAt" >= ? AND l."occurredAt" <= ?
        ORDER BY l."occurredAt" DESC, l."createdAt" DESC
        LIMIT 1000`,
    ).bind(String(from), String(to)).all().catch(() => null);
    return ((res?.results ?? []) as any[]);
  } catch {
    return [];
  }
}

export async function enquiryLabelsByIds(db: any, ids: string[]): Promise<Map<string, any>> {
  const out = new Map<string, any>();
  const clean = [...new Set((ids ?? []).map((s) => String(s ?? '')).filter(Boolean))];
  if (!clean.length) return out;
  try {
    const placeholders = clean.map(() => '?').join(',');
    const res: any = await db.prepare(
      `SELECT "id", "title", "enquiryNumber", "dailyNo" FROM "Enquiry" WHERE "id" IN (${placeholders})`,
    ).bind(...clean).all().catch(() => null);
    for (const row of ((res?.results ?? []) as any[])) {
      out.set(String(row?.id ?? ''), row);
    }
  } catch { /* best-effort labels */ }
  return out;
}
