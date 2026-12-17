import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { ingestLead } from "@/lib/lead-ingest";
import { isChannel, isLeadPriority, isLeadStatus } from "@/lib/lead-utils";
import { listLeads } from "@/lib/leads";
import { getSendingSettings } from "@/lib/settings";
import type { Channel, LeadPriority, LeadStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const url = new URL(request.url);
  const statusRaw = (url.searchParams.get("status") || "all").toUpperCase();
  const channelRaw = (url.searchParams.get("channel") || "all").toUpperCase();
  const leads = await listLeads({
    status: isLeadStatus(statusRaw) ? (statusRaw as LeadStatus) : "all",
    channel: isChannel(channelRaw) ? (channelRaw as Channel) : "all",
    assignee: (url.searchParams.get("assignee") || "all").trim() || "all",
    source: (url.searchParams.get("source") || "all").trim() || "all",
    search: url.searchParams.get("q") || "",
  });
  return ok({ leads });
}

interface LeadBody {
  channel?: string;
  sourceId?: string;
  externalId?: string;
  title?: string;
  description?: string;
  contact?: {
    name?: string;
    phone?: string;
    email?: string;
    company?: string;
  };
  status?: string;
  priority?: string;
  assignee?: string | null;
  value?: number | null;
  occurredAt?: string;
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: LeadBody;
  try {
    body = (await request.json()) as LeadBody;
  } catch {
    return bad("Send lead details as JSON.");
  }
  const channelRaw = String(body.channel || "MANUAL").toUpperCase();
  if (!isChannel(channelRaw)) return bad("Unknown lead channel.");
  const contact = body.contact || {};
  const clean = {
    name: String(contact.name || "").trim().slice(0, 120),
    phone: String(contact.phone || "").trim(),
    email: String(contact.email || "").trim().toLowerCase(),
    company: String(contact.company || "").trim().slice(0, 160),
  };
  const title = String(body.title || "").trim().slice(0, 160);
  const description = String(body.description || "").trim();
  if (!title && !description && !clean.name && !clean.phone && !clean.email && !body.externalId?.trim()) {
    return bad("Add a contact name, phone, email or lead title.");
  }
  const statusRaw = body.status ? String(body.status).toUpperCase() : undefined;
  if (statusRaw && !isLeadStatus(statusRaw)) return bad("Unknown lead stage.");
  const priorityRaw = body.priority ? String(body.priority).toUpperCase() : undefined;
  if (priorityRaw && !isLeadPriority(priorityRaw)) return bad("Unknown lead priority.");

  try {
    const sending = await getSendingSettings();
    const result = await ingestLead({
      channel: channelRaw,
      sourceId: body.sourceId || null,
      externalId: body.externalId || null,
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
      assignee: body.assignee || null,
      value: typeof body.value === "number" && Number.isFinite(body.value) ? body.value : null,
      occurredAt: body.occurredAt || null,
      actor: user.id,
      defaultCountry: sending.defaultCountry,
    });
    return ok(result, result.created ? 201 : 200);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not create the lead.", 400);
  }
}
