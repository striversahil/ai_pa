// dm-leads/attribution.ts — resolve a digital lead's campaign from ap_flow's
// read-only D1 binding and cache the snapshot in CRM hlp_dm_lead_attribution.
// Sources: Meta Ads responses/tracking, email campaign recipients, WhatsApp
// campaign recipients. No ap_flow source-code change and no core_* writes.

import {
  emptyAttribution,
  isSentBeforeLead,
  normalizeEmail,
  normalizeMatch,
  phoneKey,
  snapshotFromMatches,
  type LeadAttribution,
  type LeadAttributionMatch,
} from './attribution-pure';
import {
  getCoreLeadFacts,
  getLeadAttribution,
  listApflowLeadIds,
  saveLeadAttribution,
} from './attribution-store';
import { getDmLeadOrigin } from './store';

async function firstRow(db: any, sql: string, binds: unknown[] = []): Promise<any> {
  try {
    return (await db.prepare(sql).bind(...binds).first()) ?? null;
  } catch {
    return null;
  }
}

async function allRows(db: any, sql: string, binds: unknown[] = []): Promise<any[]> {
  try {
    const res: any = await db.prepare(sql).bind(...binds).all();
    return Array.isArray(res?.results) ? res.results : [];
  } catch {
    return [];
  }
}

export interface ApflowAttributionInput {
  apflowLeadId: string;
  phone?: string;
  email?: string;
  channel?: string;
  occurredAt?: string;
}

export async function resolveApflowAttribution(
  apflowDb: any,
  input: ApflowAttributionInput,
): Promise<LeadAttribution> {
  const resolvedAt = new Date().toISOString();
  if (!apflowDb) return emptyAttribution(resolvedAt);
  const candidateId = String(input.apflowLeadId ?? '').trim();

  const leadRow = candidateId
    ? await firstRow(apflowDb, `SELECT id, contact_id, conversation_id FROM leads WHERE id = ? LIMIT 1`, [candidateId])
    : null;
  let convRow: any = null;
  if (leadRow?.conversation_id) {
    convRow = await firstRow(
      apflowDb,
      `SELECT id, phone, contact_id, lead_id, channel FROM conversations WHERE id = ? LIMIT 1`,
      [String(leadRow.conversation_id)],
    );
  }
  if (!convRow && candidateId) {
    convRow = await firstRow(
      apflowDb,
      `SELECT id, phone, contact_id, lead_id, channel FROM conversations
        WHERE id = ? OR lead_id = ?
        ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END LIMIT 1`,
      [candidateId, candidateId, candidateId],
    );
  }
  const contactId = String(leadRow?.contact_id ?? convRow?.contact_id ?? '');
  const contactRow = contactId
    ? await firstRow(apflowDb, `SELECT id, phone, email, name, company FROM contacts WHERE id = ? LIMIT 1`, [contactId])
    : null;
  const apflowLeadId = String(leadRow?.id ?? convRow?.lead_id ?? candidateId);
  const conversationId = String(convRow?.id ?? leadRow?.conversation_id ?? '');
  const phone = String(contactRow?.phone ?? convRow?.phone ?? input.phone ?? '');
  const email = String(contactRow?.email ?? input.email ?? '');
  const channel = String(convRow?.channel ?? input.channel ?? '');
  const leadAt = String(input.occurredAt ?? '');
  const matches: LeadAttributionMatch[] = [];

  // ── Meta Ads: CTWA referral / lead form / landing form linked to the lead ──
  const metaConds: string[] = [];
  const metaBinds: unknown[] = [];
  if (apflowLeadId) { metaConds.push('r.lead_id = ?'); metaBinds.push(apflowLeadId); }
  if (conversationId) { metaConds.push('r.conversation_id = ?'); metaBinds.push(conversationId); }
  if (contactId) { metaConds.push('r.contact_id = ?'); metaBinds.push(contactId); }
  if (metaConds.length) {
    const rows = await allRows(
      apflowDb,
      `SELECT r.type, r.campaign_meta_id, r.ad_meta_id, r.ctwa_clid, r.created_at, r.headline,
              COALESCE(NULLIF(r.campaign_name, ''), c.name, '') AS campaign_name,
              COALESCE(NULLIF(r.ad_name, ''), a.name, '') AS ad_name
         FROM meta_ad_responses r
         LEFT JOIN meta_ads_campaigns c ON c.meta_id = r.campaign_meta_id
         LEFT JOIN meta_ads_ads a ON a.meta_id = r.ad_meta_id
        WHERE ${metaConds.join(' OR ')}
        ORDER BY r.created_at DESC LIMIT 10`,
      metaBinds,
    );
    for (const row of rows) {
      const type = String(row.type ?? '').toUpperCase();
      const matchedBy = type === 'CTWA' ? 'ctwa_referral'
        : type === 'LEAD_AD' ? 'meta_lead_form'
        : type === 'LANDING_FORM' ? 'landing_form' : 'meta_ad';
      const details: Record<string, string> = {};
      if (row.headline) details.headline = String(row.headline);
      if (row.ctwa_clid) details.ctwa_clid = String(row.ctwa_clid);
      const match = normalizeMatch({
        kind: 'meta',
        channelLabel: 'Meta Ads',
        campaignId: String(row.campaign_meta_id ?? ''),
        campaignName: String(row.campaign_name ?? ''),
        adId: String(row.ad_meta_id ?? ''),
        adName: String(row.ad_name ?? ''),
        sentAt: String(row.created_at ?? ''),
        matchedBy,
        details,
      });
      if (match) matches.push(match);
    }
  }

  // ── Meta tracking links / UTM events linked to the lead/contact ──
  const trackConds: string[] = [];
  const trackBinds: unknown[] = [];
  if (apflowLeadId) { trackConds.push('e.lead_id = ?'); trackBinds.push(apflowLeadId); }
  if (contactId) { trackConds.push('e.contact_id = ?'); trackBinds.push(contactId); }
  if (trackConds.length) {
    const rows = await allRows(
      apflowDb,
      `SELECT e.utm_source, e.utm_medium, e.utm_campaign, e.utm_content, e.ctwa_clid, e.created_at,
              COALESCE(l.name, '') AS link_name, COALESCE(l.utm_campaign, '') AS link_campaign
         FROM tracking_events e
         LEFT JOIN tracking_links l ON l.id = e.link_id
        WHERE (${trackConds.join(' OR ')})
          AND (COALESCE(e.utm_campaign, '') <> '' OR COALESCE(e.ctwa_clid, '') <> '' OR LOWER(COALESCE(e.utm_source, '')) LIKE '%meta%')
        ORDER BY e.created_at DESC LIMIT 10`,
      trackBinds,
    );
    for (const row of rows) {
      const source = String(row.utm_source ?? '').toLowerCase();
      if (!row.ctwa_clid && !/meta|facebook|instagram|fb/.test(source)) continue;
      const match = normalizeMatch({
        kind: 'meta',
        channelLabel: 'Meta Ads',
        campaignName: String(row.utm_campaign ?? '') || String(row.link_campaign ?? '') || String(row.link_name ?? '') || 'Meta Ads',
        adName: String(row.utm_content ?? ''),
        sentAt: String(row.created_at ?? ''),
        matchedBy: row.ctwa_clid ? 'ctwa_click' : 'utm',
        details: row.utm_medium ? { utm_medium: String(row.utm_medium) } : undefined,
      });
      if (match) matches.push(match);
    }
  }

  // ── Email campaigns: recipient linked by lead/contact/email ──
  const emailConds: string[] = [];
  const emailBinds: unknown[] = [];
  if (apflowLeadId) { emailConds.push('r.lead_id = ?'); emailBinds.push(apflowLeadId); }
  if (contactId) { emailConds.push('r.contact_id = ?'); emailBinds.push(contactId); }
  const emailKey = normalizeEmail(email);
  if (emailKey) { emailConds.push('LOWER(r.email) = ?'); emailBinds.push(emailKey); }
  if (emailConds.length) {
    const rows = await allRows(
      apflowDb,
      `SELECT r.email, r.status, r.sent_at, r.created_at,
              c.id AS campaign_id, c.name AS campaign_name, c.subject, c.status AS campaign_status
         FROM email_recipients r
         JOIN email_campaigns c ON c.id = r.campaign_id
        WHERE (${emailConds.join(' OR ')})
          AND r.status NOT IN ('PENDING', 'SKIPPED', 'FAILED', 'CANCELLED')
        ORDER BY COALESCE(r.sent_at, r.created_at) DESC LIMIT 10`,
      emailBinds,
    );
    for (const row of rows) {
      const sentAt = String(row.sent_at ?? row.created_at ?? '');
      if (!isSentBeforeLead(sentAt, leadAt)) continue;
      const match = normalizeMatch({
        kind: 'email',
        channelLabel: 'Email',
        campaignId: String(row.campaign_id ?? ''),
        campaignName: String(row.campaign_name ?? ''),
        subject: String(row.subject ?? ''),
        sentAt,
        matchedBy: 'email_recipient',
        details: {
          ...(row.email ? { email: String(row.email) } : {}),
          ...(row.status ? { status: String(row.status) } : {}),
        },
      });
      if (match) matches.push(match);
    }
  }

  // ── WhatsApp campaigns: sent recipient matching the phone ──
  const key = phoneKey(phone);
  if (key) {
    const rows = await allRows(
      apflowDb,
      `SELECT r.phone, r.status, r.created_at, r.updated_at, r.wamid,
              c.id AS campaign_id, c.name AS campaign_name, c.started_at, t.name AS template_name
         FROM campaign_recipients r
         JOIN campaigns c ON c.id = r.campaign_id
         LEFT JOIN templates t ON t.id = c.template_id
        WHERE r.status IN ('SENT', 'DELIVERED', 'READ')
          AND substr(REPLACE(REPLACE(REPLACE(r.phone, '+', ''), ' ', ''), '-', ''), -10) = ?
        ORDER BY COALESCE(c.started_at, r.created_at) DESC LIMIT 10`,
      [key],
    );
    for (const row of rows) {
      const sentAt = String(row.started_at ?? row.created_at ?? row.updated_at ?? '');
      if (!isSentBeforeLead(sentAt, leadAt)) continue;
      const match = normalizeMatch({
        kind: 'whatsapp',
        channelLabel: 'WhatsApp',
        campaignId: String(row.campaign_id ?? ''),
        campaignName: String(row.campaign_name ?? ''),
        templateName: String(row.template_name ?? ''),
        sentAt,
        matchedBy: 'whatsapp_campaign_recipient',
        details: {
          ...(row.phone ? { phone: String(row.phone) } : {}),
          ...(row.status ? { status: String(row.status) } : {}),
          ...(row.wamid ? { wamid: String(row.wamid) } : {}),
        },
      });
      if (match) matches.push(match);
    }
  }

  return snapshotFromMatches(matches, channel || String(input.channel ?? ''), resolvedAt);
}

export async function getOrResolveAttribution(
  crmDb: any,
  apflowDb: any,
  leadId: string,
  opts: { force?: boolean } = {},
): Promise<LeadAttribution> {
  const existing = await getLeadAttribution(crmDb, leadId);
  if (existing && !opts.force) return existing;
  if (!crmDb || !leadId) return existing ?? emptyAttribution();
  const tag = await getDmLeadOrigin(crmDb, leadId);
  if (!tag || tag.origin !== 'ap_flow' || !tag.apflowLeadId) return existing ?? emptyAttribution();
  if (!apflowDb) return existing ?? emptyAttribution();
  const facts = await getCoreLeadFacts(crmDb, leadId);
  if (!facts) return existing ?? emptyAttribution();
  const attribution = await resolveApflowAttribution(apflowDb, {
    apflowLeadId: tag.apflowLeadId,
    phone: facts.contactPhone,
    email: facts.contactEmail,
    channel: facts.sourceName,
    occurredAt: facts.occurredAt || facts.createdAt,
  });
  await saveLeadAttribution(crmDb, leadId, attribution);
  return attribution;
}

/** DM dashboard attribution lookup; null when the lead is not a digital lead. */
export async function getDigitalLeadAttribution(
  crmDb: any,
  apflowDb: any,
  leadId: string,
  opts: { force?: boolean } = {},
): Promise<LeadAttribution | null> {
  const tag = await getDmLeadOrigin(crmDb, leadId);
  if (!tag) return null;
  return getOrResolveAttribution(crmDb, apflowDb, leadId, opts);
}

/** Quick Capture attribution lookup; null when the capture row does not exist. */
export async function getCaptureLeadAttribution(
  crmDb: any,
  apflowDb: any,
  leadId: string,
  opts: { force?: boolean } = {},
): Promise<LeadAttribution | null> {
  const facts = await getCoreLeadFacts(crmDb, leadId);
  if (!facts) return null;
  return getOrResolveAttribution(crmDb, apflowDb, leadId, opts);
}

/** Best-effort resolution right after ap_flow creates a capture lead. */
export async function resolveAndSaveApflowAttribution(
  env: Record<string, unknown>,
  crmDb: any,
  leadId: string,
): Promise<LeadAttribution | null> {
  const apflowDb = (env as any)?.APFLOW_DB;
  if (!apflowDb) return null;
  try {
    return await getOrResolveAttribution(crmDb, apflowDb, leadId, { force: true });
  } catch {
    return null;
  }
}

export async function backfillApflowAttribution(
  crmDb: any,
  apflowDb: any,
): Promise<{ total: number; resolved: number }> {
  const ids = await listApflowLeadIds(crmDb);
  let resolved = 0;
  for (const id of ids) {
    const attr = await getOrResolveAttribution(crmDb, apflowDb, id, { force: true });
    if (attr) resolved += 1;
  }
  return { total: ids.length, resolved };
}
