// dm-leads/store.ts — hlp_dm_lead persistence + DM lead reads (raw D1).
//
// Helpers reference core_lead.id only. No core_* writes live here.

export interface DmLeadOriginInput {
  leadId: string;
  origin: 'ap_flow' | 'manual';
  apflowLeadId?: string | null;
  decisionJson?: string;
}

/** Minimal lead facts carried on the live `leads` event so the Sales view
 *  can flash a bottom-right digital-lead alert without another fetch. */
export interface DigitalLeadSummary {
  id: string;
  leadNo: string;
  sourceName: string;
  contactName: string;
  clientCompany: string;
  rawText: string;
  createdAt: string;
}

export async function getDigitalLeadSummary(db: any, leadId: string): Promise<DigitalLeadSummary | null> {
  try {
    if (!db || !leadId) return null;
    const row: any = await db.prepare(
      `SELECT "id", "leadNo", "sourceName", "contactName", "clientCompany", "rawText", "createdAt"
         FROM "core_lead" WHERE "id" = ? LIMIT 1`,
    ).bind(String(leadId)).first().catch(() => null);
    if (!row) return null;
    return {
      id: String(row.id ?? ''),
      leadNo: String(row.leadNo ?? ''),
      sourceName: String(row.sourceName ?? ''),
      contactName: String(row.contactName ?? ''),
      clientCompany: String(row.clientCompany ?? ''),
      rawText: String(row.rawText ?? '').slice(0, 500),
      createdAt: String(row.createdAt ?? ''),
    };
  } catch {
    return null;
  }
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

const APFLOW_CLAIM_PREFIX = 'apflow-claim:';
const APFLOW_CLAIM_STALE_MS = 5 * 60 * 1000;

const isApflowClaim = (leadId: string): boolean => leadId.startsWith(APFLOW_CLAIM_PREFIX);

/** Reserve the ap_flow lead id atomically BEFORE creating the capture row.
 *  Concurrent inbound messages for a new conversation then have exactly one
 *  winner; late workers see the existing capture or the fresh in-flight claim.
 *  A stale claim (worker died mid-flight) is released after 5 minutes. */
export async function reserveApflowLead(
  db: any,
  apflowLeadId: string,
): Promise<{ kind: 'claimed'; claimId: string } | { kind: 'existing'; leadId: string } | { kind: 'busy' }> {
  const id = String(apflowLeadId);
  const claimId = APFLOW_CLAIM_PREFIX + id;
  const now = new Date().toISOString();
  const claim = async (): Promise<boolean> => {
    try {
      const res: any = await db.prepare(
        `INSERT OR IGNORE INTO hlp_dm_lead (leadId, origin, apflowLeadId, decisionJson, createdAt, updatedAt)
         VALUES (?, 'ap_flow', ?, '', ?, ?)`,
      ).bind(claimId, id, now, now).run();
      return Number(res?.meta?.changes ?? 0) > 0;
    } catch {
      return false;
    }
  };
  if (await claim()) return { kind: 'claimed', claimId };
  const row: any = await db.prepare(
    `SELECT leadId, createdAt FROM hlp_dm_lead WHERE apflowLeadId = ? LIMIT 1`,
  ).bind(id).first().catch(() => null);
  const leadId = String(row?.leadId ?? '');
  if (!leadId) {
    if (await claim()) return { kind: 'claimed', claimId };
    return { kind: 'busy' };
  }
  if (!isApflowClaim(leadId)) return { kind: 'existing', leadId };
  const created = Date.parse(String(row?.createdAt ?? ''));
  if (Number.isFinite(created) && Date.now() - created > APFLOW_CLAIM_STALE_MS) {
    await db.prepare(`DELETE FROM hlp_dm_lead WHERE leadId = ? AND apflowLeadId = ?`)
      .bind(leadId, id).run().catch(() => null);
    if (await claim()) return { kind: 'claimed', claimId };
  }
  return { kind: 'busy' };
}

export async function finalizeApflowLead(
  db: any,
  claimId: string,
  leadId: string,
  decisionJson: string,
): Promise<void> {
  await db.prepare(
    `UPDATE hlp_dm_lead
        SET leadId = ?, origin = 'ap_flow', decisionJson = ?, updatedAt = ?
      WHERE leadId = ?`,
  ).bind(String(leadId), String(decisionJson ?? ''), new Date().toISOString(), String(claimId)).run();
}

export async function releaseApflowClaim(db: any, claimId: string): Promise<void> {
  await db.prepare(`DELETE FROM hlp_dm_lead WHERE leadId = ?`).bind(String(claimId)).run().catch(() => null);
}

export async function findDmLeadByApflowId(db: any, apflowLeadId: string): Promise<string> {
  try {
    const row: any = await db.prepare(
      `SELECT leadId, createdAt FROM hlp_dm_lead WHERE apflowLeadId = ? LIMIT 1`,
    ).bind(String(apflowLeadId)).first().catch(() => null);
    const leadId = String(row?.leadId ?? '');
    if (!leadId || !isApflowClaim(leadId)) return leadId;
    const created = Date.parse(String(row?.createdAt ?? ''));
    if (Number.isFinite(created) && Date.now() - created > APFLOW_CLAIM_STALE_MS) {
      await db.prepare(`DELETE FROM hlp_dm_lead WHERE leadId = ? AND apflowLeadId = ?`)
        .bind(leadId, String(apflowLeadId)).run().catch(() => null);
    }
    return '';
  } catch {
    return '';
  }
}

export async function getDmLeadOrigin(db: any, leadId: string): Promise<{ leadId: string; origin: string; apflowLeadId: string | null } | null> {
  try {
    const row: any = await db.prepare(
      `SELECT leadId, origin, apflowLeadId FROM hlp_dm_lead WHERE leadId = ? LIMIT 1`,
    ).bind(String(leadId)).first().catch(() => null);
    if (!row) return null;
    return {
      leadId: String(row.leadId ?? ''),
      origin: String(row.origin ?? ''),
      apflowLeadId: row.apflowLeadId ? String(row.apflowLeadId) : null,
    };
  } catch {
    return null;
  }
}

/** Remove a digital lead from the DM dashboard after its capture row has been
 *  closed through core (the lead record stays in Quick Capture for audit). */
export async function deleteDmLeadOrigin(db: any, leadId: string): Promise<boolean> {
  try {
    const res: any = await db.prepare(`DELETE FROM hlp_dm_lead WHERE leadId = ?`)
      .bind(String(leadId)).run();
    return Number(res?.meta?.changes ?? 0) > 0;
  } catch {
    return false;
  }
}

export interface UnattendedApflowLead {
  leadId: string;
  apflowLeadId: string;
  contactPhone: string;
  contactEmail: string;
}

/** New (unattended) ap_flow capture leads for phone/email fallback merging. */
export async function listUnattendedApflowLeads(db: any): Promise<UnattendedApflowLead[]> {
  try {
    const res: any = await db.prepare(
      `SELECT d.leadId, d.apflowLeadId, l.contactPhone, l.contactEmail
         FROM hlp_dm_lead d
         INNER JOIN "core_lead" l ON l."id" = d.leadId
        WHERE d.origin = 'ap_flow' AND l."stage" = 'new'
        ORDER BY l."createdAt" DESC LIMIT 500`,
    ).all().catch(() => null);
    return ((res?.results ?? []) as any[]).map((r) => ({
      leadId: String(r.leadId ?? ''),
      apflowLeadId: String(r.apflowLeadId ?? ''),
      contactPhone: String(r.contactPhone ?? ''),
      contactEmail: String(r.contactEmail ?? ''),
    })).filter((r) => r.leadId);
  } catch {
    return [];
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
