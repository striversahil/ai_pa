import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { isLeadPriority, isLeadStatus } from "@/lib/lead-utils";
import { getLeadDetail, updateLead, type LeadPatch } from "@/lib/leads";
import { reportLeadStageConversion } from "@/lib/meta-leads";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const lead = await getLeadDetail(id);
  if (!lead) return bad("Lead not found.", 404);
  return ok({ lead });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return bad("Send lead changes as JSON.");
  }
  const patch: LeadPatch = {};
  if (body.status !== undefined) {
    const status = String(body.status || "").toUpperCase();
    if (!isLeadStatus(status)) return bad("Unknown lead stage.");
    patch.status = status;
  }
  if (body.priority !== undefined) {
    const priority = String(body.priority || "").toUpperCase();
    if (!isLeadPriority(priority)) return bad("Unknown lead priority.");
    patch.priority = priority;
  }
  if (body.assignee !== undefined) {
    patch.assignee = body.assignee === null || body.assignee === "" ? null : String(body.assignee);
  }
  if (body.title !== undefined) patch.title = String(body.title || "").slice(0, 160);
  if (body.description !== undefined) patch.description = String(body.description || "").slice(0, 4000);
  if (body.value !== undefined) {
    if (body.value === null || body.value === "") {
      patch.value = null;
    } else {
      const value = Number(body.value);
      if (!Number.isFinite(value)) return bad("Lead value must be a number.");
      patch.value = value;
    }
  }
  if (body.note !== undefined) {
    const note = String(body.note || "").trim();
    if (!note) return bad("Write a note before saving.");
    if (note.length > 4000) return bad("Notes are limited to 4,000 characters.");
    patch.note = note;
  }
  if (Object.keys(patch).length === 0) return bad("Nothing to update.");

  try {
    const updated = await updateLead(id, patch, { id: user.id, name: user.name });
    if (patch.status !== undefined) {
      // Best-effort Conversions API reporting for CTWA leads; never blocks a save.
      try {
        await reportLeadStageConversion(updated);
      } catch {
        // Conversion reporting is non-critical.
      }
    }
    const lead = await getLeadDetail(id);
    if (!lead) return bad("Lead not found.", 404);
    return ok({ lead });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update the lead.";
    return bad(message, /not found/i.test(message) ? 404 : 400);
  }
}
