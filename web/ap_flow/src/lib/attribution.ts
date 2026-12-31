// attribution.ts — explicit campaign attribution for ap_flow leads and inbox.
// WhatsApp campaign sends write a real outbound message with campaign_id; the
// reply is linked by reply-context wamid or the latest campaign message in the
// same conversation before the reply. Meta Ads responses and email campaign
// recipients are linked explicitly as well. No phone/time heuristics.
import { execute, one } from "./db";
import type { LeadAttributionRecord } from "./types";

export interface AttributionInput {
  leadId: string;
  conversationId?: string | null;
  attribution: LeadAttributionRecord;
  messageId?: string | null;
  wamid?: string | null;
  overwrite?: boolean;
}

function clean(value: unknown, max = 300): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function normaliseAttribution(raw: Partial<LeadAttributionRecord>): LeadAttributionRecord {
  const kind = raw.kind === "whatsapp" || raw.kind === "meta" || raw.kind === "email" ? raw.kind : "none";
  return {
    kind,
    channelLabel: clean(raw.channelLabel, 60) || (kind === "whatsapp" ? "WhatsApp" : kind === "meta" ? "Meta Ads" : kind === "email" ? "Email" : ""),
    campaignId: clean(raw.campaignId, 160) || null,
    campaignName: clean(raw.campaignName, 240),
    adId: clean(raw.adId, 160) || null,
    adName: clean(raw.adName, 240),
    templateId: clean(raw.templateId, 160) || null,
    templateName: clean(raw.templateName, 240),
    subject: clean(raw.subject, 300),
    sentAt: clean(raw.sentAt, 60) || null,
    matchedBy: clean(raw.matchedBy, 80),
    messageId: clean(raw.messageId, 160) || null,
    wamid: clean(raw.wamid, 300) || null,
    conversationId: clean(raw.conversationId, 160) || null,
    details: raw.details && typeof raw.details === "object" ? raw.details : {},
  };
}

function rowToAttribution(row: Record<string, unknown> | null): LeadAttributionRecord | null {
  if (!row) return null;
  const kind = String(row.kind ?? "none");
  if (kind === "none" || !kind) return null;
  return normaliseAttribution({
    kind: kind as LeadAttributionRecord["kind"],
    channelLabel: String(row.channel_label ?? ""),
    campaignId: row.campaign_id ? String(row.campaign_id) : null,
    campaignName: String(row.campaign_name ?? ""),
    adId: row.ad_id ? String(row.ad_id) : null,
    adName: String(row.ad_name ?? ""),
    templateId: row.template_id ? String(row.template_id) : null,
    templateName: String(row.template_name ?? ""),
    subject: String(row.subject ?? ""),
    sentAt: row.sent_at ? String(row.sent_at) : null,
    matchedBy: String(row.matched_by ?? ""),
    messageId: row.message_id ? String(row.message_id) : null,
    wamid: row.wamid ? String(row.wamid) : null,
    conversationId: row.conversation_id ? String(row.conversation_id) : null,
    details: row.payload && typeof row.payload === "object" ? (row.payload as Record<string, unknown>) : {},
  });
}

export async function getLeadAttribution(leadId: string | null | undefined): Promise<LeadAttributionRecord | null> {
  if (!leadId) return null;
  const row = await one<Record<string, unknown>>("SELECT * FROM lead_attributions WHERE lead_id = $1", [leadId]);
  return rowToAttribution(row);
}

export async function saveLeadAttribution(input: AttributionInput): Promise<LeadAttributionRecord | null> {
  const attribution = normaliseAttribution(input.attribution);
  if (!input.leadId || attribution.kind === "none") return null;
  const existing = await getLeadAttribution(input.leadId);
  if (existing && !input.overwrite) return existing;
  const now = new Date().toISOString();
  const conversationId = input.conversationId || attribution.conversationId || null;
  await execute(
    `INSERT INTO lead_attributions
       (lead_id, kind, channel_label, campaign_id, campaign_name, ad_id, ad_name,
        template_id, template_name, subject, sent_at, matched_by, message_id, wamid,
        conversation_id, payload, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17)
     ON CONFLICT (lead_id) DO UPDATE SET
       kind = excluded.kind,
       channel_label = excluded.channel_label,
       campaign_id = excluded.campaign_id,
       campaign_name = excluded.campaign_name,
       ad_id = excluded.ad_id,
       ad_name = excluded.ad_name,
       template_id = excluded.template_id,
       template_name = excluded.template_name,
       subject = excluded.subject,
       sent_at = excluded.sent_at,
       matched_by = excluded.matched_by,
       message_id = excluded.message_id,
       wamid = excluded.wamid,
       conversation_id = excluded.conversation_id,
       payload = excluded.payload,
       updated_at = excluded.updated_at`,
    [
      input.leadId,
      attribution.kind,
      attribution.channelLabel,
      attribution.campaignId,
      attribution.campaignName,
      attribution.adId,
      attribution.adName,
      attribution.templateId,
      attribution.templateName,
      attribution.subject,
      attribution.sentAt,
      attribution.matchedBy,
      input.messageId || attribution.messageId,
      input.wamid || attribution.wamid,
      conversationId,
      attribution.details || {},
      now,
    ]
  );
  return { ...attribution, conversationId };
}

interface CampaignMessageRow {
  message_id: string;
  wamid: string | null;
  campaign_id: string;
  created_at: string;
  template_id: string | null;
  campaign_name: string | null;
  template_name: string | null;
}

async function campaignAttributionFromMessage(
  conversationId: string,
  messageId?: string | null,
  wamid?: string | null,
  matchedBy = "campaign_message"
): Promise<LeadAttributionRecord | null> {
  let row: CampaignMessageRow | null = null;
  if (wamid) {
    row = await one<CampaignMessageRow>(
      `SELECT m.id AS message_id, m.wamid, m.campaign_id, m.created_at, m.template_id,
              c.name AS campaign_name, t.name AS template_name
         FROM messages m
         LEFT JOIN campaigns c ON c.id = m.campaign_id
         LEFT JOIN templates t ON t.id = m.template_id
        WHERE m.conversation_id = $1 AND m.wamid = $2 AND m.campaign_id IS NOT NULL
        ORDER BY m.created_at DESC LIMIT 1`,
      [conversationId, wamid]
    );
  }
  if (!row && messageId) {
    row = await one<CampaignMessageRow>(
      `SELECT m.id AS message_id, m.wamid, m.campaign_id, m.created_at, m.template_id,
              c.name AS campaign_name, t.name AS template_name
         FROM messages m
         LEFT JOIN campaigns c ON c.id = m.campaign_id
         LEFT JOIN templates t ON t.id = m.template_id
        WHERE m.conversation_id = $1 AND m.id = $2 AND m.campaign_id IS NOT NULL
        LIMIT 1`,
      [conversationId, messageId]
    );
  }
  if (!row) return null;
  return normaliseAttribution({
    kind: "whatsapp",
    channelLabel: "WhatsApp",
    campaignId: row.campaign_id,
    campaignName: row.campaign_name || "",
    templateId: row.template_id,
    templateName: row.template_name || "",
    sentAt: row.created_at,
    matchedBy,
    messageId: row.message_id,
    wamid: row.wamid,
    conversationId,
  });
}

export async function latestCampaignAttribution(
  conversationId: string,
  beforeIso?: string | null
): Promise<LeadAttributionRecord | null> {
  if (!conversationId) return null;
  const before = beforeIso || null;
  const row = await one<CampaignMessageRow>(
    before
      ? `SELECT m.id AS message_id, m.wamid, m.campaign_id, m.created_at, m.template_id,
                c.name AS campaign_name, t.name AS template_name
           FROM messages m
           LEFT JOIN campaigns c ON c.id = m.campaign_id
           LEFT JOIN templates t ON t.id = m.template_id
          WHERE m.conversation_id = $1 AND m.campaign_id IS NOT NULL
            AND m.direction = 'OUTBOUND' AND datetime(m.created_at) <= datetime($2)
          ORDER BY m.created_at DESC LIMIT 1`
      : `SELECT m.id AS message_id, m.wamid, m.campaign_id, m.created_at, m.template_id,
                c.name AS campaign_name, t.name AS template_name
           FROM messages m
           LEFT JOIN campaigns c ON c.id = m.campaign_id
           LEFT JOIN templates t ON t.id = m.template_id
          WHERE m.conversation_id = $1 AND m.campaign_id IS NOT NULL
            AND m.direction = 'OUTBOUND'
          ORDER BY m.created_at DESC LIMIT 1`,
    before ? [conversationId, before] : [conversationId]
  );
  if (!row) return null;
  return normaliseAttribution({
    kind: "whatsapp",
    channelLabel: "WhatsApp",
    campaignId: row.campaign_id,
    campaignName: row.campaign_name || "",
    templateId: row.template_id,
    templateName: row.template_name || "",
    sentAt: row.created_at,
    matchedBy: "latest_campaign_in_conversation",
    messageId: row.message_id,
    wamid: row.wamid,
    conversationId,
  });
}

async function metaAttributionForConversation(conversationId: string): Promise<LeadAttributionRecord | null> {
  if (!conversationId) return null;
  const row = await one<Record<string, unknown>>(
    `SELECT r.type, r.campaign_meta_id, r.ad_meta_id, r.ctwa_clid, r.headline, r.created_at,
            COALESCE(NULLIF(r.campaign_name, ''), c.name, '') AS campaign_name,
            COALESCE(NULLIF(r.ad_name, ''), a.name, '') AS ad_name
       FROM meta_ad_responses r
       LEFT JOIN meta_ads_campaigns c ON c.meta_id = r.campaign_meta_id
       LEFT JOIN meta_ads_ads a ON a.meta_id = r.ad_meta_id
      WHERE r.conversation_id = $1
      ORDER BY r.created_at DESC LIMIT 1`,
    [conversationId]
  );
  if (!row) return null;
  const type = String(row.type ?? "").toUpperCase();
  const matchedBy = type === "CTWA" ? "ctwa_referral"
    : type === "LEAD_AD" ? "meta_lead_form"
    : type === "LANDING_FORM" ? "landing_form" : "meta_ad";
  return normaliseAttribution({
    kind: "meta",
    channelLabel: "Meta Ads",
    campaignId: row.campaign_meta_id ? String(row.campaign_meta_id) : null,
    campaignName: String(row.campaign_name ?? ""),
    adId: row.ad_meta_id ? String(row.ad_meta_id) : null,
    adName: String(row.ad_name ?? ""),
    sentAt: row.created_at ? String(row.created_at) : null,
    matchedBy,
    conversationId,
    details: {
      ...(row.ctwa_clid ? { ctwa_clid: String(row.ctwa_clid) } : {}),
      ...(row.headline ? { headline: String(row.headline) } : {}),
    },
  });
}

/** Resolve the explicit acquisition campaign for an inbound message. */
export async function resolveInboundAttribution(args: {
  conversationId: string;
  raw?: unknown;
  occurredAt?: string | null;
}): Promise<LeadAttributionRecord | null> {
  const raw = args.raw && typeof args.raw === "object" ? (args.raw as Record<string, unknown>) : {};
  const context = raw.context && typeof raw.context === "object" ? (raw.context as Record<string, unknown>) : null;
  const contextId = context?.id ? String(context.id) : "";
  if (contextId) {
    const exact = await campaignAttributionFromMessage(args.conversationId, null, contextId, "campaign_reply_context");
    if (exact) return exact;
  }
  const referral = raw.referral && typeof raw.referral === "object";
  const meta = await metaAttributionForConversation(args.conversationId);
  if (referral && meta) return meta;
  const latest = await latestCampaignAttribution(args.conversationId, args.occurredAt || null);
  if (latest) return latest;
  return meta;
}

export async function linkMetaResponseToLead(
  conversationId: string,
  leadId: string | null,
  contactId: string | null
): Promise<void> {
  if (!conversationId) return;
  await execute(
    `UPDATE meta_ad_responses
        SET lead_id = COALESCE(lead_id, $2), contact_id = COALESCE(contact_id, $3)
      WHERE conversation_id = $1`,
    [conversationId, leadId, contactId]
  );
}

export async function recordEmailCampaignAttribution(args: {
  leadId: string;
  contactId?: string | null;
  campaignId: string;
  campaignName: string;
  subject: string;
  sentAt?: string | null;
  messageId?: string | null;
}): Promise<void> {
  if (!args.leadId) return;
  const existing = await getLeadAttribution(args.leadId);
  if (existing) return;
  await saveLeadAttribution({
    leadId: args.leadId,
    conversationId: null,
    attribution: {
      kind: "email",
      channelLabel: "Email",
      campaignId: args.campaignId,
      campaignName: args.campaignName,
      adId: null,
      adName: "",
      templateId: null,
      templateName: "",
      subject: args.subject,
      sentAt: args.sentAt || new Date().toISOString(),
      matchedBy: "email_campaign_recipient",
      messageId: args.messageId || null,
      wamid: null,
      conversationId: null,
      details: args.contactId ? { contact_id: args.contactId } : {},
    },
  });
}

export function attributionForMetaLead(args: {
  campaignMetaId?: string | null;
  campaignName?: string | null;
  adMetaId?: string | null;
  adName?: string | null;
  headline?: string | null;
  createdAt?: string | null;
}): LeadAttributionRecord {
  return normaliseAttribution({
    kind: "meta",
    channelLabel: "Meta Ads",
    campaignId: args.campaignMetaId || null,
    campaignName: args.campaignName || "",
    adId: args.adMetaId || null,
    adName: args.adName || "",
    sentAt: args.createdAt || new Date().toISOString(),
    matchedBy: "meta_lead_form",
    details: args.headline ? { headline: args.headline } : {},
  });
}


