import { randomUUID } from "node:crypto";
import { one, q } from "./db";
import { findOrCreateContact, linkIdentity } from "./contacts";
import { normalizePhone } from "./phone";
import { createLead, getLead } from "./leads";
import { emitWebhookEvent } from "./webhook-events";
import { resolveLeadSource } from "./lead-sources";
import { isChannel, isLeadPriority, isLeadStatus, leadTitleFallback, normalizeIdentity } from "./lead-utils";
import type { Channel, LeadAttributionRecord, LeadPriority, LeadRecord, LeadStatus } from "./types";

export interface LeadIngestInput {
  channel: Channel | string;
  sourceId?: string | null;
  externalId?: string | null;
  title?: string | null;
  description?: string | null;
  payload?: unknown;
  contact?: {
    name?: string | null;
    phone?: string | null;
    email?: string | null;
    company?: string | null;
  };
  status?: LeadStatus | string;
  priority?: LeadPriority | string;
  assignee?: string | null;
  value?: number | null;
  occurredAt?: string | null;
  actor?: string | null;
  defaultCountry?: string;
  attribution?: LeadAttributionRecord | null;
}

export interface LeadIngestResult {
  lead: LeadRecord;
  created: boolean;
  conversationId: string | null;
}

function isoOrNull(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Generic ingestion shared by every lead source (marketplaces, ads, email,
 * forms). Idempotent on (source, external id) and unifies contacts by phone
 * and email identity, so the same customer from two channels is one contact.
 */
export async function ingestLead(input: LeadIngestInput): Promise<LeadIngestResult> {
  if (!isChannel(input.channel)) throw new Error("Unknown lead channel.");
  const source = await resolveLeadSource(input.channel, input.sourceId);
  const channel: Channel = source.channel || input.channel;
  const externalId = input.externalId?.trim() || null;

  if (externalId) {
    const existing = await one<{ id: string }>(
      "SELECT id FROM leads WHERE source_id = $1 AND external_id = $2",
      [source.id, externalId]
    );
    if (existing) {
      const lead = (await getLead(existing.id)) as LeadRecord;
      return { lead, created: false, conversationId: lead.conversation_id };
    }
  }

  const rawPhone = input.contact?.phone?.trim() || null;
  const phone = rawPhone ? normalizePhone(rawPhone, input.defaultCountry || "IN") || rawPhone : null;
  const email = input.contact?.email?.trim().toLowerCase() || null;
  const name = input.contact?.name?.trim().slice(0, 120) || null;
  const company = input.contact?.company?.trim().slice(0, 160) || null;

  let primaryChannel: Channel = channel;
  let primaryIdentifier = `${channel.toLowerCase()}:${externalId || randomUUID()}`;
  if (phone) {
    primaryChannel = "WHATSAPP";
    primaryIdentifier = phone;
  } else if (email) {
    primaryChannel = "EMAIL";
    primaryIdentifier = email;
  } else if (externalId) {
    primaryIdentifier = `${channel.toLowerCase()}:${externalId}`;
  }
  primaryIdentifier = normalizeIdentity(primaryChannel, primaryIdentifier);

  const { contact } = await findOrCreateContact({
    channel: primaryChannel,
    identifier: primaryIdentifier,
    name,
    phone,
    email,
    company,
  });
  if (phone && primaryChannel !== "WHATSAPP") {
    await linkIdentity(contact.id, "WHATSAPP", phone, name);
  }
  if (email && primaryChannel !== "EMAIL") {
    await linkIdentity(contact.id, "EMAIL", email, name);
  }

  const address = externalId
    ? `${channel.toLowerCase()}:${externalId}`
    : `${channel.toLowerCase()}:${primaryIdentifier}`;
  // Custom lead sources are separate forms even when the same contact submits;
  // keep their conversations/source attribution distinct.
  const threadKey = channel + ":" + (source.provider === "custom" ? source.id + ":" : "") + address;
  const occurredAt = isoOrNull(input.occurredAt);

  const existingThread = await one<{ id: string; lead_id: string | null }>(
    "SELECT id, lead_id FROM conversations WHERE thread_key = $1",
    [threadKey]
  );
  if (existingThread?.lead_id) {
    const lead = await getLead(existingThread.lead_id);
    if (lead) return { lead, created: false, conversationId: existingThread.id };
  }

  let conversationId = existingThread?.id || null;
  if (!conversationId) {
    conversationId = randomUUID();
    const contactName = contact.name || name || phone || email || primaryIdentifier;
    await q(
      `INSERT OR IGNORE INTO conversations
         (id, phone, channel, thread_key, contact_id, name, profile_name,
          last_message_at, last_message_preview, last_message_direction, unread_count, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7, COALESCE($8, CURRENT_TIMESTAMP), $9, 'INBOUND', 1,
               COALESCE($8, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP)`,
      [
        conversationId,
        address,
        channel,
        threadKey,
        contact.id,
        contactName,
        name || null,
        occurredAt,
        (input.title || input.description || "New lead").trim().slice(0, 200),
      ]
    );
    await emitWebhookEvent("conversation.created", { conversation_id: conversationId, channel, source_id: source.id });
  } else {
    await q(
      `UPDATE conversations
          SET unread_count = unread_count + 1,
              last_message_at = COALESCE($2, last_message_at),
              last_message_preview = $3,
              last_message_direction = 'INBOUND',
              contact_id = COALESCE(contact_id, $4),
              updated_at = CURRENT_TIMESTAMP
        WHERE id = $1`,
      [conversationId, occurredAt, (input.title || input.description || "New lead").trim().slice(0, 200), contact.id]
    );
  }

  const lead = await createLead({
    contactId: contact.id,
    sourceId: source.id,
    conversationId,
    channel,
    externalId,
    title: leadTitleFallback({
      title: input.title,
      description: input.description,
      contactName: name || contact.name,
      identifier: phone || email || externalId || primaryIdentifier,
    }),
    description: input.description?.trim() || null,
    status: isLeadStatus(input.status) ? input.status : "NEW",
    priority: isLeadPriority(input.priority) ? input.priority : "NORMAL",
    assignee: input.assignee || null,
    value: typeof input.value === "number" && Number.isFinite(input.value) ? input.value : null,
    payload: input.payload ?? {},
    lastActivityAt: occurredAt,
    actor: input.actor || null,
    attribution: input.attribution || null,
  });
  if (["INDIAMART", "TRADEINDIA", "ALIBABA", "JUSTDIAL", "OTHER"].includes(source.channel)) {
    await emitWebhookEvent(
      "marketplace.lead_ingested",
      { lead, source_id: source.id, source_name: source.name, channel: source.channel },
      { channels: [source.channel] }
    );
  }
  return { lead, created: true, conversationId };
}
