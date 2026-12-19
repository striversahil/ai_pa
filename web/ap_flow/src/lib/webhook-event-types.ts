export const WEBHOOK_EVENT_TYPES = [
  "lead.created",
  "lead.updated",
  "conversation.created",
  "message.inbound",
  "message.outbound",
  "message.status_updated",
  "campaign.status_changed",
  "template.status_changed",
  "email.campaign_status_changed",
  "email.event",
  "marketplace.lead_ingested",
  "tracking.lead_created",
  "schedule.created",
  "schedule.updated",
  "schedule.cancelled",
  "schedule.paused",
  "schedule.resumed",
  "schedule.executed",
  "schedule.failed",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];
