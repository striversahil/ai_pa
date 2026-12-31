import { randomUUID } from "node:crypto";
import { one, q } from "./db";
import { previewText } from "./inbox-utils";
import { leadEventSummary } from "./lead-utils";
import { ensureWhatsAppContact, renameContact, updateContactFields } from "./contacts";
import { createLeadEvent, ensureLeadForConversation } from "./leads";
import { emitWebhookEvent } from "./webhook-events";
import {
  getLeadAttribution,
  linkMetaResponseToLead,
  resolveInboundAttribution,
  saveLeadAttribution,
} from "./attribution";
import type {
  ConversationMode,
  ConversationRecord,
  InboxCounts,
  InboxFilter,
  InboxQuery,
  Channel,
  LeadAttributionRecord,
  MessageRecord,
  MessageStatus,
} from "./types";

const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

const OPEN_SQL = `((c.channel = 'WHATSAPP' AND c.service_window_expires_at IS NOT NULL AND c.service_window_expires_at > ${NOW_SQL})
  OR (c.channel != 'WHATSAPP' AND COALESCE(l.status, 'NEW') NOT IN ('WON', 'LOST', 'SPAM')))`;

const NEEDS_TEMPLATE_SQL = `(c.channel = 'WHATSAPP'
  AND (c.service_window_expires_at IS NULL OR c.service_window_expires_at <= ${NOW_SQL})
  AND NOT EXISTS (SELECT 1 FROM suppressions sx WHERE sx.phone = c.phone))`;

const CONVERSATION_SELECT = `
  SELECT c.*,
    (c.service_window_expires_at IS NOT NULL AND c.service_window_expires_at > ${NOW_SQL}) AS window_open,
    (c.channel = 'WHATSAPP' AND EXISTS (SELECT 1 FROM suppressions s WHERE s.phone = c.phone)) AS opted_out,
    ct.company AS contact_company,
    ct.email AS contact_email,
    ct.phone AS contact_phone,
    l.status AS lead_status,
    l.priority AS lead_priority,
    l.assignee AS lead_assignee,
    l.title AS lead_title,
    ls.id AS source_id,
    ls.name AS source_name,
    ls.channel AS source_channel,
    u.name AS assignee_name
  FROM conversations c
  LEFT JOIN contacts ct ON ct.id = c.contact_id
  LEFT JOIN leads l ON l.id = c.lead_id
  LEFT JOIN lead_sources ls ON ls.id = l.source_id
  LEFT JOIN users u ON u.id = l.assignee
`;

const STATUS_RANK: Record<string, number> = {
  PENDING: 0,
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
};

export async function listConversations(query: InboxQuery = {}): Promise<ConversationRecord[]> {
  const filter: InboxFilter = query.filter || "all";
  const params: unknown[] = [];
  const clauses: string[] = [];
  if (filter === "unread") clauses.push("c.unread_count > 0");
  if (filter === "open") clauses.push(OPEN_SQL);
  if (filter === "needs_template") clauses.push(NEEDS_TEMPLATE_SQL);
  if (query.channel && query.channel !== "all") {
    params.push(query.channel);
    clauses.push("c.channel = $" + params.length);
  }
  if (query.status && query.status !== "all") {
    params.push(query.status);
    clauses.push("COALESCE(l.status, 'NEW') = $" + params.length);
  }
  if (query.source && query.source !== "all") {
    params.push(query.source);
    clauses.push("ls.id = $" + params.length);
  }
  if (query.assignee === "unassigned") {
    clauses.push("(l.assignee IS NULL OR l.assignee = '')");
  } else if (query.assignee && query.assignee !== "all") {
    params.push(query.assignee);
    clauses.push("l.assignee = $" + params.length);
  }
  const term = (query.search || "").trim().toLowerCase();
  if (term) {
    params.push("%" + term + "%");
    const n = params.length;
    clauses.push(
      `(LOWER(COALESCE(c.name, '')) LIKE $${n} OR LOWER(c.phone) LIKE $${n}
        OR LOWER(COALESCE(ct.company, '')) LIKE $${n} OR LOWER(COALESCE(ct.email, '')) LIKE $${n}
        OR LOWER(COALESCE(ct.phone, '')) LIKE $${n} OR LOWER(COALESCE(ls.name, '')) LIKE $${n}
        OR LOWER(COALESCE(l.title, '')) LIKE $${n})`
    );
  }
  const where = clauses.length > 0 ? " WHERE " + clauses.join(" AND ") : "";
  const limit = Math.max(1, Math.min(100, query.limit || 100));
  params.push(limit);
  const limitIndex = params.length;
  const offset = Math.max(0, Math.round(query.offset || 0));
  params.push(offset);
  const offsetIndex = params.length;
  const result = await q<ConversationRecord>(
    CONVERSATION_SELECT +
      where +
      " ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.created_at DESC LIMIT $" +
      limitIndex +
      " OFFSET $" +
      offsetIndex,
    params
  );
  return result.rows;
}

export async function getConversation(id: string): Promise<ConversationRecord | null> {
  const conversation = await one<ConversationRecord>(CONVERSATION_SELECT + " WHERE c.id = $1", [id]);
  if (conversation?.lead_id) conversation.attribution = await getLeadAttribution(conversation.lead_id);
  return conversation;
}

export async function getConversationByPhone(phone: string): Promise<ConversationRecord | null> {
  return one<ConversationRecord>(CONVERSATION_SELECT + " WHERE c.phone = $1 AND c.channel = 'WHATSAPP'", [phone]);
}

export async function getInboxCounts(): Promise<InboxCounts> {
  const row = await one<{ total: number; unread: number; open_count: number; needs_template: number }>(
    `SELECT COUNT(*) AS total,
       COALESCE(SUM(CASE WHEN c.unread_count > 0 THEN 1 ELSE 0 END), 0) AS unread,
       COALESCE(SUM(CASE WHEN ${OPEN_SQL} THEN 1 ELSE 0 END), 0) AS open_count,
       COALESCE(SUM(CASE WHEN ${NEEDS_TEMPLATE_SQL} THEN 1 ELSE 0 END), 0) AS needs_template
     FROM conversations c
     LEFT JOIN leads l ON l.id = c.lead_id`
  );
  return {
    all: Number(row?.total || 0),
    unread: Number(row?.unread || 0),
    open: Number(row?.open_count || 0),
    needs_template: Number(row?.needs_template || 0),
  };
}

export async function ensureConversationForPhone(
  phone: string,
  profileName?: string | null,
  opts: { createLead?: boolean } = {}
): Promise<ConversationRecord> {
  const name = profileName?.trim() || null;
  const contact = await ensureWhatsAppContact(phone, name);
  const threadKey = "WHATSAPP:" + phone;
  await q(
    `INSERT OR IGNORE INTO conversations
       (id, phone, channel, thread_key, contact_id, name, profile_name, created_at, updated_at)
     VALUES ($1,$2,'WHATSAPP',$3,$4,$5,$6,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
    [randomUUID(), phone, threadKey, contact.id, name || contact.name || phone, name]
  );
  let conversation = await getConversationByPhone(phone);
  if (!conversation) throw new Error("Could not create conversation.");

  if (!conversation.contact_id) {
    await q("UPDATE conversations SET contact_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [
      conversation.id,
      contact.id,
    ]);
  }
  if (name && conversation.profile_name !== name) {
    await q(
      "UPDATE conversations SET name = $2, profile_name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [conversation.id, name]
    );
    await updateContactFields(contact.id, { name });
  }
  if (!conversation.lead_id && opts.createLead !== false) {
    await ensureLeadForConversation({
      conversationId: conversation.id,
      contactId: conversation.contact_id || contact.id,
      channel: "WHATSAPP",
      title: conversation.name || phone,
    });
  }
  conversation = (await getConversation(conversation.id)) as ConversationRecord;
  return conversation;
}

export async function openConversationForPhone(
  phone: string,
  name?: string | null
): Promise<{ conversation: ConversationRecord; created: boolean }> {
  const existing = await getConversationByPhone(phone);
  if (existing) {
    const clean = name?.trim() || "";
    if (clean && existing.name === existing.phone) {
      await q("UPDATE conversations SET name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [
        existing.id,
        clean,
      ]);
      if (existing.contact_id) await renameContact(existing.contact_id, clean);
      return { conversation: (await getConversation(existing.id)) as ConversationRecord, created: false };
    }
    return { conversation: existing, created: false };
  }
  return { conversation: await ensureConversationForPhone(phone, name), created: true };
}

export async function renameConversation(id: string, name: string): Promise<ConversationRecord | null> {
  await q("UPDATE conversations SET name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id, name]);
  const conversation = await getConversation(id);
  if (conversation?.contact_id) await renameContact(conversation.contact_id, name);
  return conversation;
}

export async function getLastWebhookAt(): Promise<string | null> {
  const row = await one<{ last_at: string | null }>("SELECT MAX(created_at) AS last_at FROM webhook_events");
  return row?.last_at || null;
}

export async function getMessage(id: string, conversationId: string): Promise<MessageRecord | null> {
  return one<MessageRecord>("SELECT * FROM messages WHERE id = $1 AND conversation_id = $2", [id, conversationId]);
}

export async function listMessages(conversationId: string, before?: string | null, limit = 100): Promise<MessageRecord[]> {
  if (before) {
    const result = await q<MessageRecord>(
      `SELECT recent.*, c.name AS campaign_name, t.name AS template_name
         FROM (
           SELECT * FROM messages
           WHERE conversation_id = $1 AND created_at < $2
           ORDER BY created_at DESC
           LIMIT $3
         ) recent
         LEFT JOIN campaigns c ON c.id = recent.campaign_id
         LEFT JOIN templates t ON t.id = recent.template_id
        ORDER BY recent.created_at ASC`,
      [conversationId, before, limit]
    );
    return result.rows;
  }
  const result = await q<MessageRecord>(
    `SELECT recent.*, c.name AS campaign_name, t.name AS template_name
       FROM (
         SELECT * FROM messages
         WHERE conversation_id = $1
         ORDER BY created_at DESC
         LIMIT $2
       ) recent
       LEFT JOIN campaigns c ON c.id = recent.campaign_id
       LEFT JOIN templates t ON t.id = recent.template_id
      ORDER BY recent.created_at ASC`,
    [conversationId, limit]
  );
  return result.rows;
}

export async function recordInboundMessage(args: {
  phone: string;
  profileName?: string | null;
  wamid: string;
  type: string;
  body: string;
  mediaId?: string | null;
  mediaMime?: string | null;
  timestamp?: Date;
  raw?: unknown;
}): Promise<{ conversation: ConversationRecord; message: MessageRecord; attribution?: LeadAttributionRecord | null } | null> {
  const conversation = await ensureConversationForPhone(args.phone, args.profileName, { createLead: false });
  const timestamp = args.timestamp && !Number.isNaN(args.timestamp.getTime()) ? args.timestamp : new Date();
  const iso = timestamp.toISOString();
  const windowExpires = new Date(timestamp.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const inserted = await q<MessageRecord>(
    `INSERT OR IGNORE INTO messages
      (id, conversation_id, channel, direction, type, body, wamid, status, media_id, media_mime, raw, created_at, updated_at)
     VALUES ($1,$2,$3,'INBOUND',$4,$5,$6,'RECEIVED',$7,$8,$9,$10,$10)
     RETURNING *`,
    [
      randomUUID(),
      conversation.id,
      conversation.channel || "WHATSAPP",
      args.type,
      args.body,
      args.wamid,
      args.mediaId || null,
      args.mediaMime || null,
      JSON.stringify(args.raw ?? {}),
      iso,
    ]
  );
  const message = inserted.rows[0];
  if (!message) return null;

  const attribution = await resolveInboundAttribution({
    conversationId: conversation.id,
    raw: args.raw,
    occurredAt: iso,
  });
  if (attribution) {
    attribution.messageId = attribution.messageId || message.id;
    attribution.wamid = attribution.wamid || args.wamid;
  }

  await q(
    `UPDATE conversations SET
       name = COALESCE(NULLIF($2, ''), name),
       profile_name = COALESCE(NULLIF($2, ''), profile_name),
       last_message_at = CASE WHEN last_message_at IS NULL OR datetime(last_message_at) <= datetime($3) THEN $3 ELSE last_message_at END,
       last_message_preview = CASE WHEN last_message_at IS NULL OR datetime(last_message_at) <= datetime($3) THEN $4 ELSE last_message_preview END,
       last_message_direction = CASE WHEN last_message_at IS NULL OR datetime(last_message_at) <= datetime($3) THEN 'INBOUND' ELSE last_message_direction END,
       unread_count = unread_count + 1,
       last_inbound_at = CASE WHEN last_inbound_at IS NULL OR datetime(last_inbound_at) < datetime($3) THEN $3 ELSE last_inbound_at END,
       service_window_expires_at = CASE WHEN service_window_expires_at IS NULL OR datetime(service_window_expires_at) < datetime($5) THEN $5 ELSE service_window_expires_at END,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [conversation.id, args.profileName || "", iso, previewText(args.body), windowExpires]
  );

  let leadId = conversation.lead_id || "";
  let contactId = conversation.contact_id || "";
  let createdLead = false;
  if (!leadId) {
    const lead = await ensureLeadForConversation({
      conversationId: conversation.id,
      contactId: contactId,
      channel: "WHATSAPP",
      title: conversation.name || args.phone,
      attribution,
    });
    leadId = lead.id;
    contactId = lead.contact_id;
    createdLead = true;
  }
  if (attribution) {
    await saveLeadAttribution({
      leadId,
      conversationId: conversation.id,
      attribution,
    });
    await linkMetaResponseToLead(conversation.id, leadId, contactId);
    if (attribution.kind === "whatsapp") {
      await createLeadEvent({
        leadId,
        contactId,
        conversationId: conversation.id,
        type: "CAMPAIGN_REPLY",
        channel: "WHATSAPP",
        actor: "campaign",
        summary: `Replied to campaign: ${attribution.campaignName || attribution.campaignId || "Campaign"}`,
        detail: previewText(args.body),
        payload: {
          campaign_id: attribution.campaignId,
          campaign_name: attribution.campaignName,
          template_id: attribution.templateId,
          template_name: attribution.templateName,
          matched_by: attribution.matchedBy,
          message_id: message.id,
        },
        createdAt: iso,
      });
    } else if (attribution.kind === "meta" && createdLead) {
      await createLeadEvent({
        leadId,
        contactId,
        conversationId: conversation.id,
        type: "AD_REFERRAL",
        channel: "META_ADS",
        actor: "meta",
        summary: "Meta Ads: " + (attribution.campaignName || attribution.adName || "Ad referral"),
        detail: attribution.adName || null,
        payload: attribution.details || {},
        createdAt: iso,
      });
    }
  }
  await q(
    `UPDATE leads SET
       last_activity_at = CASE WHEN last_activity_at IS NULL OR datetime(last_activity_at) < datetime($2) THEN $2 ELSE last_activity_at END,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [leadId, iso]
  );

  const updated = (await getConversation(conversation.id)) as ConversationRecord;
  await emitWebhookEvent("message.inbound", {
    conversation: updated,
    message,
    ...(attribution ? { attribution } : {}),
  });
  return { conversation: updated, message, attribution };
}

export async function recordOutboundMessage(args: {
  conversationId: string;
  type: string;
  body: string;
  templateId?: string | null;
  wamid?: string | null;
  status?: MessageStatus;
  channel?: Channel;
}): Promise<MessageRecord> {
  const status = args.status || "SENT";
  const conversation = await one<{ channel: Channel }>("SELECT channel FROM conversations WHERE id = $1", [
    args.conversationId,
  ]);
  const channel = args.channel || conversation?.channel || "WHATSAPP";
  const inserted = await q<MessageRecord>(
    `INSERT INTO messages
      (id, conversation_id, channel, direction, type, body, template_id, wamid, status, created_at, updated_at)
     VALUES ($1,$2,$3,'OUTBOUND',$4,$5,$6,$7,$8,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
     RETURNING *`,
    [
      randomUUID(),
      args.conversationId,
      channel,
      args.type,
      args.body,
      args.templateId || null,
      args.wamid || null,
      status,
    ]
  );
  await q(
    `UPDATE conversations SET
       last_message_at = CURRENT_TIMESTAMP,
       last_message_preview = $2,
       last_message_direction = 'OUTBOUND',
       unread_count = 0,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [args.conversationId, previewText(args.body)]
  );
  const lead = await one<{ id: string; contact_id: string; status: string; channel: Channel | null }>(
    "SELECT id, contact_id, status, channel FROM leads WHERE conversation_id = $1 ORDER BY created_at ASC LIMIT 1",
    [args.conversationId]
  );
  if (lead) {
    await q("UPDATE leads SET last_activity_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [
      lead.id,
    ]);
    if (lead.status === "NEW") {
      await q("UPDATE leads SET status = 'CONTACTED', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [lead.id]);
      await createLeadEvent({
        leadId: lead.id,
        contactId: lead.contact_id,
        conversationId: args.conversationId,
        type: "STATUS_CHANGED",
        channel: lead.channel || channel,
        summary: leadEventSummary("status", "NEW", "CONTACTED"),
        detail: "Triggered by the first outbound reply",
      });
    }
  }
  const message = inserted.rows[0];
  await emitWebhookEvent("message.outbound", { message, conversation_id: args.conversationId }, { channels: [channel] });
  return message;
}

export async function markConversationRead(id: string): Promise<ConversationRecord | null> {
  await q("UPDATE conversations SET unread_count = 0, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id]);
  return getConversation(id);
}

export async function setConversationMode(id: string, mode: ConversationMode): Promise<ConversationRecord | null> {
  await q("UPDATE conversations SET mode = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id, mode]);
  return getConversation(id);
}

export async function isSuppressed(phone: string): Promise<boolean> {
  const row = await one<{ phone: string }>("SELECT phone FROM suppressions WHERE phone = $1", [phone]);
  return Boolean(row);
}

export async function applyMessageStatus(
  wamid: string,
  rawStatus: string,
  errorCode?: string | null,
  errorMessage?: string | null
): Promise<void> {
  const status = String(rawStatus || "").toUpperCase();
  if (!status) return;
  const message = await one<MessageRecord>("SELECT * FROM messages WHERE wamid = $1", [wamid]);
  if (!message) return;

  if (status === "FAILED") {
    await q(
      "UPDATE messages SET status = 'FAILED', error_code = $2, error_message = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [message.id, errorCode || null, errorMessage || null]
    );
    await emitWebhookEvent("message.status_updated", {
      message_id: message.id,
      conversation_id: message.conversation_id,
      wamid,
      status,
      error_code: errorCode || null,
      error_message: errorMessage || null,
    });
    return;
  }

  const nextRank = STATUS_RANK[status];
  const currentRank = STATUS_RANK[message.status] ?? -1;
  if (nextRank === undefined || nextRank <= currentRank) return;

  await q("UPDATE messages SET status = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [message.id, status]);
  await emitWebhookEvent("message.status_updated", {
    message_id: message.id,
    conversation_id: message.conversation_id,
    wamid,
    status,
    error_code: errorCode || null,
    error_message: errorMessage || null,
  });
}
