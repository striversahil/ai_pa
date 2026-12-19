import { NextResponse } from "next/server";
import { ApiError, apiOk, intQuery } from "../api-http";
import { findOrCreateContact, getContact, linkIdentity, listContactIdentities, listContacts, updateContactFields } from "../contacts";
import { ingestLead } from "../lead-ingest";
import { isChannel, isLeadPriority, isLeadStatus } from "../lead-utils";
import { countLeads, getLeadDetail, getLeadEvents, listLeads, updateLead, type LeadListOptions, type LeadPatch } from "../leads";
import { getSendingSettings } from "../settings";
import { reportLeadStageConversion } from "../meta-leads";
import type { Channel, LeadPriority, LeadStatus } from "../types";
import type { ApiRouteDef } from "./types";

async function listLeadsHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const q = ctx.query;
  const statusRaw = (q.get("status") || "all").toUpperCase();
  const channelRaw = (q.get("channel") || "all").toUpperCase();
  const status: LeadStatus | "all" = isLeadStatus(statusRaw) ? (statusRaw as LeadStatus) : "all";
  const channel: Channel | "all" = isChannel(channelRaw) ? (channelRaw as Channel) : "all";
  const options: LeadListOptions = {
    status,
    channel,
    assignee: (q.get("assignee") || "all").trim() || "all",
    source: (q.get("source") || "all").trim() || "all",
    search: q.get("q") || "",
    limit: intQuery(q.get("limit"), 100, 1, 200),
    offset: intQuery(q.get("offset"), 0, 0, 100000),
  };
  const [leads, total] = await Promise.all([listLeads(options), countLeads(options)]);
  return apiOk({ leads }, 200, { total, limit: options.limit, offset: options.offset });
}

async function createLeadHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const body = ctx.body;
  const channelRaw = String(body.channel || "MANUAL").toUpperCase();
  if (!isChannel(channelRaw)) throw new ApiError("Unknown lead channel.", 400, "INVALID_CHANNEL");
  const contact = (body.contact && typeof body.contact === "object" ? body.contact : {}) as Record<string, unknown>;
  const clean = {
    name: String(contact.name || "").trim().slice(0, 120),
    phone: String(contact.phone || "").trim(),
    email: String(contact.email || "").trim().toLowerCase(),
    company: String(contact.company || "").trim().slice(0, 160),
  };
  const title = String(body.title || "").trim().slice(0, 160);
  const description = String(body.description || "").trim();
  const externalId = String(body.externalId || "").trim();
  if (!title && !description && !clean.name && !clean.phone && !clean.email && !externalId) {
    throw new ApiError("Add a contact name, phone, email or lead title.", 400, "VALIDATION_ERROR");
  }
  const statusRaw = body.status ? String(body.status).toUpperCase() : undefined;
  if (statusRaw && !isLeadStatus(statusRaw)) throw new ApiError("Unknown lead stage.", 400, "INVALID_STATUS");
  const priorityRaw = body.priority ? String(body.priority).toUpperCase() : undefined;
  if (priorityRaw && !isLeadPriority(priorityRaw)) throw new ApiError("Unknown lead priority.", 400, "INVALID_PRIORITY");
  const sending = await getSendingSettings();
  const result = await ingestLead({
    channel: channelRaw,
    sourceId: body.sourceId ? String(body.sourceId) : null,
    externalId: externalId || null,
    title: title || null,
    description: description || null,
    contact: {
      name: clean.name || null,
      phone: clean.phone || null,
      email: clean.email || null,
      company: clean.company || null,
    },
    status: statusRaw ? (statusRaw as LeadStatus) : "NEW",
    priority: priorityRaw ? (priorityRaw as LeadPriority) : "NORMAL",
    assignee: body.assignee ? String(body.assignee) : null,
    value: typeof body.value === "number" && Number.isFinite(body.value) ? body.value : null,
    occurredAt: typeof body.occurredAt === "string" ? body.occurredAt : null,
    actor: ctx.key?.id || null,
    defaultCountry: sending.defaultCountry,
  });
  return apiOk(result, result.created ? 201 : 200);
}

async function getLeadHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const lead = await getLeadDetail(ctx.params.id);
  if (!lead) throw new ApiError("Lead not found.", 404, "NOT_FOUND");
  return apiOk({ lead });
}

async function patchLeadHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const body = ctx.body;
  const patch: LeadPatch = {};
  if (body.status !== undefined) {
    const status = String(body.status || "").toUpperCase();
    if (!isLeadStatus(status)) throw new ApiError("Unknown lead stage.", 400, "INVALID_STATUS");
    patch.status = status;
  }
  if (body.priority !== undefined) {
    const priority = String(body.priority || "").toUpperCase();
    if (!isLeadPriority(priority)) throw new ApiError("Unknown lead priority.", 400, "INVALID_PRIORITY");
    patch.priority = priority;
  }
  if (body.assignee !== undefined) patch.assignee = body.assignee ? String(body.assignee) : null;
  if (body.title !== undefined) patch.title = String(body.title || "").slice(0, 160);
  if (body.description !== undefined) patch.description = String(body.description || "").slice(0, 4000);
  if (body.value !== undefined) {
    if (body.value === null || body.value === "") patch.value = null;
    else {
      const value = Number(body.value);
      if (!Number.isFinite(value)) throw new ApiError("Lead value must be a number.", 400, "INVALID_VALUE");
      patch.value = value;
    }
  }
  if (body.note !== undefined) {
    const note = String(body.note || "").trim();
    if (!note) throw new ApiError("Write a note before saving.", 400, "INVALID_NOTE");
    if (note.length > 4000) throw new ApiError("Notes are limited to 4,000 characters.", 400, "INVALID_NOTE");
    patch.note = note;
  }
  if (Object.keys(patch).length === 0) throw new ApiError("Nothing to update.", 400, "VALIDATION_ERROR");
  const updated = await updateLead(ctx.params.id, patch, ctx.key ? { id: ctx.key.id, name: ctx.key.name } : null);
  if (patch.status !== undefined) {
    try {
      await reportLeadStageConversion(updated);
    } catch {
      // Conversion reporting is best effort.
    }
  }
  const lead = await getLeadDetail(ctx.params.id);
  if (!lead) throw new ApiError("Lead not found.", 404, "NOT_FOUND");
  return apiOk({ lead });
}

async function listLeadEvents(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const lead = await getLeadDetail(ctx.params.id);
  if (!lead) throw new ApiError("Lead not found.", 404, "NOT_FOUND");
  return apiOk({ events: await getLeadEvents(ctx.params.id) });
}

async function listContactsHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const options = {
    search: ctx.query.get("q") || "",
    limit: intQuery(ctx.query.get("limit"), 100, 1, 200),
    offset: intQuery(ctx.query.get("offset"), 0, 0, 100000),
  };
  const result = await listContacts(options);
  return apiOk({ contacts: result.contacts }, 200, {
    total: result.total,
    limit: options.limit,
    offset: options.offset,
  });
}

async function createContactHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const body = ctx.body;
  const channel = String(body.channel || "MANUAL").toUpperCase();
  if (!isChannel(channel)) throw new ApiError("Unknown channel.", 400, "INVALID_CHANNEL");
  const identifier = String(body.identifier || body.phone || body.email || "").trim();
  if (!identifier) throw new ApiError("Provide an identifier (phone, email or channel id).", 400, "IDENTIFIER_REQUIRED");
  const result = await findOrCreateContact({
    channel,
    identifier,
    name: body.name ? String(body.name) : null,
    phone: body.phone ? String(body.phone) : null,
    email: body.email ? String(body.email) : null,
    company: body.company ? String(body.company) : null,
  });
  return apiOk(result, result.created ? 201 : 200);
}

async function getContactHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const contact = await getContact(ctx.params.id);
  if (!contact) throw new ApiError("Contact not found.", 404, "NOT_FOUND");
  return apiOk({ contact, identities: await listContactIdentities(contact.id) });
}

async function patchContactHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const body = ctx.body;
  const patch: Record<string, string | null> = {};
  for (const key of ["name", "company", "email", "phone", "notes"] as const) {
    if (body[key] !== undefined) patch[key] = body[key] === null ? null : String(body[key]);
  }
  if (Object.keys(patch).length === 0) throw new ApiError("Nothing to update.", 400, "VALIDATION_ERROR");
  const contact = await updateContactFields(ctx.params.id, patch as never);
  if (!contact) throw new ApiError("Contact not found.", 404, "NOT_FOUND");
  return apiOk({ contact, identities: await listContactIdentities(contact.id) });
}

async function addIdentityHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const body = ctx.body;
  const contact = await getContact(ctx.params.id);
  if (!contact) throw new ApiError("Contact not found.", 404, "NOT_FOUND");
  const channel = String(body.channel || "").toUpperCase();
  if (!isChannel(channel)) throw new ApiError("Unknown channel.", 400, "INVALID_CHANNEL");
  const identifier = String(body.identifier || "").trim();
  if (!identifier) throw new ApiError("identifier is required.", 400, "IDENTIFIER_REQUIRED");
  const identity = await linkIdentity(
    contact.id,
    channel,
    identifier,
    body.displayName ? String(body.displayName) : null
  );
  if (!identity) throw new ApiError("Could not link identity.", 400, "IDENTITY_NOT_LINKED");
  if (identity.contact_id !== contact.id) {
    throw new ApiError("That identity already belongs to another contact.", 409, "IDENTITY_TAKEN");
  }
  return apiOk({ identity }, 201);
}

export const leadRoutes: ApiRouteDef[] = [
  { method: "GET", path: "leads", tag: "Leads", summary: "List and search leads", scope: "read", handler: listLeadsHandler },
  { method: "POST", path: "leads", tag: "Leads", summary: "Create or ingest a lead (idempotent on source + externalId)", scope: "leads:write", handler: createLeadHandler },
  { method: "GET", path: "leads/:id", tag: "Leads", summary: "Get lead detail with contact, identities and timeline", scope: "read", handler: getLeadHandler },
  { method: "PATCH", path: "leads/:id", tag: "Leads", summary: "Update lead stage, priority, assignee, title, value or add a note", scope: "leads:write", handler: patchLeadHandler },
  { method: "GET", path: "leads/:id/events", tag: "Leads", summary: "List lead events", scope: "read", handler: listLeadEvents },
  { method: "GET", path: "contacts", tag: "Contacts", summary: "List and search unified contacts", scope: "read", handler: listContactsHandler },
  { method: "POST", path: "contacts", tag: "Contacts", summary: "Find or create a unified contact", scope: "leads:write", handler: createContactHandler },
  { method: "GET", path: "contacts/:id", tag: "Contacts", summary: "Get a contact with channel identities", scope: "read", handler: getContactHandler },
  { method: "PATCH", path: "contacts/:id", tag: "Contacts", summary: "Update contact fields", scope: "leads:write", handler: patchContactHandler },
  { method: "POST", path: "contacts/:id/identities", tag: "Contacts", summary: "Link a channel identity to a contact", scope: "leads:write", handler: addIdentityHandler },
];
