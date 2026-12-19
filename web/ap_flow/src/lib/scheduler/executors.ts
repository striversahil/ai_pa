import { startCampaign, pauseCampaign, resumeCampaign, cancelCampaign } from "../campaigns";
import {
  applyEmailCampaignAction,
  cloneEmailCampaignDraft,
  startEmailCampaign,
  type EmailCampaignAction,
} from "../email-campaigns";
import { triggerEmailProcessing } from "../email-sender";
import { updateMetaAdStatus } from "../meta-ads-api";
import { updateLocalAdStatus } from "../ads-store";
import { getMetaAdsSettings } from "../settings";
import { sendDirectMessage, type DirectSendInput } from "../whatsapp-send";
import { ScheduleError, type ScheduleRecord } from "./types";

export async function executeSchedule(schedule: ScheduleRecord): Promise<Record<string, unknown>> {
  const payload = schedule.payload || {};
  if (schedule.kind === "whatsapp.message") {
    const result = await sendDirectMessage(payload as DirectSendInput);
    return {
      message_id: result.message.id,
      conversation_id: result.conversation.id,
      wamid: result.wamid,
      status: result.status,
    };
  }
  if (schedule.kind === "whatsapp.campaign.action") {
    if (!schedule.target_id) throw new ScheduleError("Campaign id is required.", 400, "INVALID_PAYLOAD");
    const action = String(payload.action || "").toLowerCase();
    let campaign;
    if (action === "start") campaign = await startCampaign(schedule.target_id);
    else if (action === "pause") campaign = await pauseCampaign(schedule.target_id);
    else if (action === "resume") campaign = await resumeCampaign(schedule.target_id);
    else if (action === "cancel") campaign = await cancelCampaign(schedule.target_id);
    else throw new ScheduleError("Campaign action must be start, pause, resume or cancel.", 400, "INVALID_PAYLOAD");
    return { campaign_id: campaign.id, action, status: campaign.status };
  }
  if (schedule.kind === "email.campaign.action") {
    if (!schedule.target_id) throw new ScheduleError("Email campaign id is required.", 400, "INVALID_PAYLOAD");
    const action = String(payload.action || "").toLowerCase() as EmailCampaignAction;
    if (!["start", "pause", "resume", "cancel"].includes(action)) {
      throw new ScheduleError("Email campaign action must be start, pause, resume or cancel.", 400, "INVALID_PAYLOAD");
    }
    if (action === "start" && schedule.schedule_type === "recurring") {
      const clone = await cloneEmailCampaignDraft(schedule.target_id);
      const started = await startEmailCampaign(clone.id);
      triggerEmailProcessing();
      return { campaign_id: started.id, cloned_from: schedule.target_id, action, status: started.status };
    }
    const campaign = await applyEmailCampaignAction(schedule.target_id, action);
    if (action === "start" || action === "resume") triggerEmailProcessing();
    return { campaign_id: campaign.id, action, status: campaign.status };
  }
  if (schedule.kind === "ads.status") {
    const level = String(payload.level || "").toLowerCase();
    if (!["campaign", "adset", "ad"].includes(level)) {
      throw new ScheduleError("Level must be campaign, adset or ad.", 400, "INVALID_PAYLOAD");
    }
    const id = String(payload.id || "").trim();
    if (!id) throw new ScheduleError("Meta object id is required.", 400, "INVALID_PAYLOAD");
    const status = String(payload.status || "").toUpperCase();
    if (status !== "ACTIVE" && status !== "PAUSED") {
      throw new ScheduleError("Status must be ACTIVE or PAUSED.", 400, "INVALID_PAYLOAD");
    }
    const config = await getMetaAdsSettings();
    const updated = await updateMetaAdStatus(config, level as "campaign" | "adset" | "ad", id, status);
    await updateLocalAdStatus(level as "campaign" | "adset" | "ad", updated.id, updated.status);
    return { level, id: updated.id, status: updated.status };
  }
  if (schedule.kind === "ads.hierarchy.status") {
    const status = String(payload.status || "").toUpperCase();
    if (status !== "ACTIVE" && status !== "PAUSED") {
      throw new ScheduleError("Status must be ACTIVE or PAUSED.", 400, "INVALID_PAYLOAD");
    }
    const entities: Array<{ level: "campaign" | "adset" | "ad"; id: string }> = [];
    for (const level of ["campaign", "adset", "ad"] as const) {
      const id = String(payload[level + "Id"] || "").trim();
      if (id) entities.push({ level, id });
    }
    if (entities.length === 0) {
      throw new ScheduleError("Provide at least one of campaignId, adsetId or adId.", 400, "INVALID_PAYLOAD");
    }
    const config = await getMetaAdsSettings();
    const updated: Array<{ level: string; id: string; status: string }> = [];
    for (const entity of entities) {
      const result = await updateMetaAdStatus(config, entity.level, entity.id, status);
      await updateLocalAdStatus(entity.level, result.id, result.status);
      updated.push({ level: entity.level, id: result.id, status: result.status });
    }
    return { updated };
  }
  throw new ScheduleError("Unknown schedule kind: " + String(schedule.kind), 400, "UNKNOWN_KIND");
}
