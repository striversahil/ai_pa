import { randomUUID } from "node:crypto";
import { execute, one, q } from "./db";
import { getContact, listContactIdentities } from "./contacts";
import { isLeadPriority, isLeadStatus, leadEventSummary, mergeTimeline } from "./lead-utils";
import { getLeadSource, resolveLeadSource } from "./lead-sources";
import { emitWebhookEvent } from "./webhook-events";
import { getLeadAttribution, saveLeadAttribution } from "./attribution";
import type {
  Channel,
  LeadAttributionRecord,
  LeadDetail,
  LeadEventRecord,
  LeadPriority,
  LeadRecord,
  LeadStatus,
  LeadTimelineItem,
  MessageRecord,
} from "./types";

const LEAD_SELECT = `
  SELECT l.*,
    ct.name AS contact_name, ct.company AS contact_company,
    ct.email AS contact_email, ct.phone AS contact_phone,
    ls.name AS source_name, ls.channel AS channel,
    u.name AS assignee_name
  FROM leads l
  LEFT JOIN contacts ct ON ct.id = l.contact_id
  LEFT JOIN lead_sources ls ON ls.id = l.source_id
  LEFT JOIN users u ON u.id = l.assignee
`;

export async function getLead(id: string): Promise<LeadRecord | null> {
  return one<LeadRecord>(LEAD_SELECT + " WHERE l.id = $1", [id]);
}

export interface LeadListOptions {
  status?: LeadStatus | "all";
  channel?: Channel | "all";
  assignee?: string | "all" | "unassigned";
  source?: string | "all";
  search?: string;
  limit?: number;
  offset?: number;
}

function leadFilters(options: LeadListOptions): { clauses: string[]; params: unknown[] } {
  const params: unknown[] = [];
  const clauses: string[] = [];
  if (options.status && options.status !== "all") {
    params.push(options.status);
    clauses.push("l.status = $" + params.length);
  }
  if (options.channel && options.channel !== "all") {
    params.push(options.channel);
    clauses.push("ls.channel = $" + params.length);
  }
  if (options.assignee === "unassigned") {
    clauses.push("(l.assignee IS NULL OR l.assignee = '')");
  } else if (options.assignee && options.assignee !== "all") {
    params.push(options.assignee);
    clauses.push("l.assignee = $" + params.length);
  }
  if (options.source && options.source !== "all") {
    params.push(options.source);
    clauses.push("l.source_id = $" + params.length);
  }
  const term = options.search?.trim().toLowerCase();
  if (term) {
    params.push("%" + term + "%");
    const n = params.length;
    clauses.push(
      `(LOWER(COALESCE(l.title,'')) LIKE $${n} OR LOWER(COALESCE(ct.name,'')) LIKE $${n}
        OR LOWER(COALESCE(ct.company,'')) LIKE $${n} OR LOWER(COALESCE(ct.email,'')) LIKE $${n}
        OR LOWER(COALESCE(ct.phone,'')) LIKE $${n} OR LOWER(COALESCE(ls.name,'')) LIKE $${n})`
    );
  }
  return { clauses, params };
}

export async function listLeads(options: LeadListOptions = {}): Promise<LeadRecord[]> {
  const { clauses, params } = leadFilters(options);
  const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
  const limit = Math.max(1, Math.min(200, options.limit || 100));
  params.push(limit);
  const limitIndex = params.length;
  params.push(Math.max(0, Math.round(options.offset || 0)));
  const result = await q<LeadRecord>(
    LEAD_SELECT + where + " ORDER BY COALESCE(l.last_activity_at, l.created_at) DESC LIMIT $" + limitIndex + " OFFSET $" + params.length,
    params
  );
  return result.rows;
}

export async function countLeads(options: LeadListOptions = {}): Promise<number> {
  const { clauses, params } = leadFilters(options);
  const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
  const row = await one<{ count: number }>(
    `SELECT COUNT(*) AS count
       FROM leads l
       LEFT JOIN contacts ct ON ct.id = l.contact_id
       LEFT JOIN lead_sources ls ON ls.id = l.source_id` + where,
    params
  );
  return Number(row?.count || 0);
}

export async function createLeadEvent(args: {
  leadId: string;
  contactId?: string | null;
  conversationId?: string | null;
  type: string;
  channel?: Channel | null;
  actor?: string | null;
  summary?: string | null;
  detail?: string | null;
  payload?: unknown;
  createdAt?: string | null;
}): Promise<void> {
  await execute(
    `INSERT INTO lead_events
       (id, lead_id, contact_id, conversation_id, type, channel, actor, summary, detail, payload, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, COALESCE($11, CURRENT_TIMESTAMP))`,
    [
      randomUUID(),
      args.leadId,
      args.contactId || null,
      args.conversationId || null,
      args.type,
      args.channel || null,
      args.actor || null,
      args.summary || null,
      args.detail || null,
      JSON.stringify(args.payload ?? {}),
      args.createdAt || null,
    ]
  );
}

export async function getLeadEvents(leadId: string): Promise<LeadEventRecord[]> {
  const result = await q<LeadEventRecord>(
    `SELECT e.*, u.name AS actor_name
       FROM lead_events e
       LEFT JOIN users u ON u.id = e.actor
      WHERE e.lead_id = $1
      ORDER BY e.created_at DESC
      LIMIT 200`,
    [leadId]
  );
  return result.rows;
}

export async function getLeadTimeline(
  leadId: string,
  conversationId: string | null,
  conversationChannel?: Channel | null
): Promise<LeadTimelineItem[]> {
  const events = await getLeadEvents(leadId);
  let messages: MessageRecord[] = [];
  if (conversationId) {
    const result = await q<MessageRecord>(
      "SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 200",
      [conversationId]
    );
    messages = result.rows;
  }
  const timeline = mergeTimeline(events, messages);
  if (conversationChannel) {
    for (const item of timeline) {
      if (item.kind === "message") item.channel = conversationChannel;
    }
  }
  return timeline;
}

export async function getLeadDetail(id: string): Promise<LeadDetail | null> {
  const lead = await getLead(id);
  if (!lead) return null;
  lead.attribution = await getLeadAttribution(id);
  const [contact, identities] = await Promise.all([
    getContact(lead.contact_id),
    listContactIdentities(lead.contact_id),
  ]);
  let conversationChannel: Channel | null = lead.channel || null;
  if (lead.conversation_id && !conversationChannel) {
    const row = await one<{ channel: Channel }>("SELECT channel FROM conversations WHERE id = $1", [
      lead.conversation_id,
    ]);
    conversationChannel = row?.channel || null;
  }
  const timeline = await getLeadTimeline(id, lead.conversation_id, conversationChannel);
  return { lead, contact, identities, timeline };
}

export interface NewLeadInput {
  contactId: string;
  sourceId: string;
  conversationId?: string | null;
  channel: Channel;
  externalId?: string | null;
  title?: string | null;
  description?: string | null;
  status?: LeadStatus;
  priority?: LeadPriority;
  assignee?: string | null;
  value?: number | null;
  payload?: unknown;
  lastActivityAt?: string | null;
  actor?: string | null;
  attribution?: LeadAttributionRecord | null;
}

export async function createLead(input: NewLeadInput): Promise<LeadRecord> {
  const id = randomUUID();
  const source = await getLeadSource(input.sourceId);
  await execute(
    `INSERT INTO leads
       (id, contact_id, source_id, conversation_id, external_id, title, description, status, priority,
        assignee, value, payload, last_activity_at, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, COALESCE($13, CURRENT_TIMESTAMP),
             CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [
      id,
      input.contactId,
      input.sourceId,
      input.conversationId || null,
      input.externalId || null,
      input.title?.trim().slice(0, 160) || null,
      input.description?.trim() || null,
      input.status || "NEW",
      input.priority || "NORMAL",
      input.assignee || null,
      input.value ?? null,
      JSON.stringify(input.payload ?? {}),
      input.lastActivityAt || null,
    ]
  );
  if (input.conversationId) {
    await execute("UPDATE conversations SET lead_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [
      input.conversationId,
      id,
    ]);
  }
  await createLeadEvent({
    leadId: id,
    contactId: input.contactId,
    conversationId: input.conversationId || null,
    type: "LEAD_CREATED",
    channel: input.channel,
    actor: input.actor || null,
    summary: `Lead created from ${source?.name || input.channel}`,
    detail: input.title || input.description || null,
    payload: { external_id: input.externalId || null },
    createdAt: input.lastActivityAt || null,
  });
  const created = (await getLead(id)) as LeadRecord;
  if (input.attribution && input.attribution.kind !== "none") {
    await saveLeadAttribution({
      leadId: id,
      conversationId: input.conversationId || null,
      attribution: input.attribution,
    });
    created.attribution = (await getLeadAttribution(id)) || input.attribution;
  }
  await emitWebhookEvent(
    "lead.created",
    { lead: created, ...(created.attribution ? { attribution: created.attribution } : {}) },
    { channels: [input.channel] }
  );
  return created;
}

export async function ensureLeadForConversation(args: {
  conversationId: string;
  contactId: string;
  channel: Channel;
  sourceId?: string | null;
  title?: string | null;
  description?: string | null;
  actor?: string | null;
  attribution?: LeadAttributionRecord | null;
}): Promise<LeadRecord> {
  const existing = await one<LeadRecord>(
    "SELECT * FROM leads WHERE conversation_id = $1 ORDER BY created_at ASC LIMIT 1",
    [args.conversationId]
  );
  if (existing) {
    await execute(
      "UPDATE conversations SET lead_id = COALESCE(lead_id, $2), contact_id = COALESCE(contact_id, $3) WHERE id = $1",
      [args.conversationId, existing.id, args.contactId]
    );
    if (args.attribution && args.attribution.kind !== "none") {
      await saveLeadAttribution({
        leadId: existing.id,
        conversationId: args.conversationId,
        attribution: args.attribution,
      });
    }
    return (await getLead(existing.id)) as LeadRecord;
  }
  const source = await resolveLeadSource(args.channel, args.sourceId);
  const lead = await createLead({
    contactId: args.contactId,
    sourceId: source.id,
    conversationId: args.conversationId,
    channel: args.channel,
    title: args.title || null,
    description: args.description || null,
    actor: args.actor || null,
    attribution: args.attribution || null,
  });
  return lead;
}

export interface LeadPatch {
  status?: string;
  priority?: string;
  assignee?: string | null;
  title?: string;
  description?: string;
  value?: number | null;
  note?: string;
}

export async function updateLead(
  id: string,
  patch: LeadPatch,
  actor?: { id: string; name: string } | null
): Promise<LeadRecord> {
  const current = await getLead(id);
  if (!current) throw new Error("Lead not found.");
  if (patch.status !== undefined && patch.status !== current.status && !isLeadStatus(patch.status)) {
    throw new Error("Unknown lead stage.");
  }
  if (patch.priority !== undefined && patch.priority !== current.priority && !isLeadPriority(patch.priority)) {
    throw new Error("Unknown lead priority.");
  }
  let nextAssigneeName: string | null = null;
  if (patch.assignee !== undefined) {
    const nextAssignee = patch.assignee?.trim() || null;
    if (nextAssignee) {
      const user = await one<{ name: string }>("SELECT name FROM users WHERE id = $1", [nextAssignee]);
      if (!user) throw new Error("Assignee not found.");
      nextAssigneeName = user.name;
    }
  }
  const sets: string[] = [];
  const params: unknown[] = [];
  const push = (column: string, value: unknown): void => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  if (patch.status !== undefined && patch.status !== current.status) {
    push("status", patch.status);
    await createLeadEvent({
      leadId: id,
      contactId: current.contact_id,
      conversationId: current.conversation_id,
      type: "STATUS_CHANGED",
      channel: current.channel || null,
      actor: actor?.id || null,
      summary: leadEventSummary("status", current.status, patch.status),
    });
  }
  if (patch.priority !== undefined && patch.priority !== current.priority) {
    push("priority", patch.priority);
    await createLeadEvent({
      leadId: id,
      contactId: current.contact_id,
      conversationId: current.conversation_id,
      type: "PRIORITY_CHANGED",
      channel: current.channel || null,
      actor: actor?.id || null,
      summary: leadEventSummary("priority", current.priority, patch.priority),
    });
  }
  if (patch.assignee !== undefined) {
    const nextAssignee = patch.assignee?.trim() || null;
    if (nextAssignee !== (current.assignee || null)) {
      push("assignee", nextAssignee);
      await createLeadEvent({
        leadId: id,
        contactId: current.contact_id,
        conversationId: current.conversation_id,
        type: "ASSIGNED",
        channel: current.channel || null,
        actor: actor?.id || null,
        summary: leadEventSummary("assignee", current.assignee_name || null, nextAssigneeName),
      });
    }
  }
  if (patch.title !== undefined && patch.title.trim() !== (current.title || "")) {
    push("title", patch.title.trim().slice(0, 160));
    await createLeadEvent({
      leadId: id,
      contactId: current.contact_id,
      conversationId: current.conversation_id,
      type: "LEAD_UPDATED",
      channel: current.channel || null,
      actor: actor?.id || null,
      summary: "Lead title updated",
    });
  }
  if (patch.description !== undefined && patch.description.trim() !== (current.description || "")) {
    push("description", patch.description.trim());
  }
  if (patch.value !== undefined) {
    push("value", patch.value);
  }
  if (patch.note !== undefined && patch.note.trim()) {
    await createLeadEvent({
      leadId: id,
      contactId: current.contact_id,
      conversationId: current.conversation_id,
      type: "NOTE",
      channel: current.channel || null,
      actor: actor?.id || null,
      summary: "Note added",
      detail: patch.note.trim().slice(0, 4000),
    });
  }
  const changing = sets.length > 0 || (patch.note !== undefined && patch.note.trim().length > 0);
  if (!changing) return current;
  params.push(id);
  const idIndex = params.length;
  const setSql = [...sets, "updated_at = CURRENT_TIMESTAMP", "last_activity_at = CURRENT_TIMESTAMP"].join(", ");
  await execute(`UPDATE leads SET ${setSql} WHERE id = $${idIndex}`, params);
  const updated = (await getLead(id)) as LeadRecord;
  await emitWebhookEvent(
    "lead.updated",
    { lead: updated, changes: patch },
    { channels: updated.channel ? [updated.channel] : [] }
  );
  return updated;
}
