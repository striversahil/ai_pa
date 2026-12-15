import { randomUUID } from "node:crypto";
import { one, q } from "./db";
import { previewText } from "./inbox-utils";
import type {
  ConversationMode,
  ConversationRecord,
  InboxCounts,
  InboxFilter,
  MessageRecord,
  MessageStatus,
} from "./types";

const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

const CONVERSATION_SELECT = `
  SELECT c.*,
    (c.service_window_expires_at IS NOT NULL AND c.service_window_expires_at > ${NOW_SQL}) AS window_open,
    EXISTS (SELECT 1 FROM suppressions s WHERE s.phone = c.phone) AS opted_out
  FROM conversations c
`;

const STATUS_RANK: Record<string, number> = {
  PENDING: 0,
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
};

export async function listConversations(filter: InboxFilter = "all", search = ""): Promise<ConversationRecord[]> {
  const params: unknown[] = [];
  const clauses: string[] = [];
  if (filter === "unread") clauses.push("c.unread_count > 0");
  if (filter === "open") {
    clauses.push("c.service_window_expires_at IS NOT NULL AND c.service_window_expires_at > " + NOW_SQL);
  }
  if (filter === "needs_template") {
    clauses.push(
      "(c.service_window_expires_at IS NULL OR c.service_window_expires_at <= " +
        NOW_SQL +
        ") AND NOT EXISTS (SELECT 1 FROM suppressions sx WHERE sx.phone = c.phone)"
    );
  }
  const term = search.trim();
  if (term) {
    params.push("%" + term.toLowerCase() + "%");
    clauses.push("(LOWER(COALESCE(c.name, '')) LIKE $" + params.length + " OR LOWER(c.phone) LIKE $" + params.length + ")");
  }
  const where = clauses.length > 0 ? " WHERE " + clauses.join(" AND ") : "";
  const result = await q<ConversationRecord>(
    CONVERSATION_SELECT + where + " ORDER BY c.last_message_at DESC NULLS LAST, c.created_at DESC LIMIT 100",
    params
  );
  return result.rows;
}

export async function getConversation(id: string): Promise<ConversationRecord | null> {
  return one<ConversationRecord>(CONVERSATION_SELECT + " WHERE c.id = $1", [id]);
}

export async function getConversationByPhone(phone: string): Promise<ConversationRecord | null> {
  return one<ConversationRecord>(CONVERSATION_SELECT + " WHERE c.phone = $1", [phone]);
}

export async function getInboxCounts(): Promise<InboxCounts> {
  const row = await one<{ total: number; unread: number; open_count: number; needs_template: number }>(
    `SELECT COUNT(*) AS total,
       COALESCE(SUM(CASE WHEN unread_count > 0 THEN 1 ELSE 0 END),0) AS unread,
       COALESCE(SUM(CASE WHEN service_window_expires_at IS NOT NULL AND service_window_expires_at > ${NOW_SQL} THEN 1 ELSE 0 END),0) AS open_count,
       COALESCE(SUM(CASE WHEN (service_window_expires_at IS NULL OR service_window_expires_at <= ${NOW_SQL}) AND NOT EXISTS (SELECT 1 FROM suppressions s WHERE s.phone = conversations.phone) THEN 1 ELSE 0 END),0) AS needs_template
     FROM conversations`
  );
  return {
    all: Number(row?.total || 0),
    unread: Number(row?.unread || 0),
    open: Number(row?.open_count || 0),
    needs_template: Number(row?.needs_template || 0),
  };
}

export async function ensureConversationForPhone(phone: string, profileName?: string | null): Promise<ConversationRecord> {
  const name = profileName?.trim() || null;
  await q(
    "INSERT OR IGNORE INTO conversations (id, phone, name, profile_name, created_at, updated_at) VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
    [randomUUID(), phone, name || phone, name]
  );
  let conversation = await getConversationByPhone(phone);
  if (!conversation) throw new Error("Could not create conversation.");
  if (name && conversation.profile_name !== name) {
    await q(
      "UPDATE conversations SET name = $2, profile_name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [conversation.id, name]
    );
    conversation = (await getConversation(conversation.id)) as ConversationRecord;
  }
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
      await q("UPDATE conversations SET name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [existing.id, clean]);
      return { conversation: (await getConversation(existing.id)) as ConversationRecord, created: false };
    }
    return { conversation: existing, created: false };
  }
  return { conversation: await ensureConversationForPhone(phone, name), created: true };
}

export async function renameConversation(id: string, name: string): Promise<ConversationRecord | null> {
  await q("UPDATE conversations SET name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id, name]);
  return getConversation(id);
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
      `SELECT * FROM (
         SELECT * FROM messages
         WHERE conversation_id = $1 AND created_at < $2
         ORDER BY created_at DESC
         LIMIT $3
       ) recent ORDER BY created_at ASC`,
      [conversationId, before, limit]
    );
    return result.rows;
  }
  const result = await q<MessageRecord>(
    `SELECT * FROM (
       SELECT * FROM messages
       WHERE conversation_id = $1
       ORDER BY created_at DESC
       LIMIT $2
     ) recent ORDER BY created_at ASC`,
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
}): Promise<{ conversation: ConversationRecord; message: MessageRecord } | null> {
  const conversation = await ensureConversationForPhone(args.phone, args.profileName);
  const timestamp = args.timestamp && !Number.isNaN(args.timestamp.getTime()) ? args.timestamp : new Date();
  const iso = timestamp.toISOString();
  const windowExpires = new Date(timestamp.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const inserted = await q<MessageRecord>(
    `INSERT OR IGNORE INTO messages
      (id, conversation_id, direction, type, body, wamid, status, media_id, media_mime, raw, created_at, updated_at)
     VALUES ($1,$2,'INBOUND',$3,$4,$5,'RECEIVED',$6,$7,$8,$9,$9)
     RETURNING *`,
    [
      randomUUID(),
      conversation.id,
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

  const updated = (await getConversation(conversation.id)) as ConversationRecord;
  return { conversation: updated, message };
}

export async function recordOutboundMessage(args: {
  conversationId: string;
  type: string;
  body: string;
  templateId?: string | null;
  wamid?: string | null;
  status?: MessageStatus;
}): Promise<MessageRecord> {
  const status = args.status || "SENT";
  const inserted = await q<MessageRecord>(
    `INSERT INTO messages
      (id, conversation_id, direction, type, body, template_id, wamid, status, created_at, updated_at)
     VALUES ($1,$2,'OUTBOUND',$3,$4,$5,$6,$7,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
     RETURNING *`,
    [randomUUID(), args.conversationId, args.type, args.body, args.templateId || null, args.wamid || null, status]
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
  return inserted.rows[0];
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
    return;
  }

  const nextRank = STATUS_RANK[status];
  const currentRank = STATUS_RANK[message.status] ?? -1;
  if (nextRank === undefined || nextRank <= currentRank) return;

  await q("UPDATE messages SET status = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [message.id, status]);
}
