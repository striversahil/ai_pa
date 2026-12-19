import type { ScheduleKind } from "./types";

export interface ScheduleKindInfo {
  kind: ScheduleKind;
  label: string;
  description: string;
  supportsRecurrence: boolean;
  target: "campaign" | "email_campaign" | "none";
  payloadExample: Record<string, unknown>;
  payloadFields: string[];
}

export const SCHEDULE_KINDS: ScheduleKindInfo[] = [
  {
    kind: "whatsapp.message",
    label: "WhatsApp message",
    description:
      "Send a direct WhatsApp message (text, template, media, interactive, location, contacts or reaction). Recurring schedules are best used with approved templates.",
    supportsRecurrence: true,
    target: "none",
    payloadExample: {
      to: "+919876543210",
      type: "template",
      templateName: "order_update",
      language: "en_US",
      params: { "1": "Aarav" },
    },
    payloadFields: [
      "to",
      "type (text|template|image|video|document|audio|sticker|interactive|location|contacts|reaction)",
      "text | templateId | templateName+language | mediaUrl+mediaType | interactive | latitude+longitude | contacts | messageId+emoji",
      "params",
      "mediaUrl",
    ],
  },
  {
    kind: "whatsapp.campaign.action",
    label: "WhatsApp campaign action",
    description: "Start, pause, resume or cancel an existing WhatsApp campaign at a scheduled time.",
    supportsRecurrence: false,
    target: "campaign",
    payloadExample: { action: "start" },
    payloadFields: ["action (start|pause|resume|cancel)"],
  },
  {
    kind: "email.campaign.action",
    label: "Email campaign action",
    description:
      "Start, pause, resume or cancel an email campaign. Recurring schedules are supported only for action=start on a DRAFT campaign; each run clones the draft and starts the clone.",
    supportsRecurrence: true,
    target: "email_campaign",
    payloadExample: { action: "start" },
    payloadFields: ["action (start|pause|resume|cancel)"],
  },
  {
    kind: "ads.status",
    label: "Meta Ads entity status",
    description: "Pause or activate a Meta campaign, ad set or ad.",
    supportsRecurrence: false,
    target: "none",
    payloadExample: { level: "adset", id: "23845...", status: "ACTIVE" },
    payloadFields: ["level (campaign|adset|ad)", "id (Meta object id)", "status (ACTIVE|PAUSED)"],
  },
  {
    kind: "ads.hierarchy.status",
    label: "Meta Ads hierarchy status",
    description: "Pause or activate the campaign, ad set and ad created together by Meta Ads setup.",
    supportsRecurrence: false,
    target: "none",
    payloadExample: { campaignId: "120...", adsetId: "238...", adId: "239...", status: "ACTIVE" },
    payloadFields: ["campaignId", "adsetId", "adId", "status (ACTIVE|PAUSED)"],
  },
];

export function scheduleKindInfo(kind: string): ScheduleKindInfo | null {
  return SCHEDULE_KINDS.find((item) => item.kind === kind) || null;
}
