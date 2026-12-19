import { getCampaign } from "../campaigns";
import { getEmailCampaign } from "../email-campaigns";
import { normalizePhone } from "../phone";
import { getSendingSettings } from "../settings";
import { getTemplate, getTemplateByName } from "../templates";
import { emitWebhookEvent } from "../webhook-events";
import { executeClaimedSchedule } from "./dispatcher";
import { SCHEDULE_KINDS, scheduleKindInfo } from "./kinds";
import {
  claimScheduleById,
  countSchedules,
  getSchedule,
  getScheduleRuns,
  insertSchedule,
  listSchedules,
  updateScheduleFields,
  type ScheduleFilters,
} from "./store";
import {
  assertTimezone,
  firstOccurrence,
  nextOccurrence,
  normalizeRecurrence,
  parseDateValue,
  previewNextRuns,
} from "./time";
import {
  ScheduleError,
  type RecurrenceRule,
  type ScheduleKind,
  type ScheduleRecord,
  type ScheduleRunRecord,
} from "./types";

export interface InlineScheduleExtract {
  requested: boolean;
  runAt?: string;
  timezone?: string;
  recurrence?: unknown;
  scheduleType?: "once" | "recurring";
  name?: string;
}

export function extractInlineSchedule(body: Record<string, unknown>): InlineScheduleExtract {
  const raw = body.schedule;
  const scheduleObject = raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
  const topAt = body.scheduledAt || body.scheduledStartAt || body.activateAt;
  const fromRaw = typeof raw === "string" ? raw : scheduleObject ? scheduleObject.runAt || scheduleObject.at || scheduleObject.scheduledAt || scheduleObject.startAt : undefined;
  const runAtValue = topAt || fromRaw;
  const recurrenceValue = (scheduleObject && scheduleObject.recurrence !== undefined ? scheduleObject.recurrence : undefined) ?? body.recurrence;
  const timezoneValue = (scheduleObject && scheduleObject.timezone) || body.timezone;
  const typeValue = (scheduleObject && scheduleObject.scheduleType) || body.scheduleType;
  const nameValue = (scheduleObject && scheduleObject.name) || body.scheduleName;
  const requested = Boolean(runAtValue || recurrenceValue || raw !== undefined);
  return {
    requested,
    runAt: typeof runAtValue === "string" ? runAtValue : runAtValue ? String(runAtValue) : undefined,
    timezone: typeof timezoneValue === "string" ? timezoneValue : undefined,
    recurrence: recurrenceValue,
    scheduleType: typeValue === "recurring" || typeValue === "once" ? typeValue : undefined,
    name: typeof nameValue === "string" ? nameValue : undefined,
  };
}

export interface CreateScheduleInput {
  name?: string;
  kind: string;
  targetId?: string | null;
  payload?: Record<string, unknown>;
  runAt?: string;
  timezone?: string;
  scheduleType?: string;
  recurrence?: unknown;
  createdBy?: string | null;
}

function objectPayload(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function validateMessagePayload(payload: Record<string, unknown>): Promise<void> {
  const sending = await getSendingSettings();
  const phone = normalizePhone(String(payload.to || "").trim(), sending.defaultCountry);
  if (!phone) throw new ScheduleError("Enter a valid WhatsApp number with a country code.", 400, "INVALID_PHONE");
  const rawType = String(payload.type || (payload.templateId || payload.templateName ? "template" : "text")).toLowerCase();
  const allowed = [
    "text",
    "template",
    "image",
    "video",
    "document",
    "audio",
    "sticker",
    "media",
    "interactive",
    "location",
    "contacts",
    "reaction",
  ];
  if (!allowed.includes(rawType)) {
    throw new ScheduleError("Unsupported WhatsApp message type: " + rawType, 400, "INVALID_PAYLOAD");
  }
  if (rawType === "template") {
    const id = typeof payload.templateId === "string" ? payload.templateId.trim() : "";
    const name = typeof payload.templateName === "string" ? payload.templateName.trim() : "";
    const language = typeof payload.language === "string" ? payload.language.trim() : "";
    const template = id
      ? await getTemplate(id)
      : name
        ? await getTemplateByName(name, language || null)
        : null;
    if (!template) throw new ScheduleError("Template not found.", 404, "TEMPLATE_NOT_FOUND");
    if (template.status !== "APPROVED") {
      throw new ScheduleError("Only approved templates can be scheduled.", 400, "TEMPLATE_NOT_APPROVED");
    }
  }
  if (rawType === "text" && !String(payload.text || "").trim()) {
    throw new ScheduleError("Text is required for a text message.", 400, "INVALID_PAYLOAD");
  }
}

async function validateKindPayload(
  kind: ScheduleKind,
  payload: Record<string, unknown>,
  targetId: string | null,
  scheduleType: "once" | "recurring"
): Promise<void> {
  if (kind === "whatsapp.message") {
    await validateMessagePayload(payload);
    return;
  }
  if (kind === "whatsapp.campaign.action") {
    if (scheduleType === "recurring") {
      throw new ScheduleError("Recurring schedules are not supported for WhatsApp campaign actions.", 400, "RECURRENCE_UNSUPPORTED");
    }
    if (!targetId) throw new ScheduleError("targetId (WhatsApp campaign id) is required.", 400, "TARGET_REQUIRED");
    const campaign = await getCampaign(targetId);
    if (!campaign) throw new ScheduleError("WhatsApp campaign not found.", 404, "TARGET_NOT_FOUND");
    const action = String(payload.action || "").toLowerCase();
    if (!["start", "pause", "resume", "cancel"].includes(action)) {
      throw new ScheduleError("Campaign action must be start, pause, resume or cancel.", 400, "INVALID_PAYLOAD");
    }
    return;
  }
  if (kind === "email.campaign.action") {
    if (!targetId) throw new ScheduleError("targetId (email campaign id) is required.", 400, "TARGET_REQUIRED");
    const campaign = await getEmailCampaign(targetId);
    if (!campaign) throw new ScheduleError("Email campaign not found.", 404, "TARGET_NOT_FOUND");
    const action = String(payload.action || "").toLowerCase();
    if (!["start", "pause", "resume", "cancel"].includes(action)) {
      throw new ScheduleError("Email campaign action must be start, pause, resume or cancel.", 400, "INVALID_PAYLOAD");
    }
    if (scheduleType === "recurring") {
      if (action !== "start") {
        throw new ScheduleError("Recurring email schedules only support action=start.", 400, "RECURRENCE_UNSUPPORTED");
      }
      if (campaign.status !== "DRAFT") {
        throw new ScheduleError("Recurring email schedules need a DRAFT source campaign.", 400, "TARGET_NOT_SCHEDULABLE");
      }
    }
    return;
  }
  if (kind === "ads.status") {
    if (scheduleType === "recurring") {
      throw new ScheduleError("Recurring schedules are not supported for Meta Ads status changes.", 400, "RECURRENCE_UNSUPPORTED");
    }
    const level = String(payload.level || "").toLowerCase();
    if (!["campaign", "adset", "ad"].includes(level)) {
      throw new ScheduleError("Level must be campaign, adset or ad.", 400, "INVALID_PAYLOAD");
    }
    if (!String(payload.id || "").trim()) throw new ScheduleError("Meta object id is required.", 400, "INVALID_PAYLOAD");
    const status = String(payload.status || "").toUpperCase();
    if (status !== "ACTIVE" && status !== "PAUSED") {
      throw new ScheduleError("Status must be ACTIVE or PAUSED.", 400, "INVALID_PAYLOAD");
    }
    return;
  }
  if (kind === "ads.hierarchy.status") {
    if (scheduleType === "recurring") {
      throw new ScheduleError("Recurring schedules are not supported for Meta Ads status changes.", 400, "RECURRENCE_UNSUPPORTED");
    }
    const status = String(payload.status || "").toUpperCase();
    if (status !== "ACTIVE" && status !== "PAUSED") {
      throw new ScheduleError("Status must be ACTIVE or PAUSED.", 400, "INVALID_PAYLOAD");
    }
    if (!payload.campaignId && !payload.adsetId && !payload.adId) {
      throw new ScheduleError("Provide at least one of campaignId, adsetId or adId.", 400, "INVALID_PAYLOAD");
    }
    return;
  }
}

function defaultScheduleName(kind: ScheduleKind, payload: Record<string, unknown>, targetId: string | null): string {
  if (kind === "whatsapp.message") {
    return "WhatsApp " + String(payload.type || "text") + " to " + String(payload.to || "contact");
  }
  const info = scheduleKindInfo(kind);
  return (info?.label || kind) + (targetId ? " · " + targetId.slice(0, 8) : "");
}

function resolveScheduleTiming(input: {
  runAt?: unknown;
  timezone?: unknown;
  scheduleType?: unknown;
  recurrence?: unknown;
  kind: ScheduleKind;
}): {
  scheduleType: "once" | "recurring";
  timezone: string;
  recurrence: RecurrenceRule | null;
  nextRunAt: string;
} {
  const info = scheduleKindInfo(input.kind);
  if (!info) throw new ScheduleError("Unknown schedule kind: " + input.kind, 400, "UNKNOWN_KIND");
  const recurrenceRequested = input.recurrence !== undefined && input.recurrence !== null;
  const scheduleType: "once" | "recurring" =
    input.scheduleType === "recurring" || recurrenceRequested ? "recurring" : "once";
  const timezone = assertTimezone(typeof input.timezone === "string" ? input.timezone : "UTC");
  const now = new Date();

  if (scheduleType === "recurring") {
    if (!info.supportsRecurrence || input.kind === "whatsapp.campaign.action") {
      throw new ScheduleError(
        "Recurring schedules are only supported for direct WhatsApp messages and email campaign starts.",
        400,
        "RECURRENCE_UNSUPPORTED"
      );
    }
    if (!recurrenceRequested) {
      throw new ScheduleError("Provide a recurrence rule for a recurring schedule.", 400, "INVALID_RECURRENCE");
    }
    const rule = normalizeRecurrence(input.recurrence);
    const parsed = parseDateValue(input.runAt);
    if (input.runAt !== undefined && input.runAt !== null && input.runAt !== "" && !parsed) {
      throw new ScheduleError("runAt must be a valid ISO date/time.", 400, "INVALID_SCHEDULE_TIME");
    }
    const startAt = parsed && parsed.getTime() > now.getTime() ? parsed : now;
    const next = firstOccurrence(rule, timezone, startAt);
    return { scheduleType, timezone, recurrence: rule, nextRunAt: next.toISOString() };
  }

  const runAt = parseDateValue(input.runAt);
  if (!runAt) throw new ScheduleError("runAt is required and must be a valid ISO date/time.", 400, "INVALID_SCHEDULE_TIME");
  if (runAt.getTime() <= now.getTime()) {
    throw new ScheduleError("Scheduled run time must be in the future.", 400, "INVALID_SCHEDULE_TIME");
  }
  return { scheduleType, timezone, recurrence: null, nextRunAt: runAt.toISOString() };
}

export function stripInlineScheduleFields(body: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...body };
  for (const key of [
    "scheduledAt",
    "scheduledStartAt",
    "activateAt",
    "schedule",
    "scheduleName",
    "scheduleType",
    "timezone",
    "recurrence",
  ]) {
    delete copy[key];
  }
  return copy;
}

export function validateInlineScheduleRequest(body: Record<string, unknown>, kind: ScheduleKind): void {
  const inline = extractInlineSchedule(body);
  if (!inline.requested) return;
  resolveScheduleTiming({
    runAt: inline.runAt,
    timezone: inline.timezone,
    scheduleType: inline.scheduleType,
    recurrence: inline.recurrence,
    kind,
  });
}

export async function scheduleFromInline(
  body: Record<string, unknown>,
  options: {
    kind: ScheduleKind;
    targetId?: string | null;
    payload: Record<string, unknown>;
    name?: string;
    createdBy?: string | null;
  }
): Promise<ScheduleRecord | null> {
  const inline = extractInlineSchedule(body);
  if (!inline.requested) return null;
  return createSchedule({
    name: inline.name || options.name,
    kind: options.kind,
    targetId: options.targetId || null,
    payload: options.payload,
    runAt: inline.runAt,
    timezone: inline.timezone,
    scheduleType: inline.scheduleType,
    recurrence: inline.recurrence,
    createdBy: options.createdBy || null,
  });
}

export async function createSchedule(input: CreateScheduleInput): Promise<ScheduleRecord> {
  const kind = String(input.kind || "").trim() as ScheduleKind;
  const info = scheduleKindInfo(kind);
  if (!info) throw new ScheduleError("Unknown schedule kind: " + String(input.kind || "(empty)"), 400, "UNKNOWN_KIND");
  const payload = objectPayload(input.payload);
  const targetId = input.targetId ? String(input.targetId).trim() : null;
  const timing = resolveScheduleTiming({
    runAt: input.runAt,
    timezone: input.timezone,
    scheduleType: input.scheduleType,
    recurrence: input.recurrence,
    kind,
  });
  await validateKindPayload(kind, payload, targetId, timing.scheduleType);
  const schedule = await insertSchedule({
    name: String(input.name || "").trim().slice(0, 160) || defaultScheduleName(kind, payload, targetId),
    kind,
    targetId,
    payload,
    scheduleType: timing.scheduleType,
    nextRunAt: timing.nextRunAt,
    timezone: timing.timezone,
    recurrence: timing.recurrence,
    createdBy: input.createdBy || null,
  });
  await emitWebhookEvent("schedule.created", { schedule });
  return schedule;
}

export function previewSchedule(input: Record<string, unknown>): {
  timezone: string;
  recurrence: RecurrenceRule;
  next_runs: string[];
} {
  const timezone = assertTimezone(typeof input.timezone === "string" ? input.timezone : "UTC");
  const rule = normalizeRecurrence(input.recurrence);
  const parsed = parseDateValue(input.runAt);
  if (input.runAt !== undefined && input.runAt !== null && input.runAt !== "" && !parsed) {
    throw new ScheduleError("runAt must be a valid ISO date/time.", 400, "INVALID_SCHEDULE_TIME");
  }
  const now = new Date();
  const start = parsed && parsed.getTime() > now.getTime() ? parsed : now;
  const count = Number(input.count ?? 5);
  return {
    timezone,
    recurrence: rule,
    next_runs: previewNextRuns(rule, timezone, start, Number.isFinite(count) ? count : 5),
  };
}

export async function getScheduleDetail(id: string): Promise<{
  schedule: ScheduleRecord;
  runs: ScheduleRunRecord[];
  next_runs: string[];
  target: Record<string, unknown> | null;
}> {
  const schedule = await getSchedule(id);
  if (!schedule) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
  const runs = await getScheduleRuns(id, 20);
  const nextRuns =
    schedule.schedule_type === "recurring" && schedule.recurrence && schedule.status !== "CANCELLED"
      ? previewNextRuns(schedule.recurrence, schedule.timezone, new Date(), 5)
      : schedule.next_run_at
        ? [schedule.next_run_at]
        : [];
  let target: Record<string, unknown> | null = null;
  if (schedule.kind === "whatsapp.campaign.action" && schedule.target_id) {
    const campaign = await getCampaign(schedule.target_id);
    if (campaign) target = { type: "whatsapp_campaign", id: campaign.id, name: campaign.name, status: campaign.status };
  } else if (schedule.kind === "email.campaign.action" && schedule.target_id) {
    const campaign = await getEmailCampaign(schedule.target_id);
    if (campaign) target = { type: "email_campaign", id: campaign.id, name: campaign.name, status: campaign.status };
  }
  return { schedule, runs, next_runs: nextRuns, target };
}

export async function listSchedulesWithCount(filters: ScheduleFilters): Promise<{
  schedules: ScheduleRecord[];
  total: number;
}> {
  const [schedules, total] = await Promise.all([listSchedules(filters), countSchedules(filters)]);
  return { schedules, total };
}

export async function updateSchedule(id: string, input: Record<string, unknown>): Promise<ScheduleRecord> {
  const current = await getSchedule(id);
  if (!current) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
  if (!["SCHEDULED", "PAUSED"].includes(current.status)) {
    throw new ScheduleError("Only scheduled or paused jobs can be edited.", 409, "SCHEDULE_NOT_EDITABLE");
  }
  const payload = input.payload !== undefined ? objectPayload(input.payload) : current.payload;
  const scheduleType =
    input.scheduleType === "recurring" || input.scheduleType === "once"
      ? input.scheduleType
      : input.recurrence !== undefined
        ? input.recurrence === null
          ? "once"
          : "recurring"
        : current.schedule_type;
  const timezone = input.timezone !== undefined ? assertTimezone(String(input.timezone)) : current.timezone;
  const recurrenceInput =
    input.recurrence !== undefined
      ? input.recurrence
      : scheduleType === "recurring"
        ? current.recurrence
        : null;
  const runAtInput = input.runAt !== undefined ? input.runAt : input.nextRunAt;
  const timing = resolveScheduleTiming({
    runAt: runAtInput !== undefined ? runAtInput : current.status === "SCHEDULED" ? current.next_run_at : new Date(Date.now() + 3600000).toISOString(),
    timezone,
    scheduleType,
    recurrence: recurrenceInput,
    kind: current.kind,
  });
  await validateKindPayload(current.kind, payload, current.target_id, timing.scheduleType);
  const nextRunAt = current.status === "PAUSED" ? null : timing.nextRunAt;
  const updated = await updateScheduleFields(id, {
    name: input.name !== undefined ? String(input.name).trim().slice(0, 160) || current.name : current.name,
    payload,
    schedule_type: timing.scheduleType,
    timezone: timing.timezone,
    recurrence: timing.recurrence,
    next_run_at: nextRunAt,
  });
  if (!updated) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
  await emitWebhookEvent("schedule.updated", { schedule: updated });
  return updated;
}

export async function cancelSchedule(id: string): Promise<ScheduleRecord> {
  const current = await getSchedule(id);
  if (!current) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
  if (["COMPLETED", "CANCELLED"].includes(current.status)) {
    throw new ScheduleError("This schedule is already " + current.status.toLowerCase() + ".", 409, "SCHEDULE_NOT_EDITABLE");
  }
  if (current.status === "RUNNING") {
    throw new ScheduleError("This schedule is currently running.", 409, "SCHEDULE_NOT_EDITABLE");
  }
  const updated = await updateScheduleFields(id, {
    status: "CANCELLED",
    next_run_at: null,
    completed_at: new Date().toISOString(),
  });
  if (!updated) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
  await emitWebhookEvent("schedule.cancelled", { schedule: updated });
  return updated;
}

export async function pauseSchedule(id: string): Promise<ScheduleRecord> {
  const current = await getSchedule(id);
  if (!current) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
  if (current.schedule_type !== "recurring" || !current.recurrence) {
    throw new ScheduleError("Only recurring schedules can be paused.", 409, "SCHEDULE_NOT_PAUSABLE");
  }
  if (current.status !== "SCHEDULED") {
    throw new ScheduleError("Only scheduled recurring jobs can be paused.", 409, "SCHEDULE_NOT_PAUSABLE");
  }
  const updated = await updateScheduleFields(id, { status: "PAUSED", next_run_at: null });
  if (!updated) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
  await emitWebhookEvent("schedule.paused", { schedule: updated });
  return updated;
}

export async function resumeSchedule(id: string): Promise<ScheduleRecord> {
  const current = await getSchedule(id);
  if (!current) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
  if (current.status !== "PAUSED" || !current.recurrence) {
    throw new ScheduleError("Only paused recurring schedules can be resumed.", 409, "SCHEDULE_NOT_PAUSABLE");
  }
  const next = nextOccurrence(current.recurrence, current.timezone, new Date());
  const updated = await updateScheduleFields(id, {
    status: "SCHEDULED",
    next_run_at: next.toISOString(),
    last_error: null,
    completed_at: null,
    attempts: 0,
  });
  if (!updated) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
  await emitWebhookEvent("schedule.resumed", { schedule: updated });
  return updated;
}

export async function duplicateSchedule(id: string, input: Record<string, unknown> = {}): Promise<ScheduleRecord> {
  const current = await getSchedule(id);
  if (!current) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
  if (current.schedule_type === "recurring" && current.recurrence) {
    return createSchedule({
      name: String(input.name || "").trim() || current.name + " (copy)",
      kind: current.kind,
      targetId: current.target_id,
      payload: current.payload,
      timezone: current.timezone,
      scheduleType: "recurring",
      recurrence: current.recurrence,
      createdBy: current.created_by,
    });
  }
  const suppliedAt = parseDateValue(input.runAt);
  const fallback = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  return createSchedule({
    name: String(input.name || "").trim() || current.name + " (copy)",
    kind: current.kind,
    targetId: current.target_id,
    payload: current.payload,
    timezone: current.timezone,
    scheduleType: "once",
    runAt: suppliedAt && suppliedAt.getTime() > Date.now() ? suppliedAt.toISOString() : fallback,
    createdBy: current.created_by,
  });
}

export async function runScheduleNow(id: string): Promise<ScheduleRecord> {
  const claimed = await claimScheduleById(id);
  if (!claimed) {
    const current = await getSchedule(id);
    if (!current) throw new ScheduleError("Schedule not found.", 404, "NOT_FOUND");
    throw new ScheduleError(
      "This schedule cannot run now from status " + current.status + ".",
      409,
      "SCHEDULE_NOT_RUNNABLE"
    );
  }
  await executeClaimedSchedule(claimed);
  return (await getSchedule(id)) as ScheduleRecord;
}

export function scheduleKindsCatalog(): typeof SCHEDULE_KINDS {
  return SCHEDULE_KINDS;
}
