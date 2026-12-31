export interface MetaConfig {
  wabaId: string;
  phoneNumberId: string;
  appId: string;
  graphVersion: string;
  accessToken: string;
  appSecret: string;
  verifyToken: string;
}

import type { PublicMetaAdsSettings } from "./ads-types";
import type { PublicEmailSettings } from "./email-types";

export interface SendingSettings {
  defaultCountry: string;
  maxRate: number;
}

export interface PublicSettings {
  meta: {
    wabaId: string;
    phoneNumberId: string;
    appId: string;
    graphVersion: string;
    hasToken: boolean;
    hasAppSecret: boolean;
    verifyToken: string;
    tokenPreview: string;
  };
  metaAds: PublicMetaAdsSettings;
  email: PublicEmailSettings;
  sending: SendingSettings;
}

export type TemplateStatus =
  | "DRAFT"
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "PAUSED"
  | "DISABLED";

export type TemplateCategory = "MARKETING" | "UTILITY";
export type HeaderType = "NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT";

export type ButtonType = "QUICK_REPLY" | "URL" | "PHONE_NUMBER" | "COPY_CODE";

export interface TemplateButton {
  type: ButtonType;
  text: string;
  url?: string;
  phone_number?: string;
  example?: string;
}

export interface TemplateRecord {
  id: string;
  meta_id: string | null;
  name: string;
  language: string;
  category: TemplateCategory;
  header_type: HeaderType;
  header_text: string | null;
  header_media_url: string | null;
  body_text: string;
  footer_text: string | null;
  buttons: TemplateButton[];
  samples: Record<string, string>;
  status: TemplateStatus;
  rejection_reason: string | null;
  quality: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TemplateEvent {
  id: string;
  template_id: string;
  status: string;
  note: string | null;
  created_at: string;
}

export interface ImportRecord {
  id: string;
  filename: string;
  headers: string[];
  mapping: ColumnMapping;
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  suppressed_rows: number;
  template_id: string | null;
  errors?: Array<{ row_number: number; error: string }>;
  created_at: string;
}

export interface ColumnMapping {
  phone: string;
  vars: Record<string, string>;
  media?: string;
  optIn?: string;
}

export interface ImportRowPreview {
  row_number: number;
  phone: string | null;
  params: Record<string, string>;
  media_url: string | null;
  status: "VALID" | "INVALID" | "SUPPRESSED";
  error: string | null;
}

export interface ImportSummary {
  import: ImportRecord;
  preview: ImportRowPreview[];
  errors: Array<{ row_number: number; error: string }>;
}

export interface CampaignRecord {
  id: string;
  name: string;
  template_id: string;
  import_id: string | null;
  status: "DRAFT" | "QUEUED" | "RUNNING" | "PAUSED" | "COMPLETED" | "FAILED" | "CANCELLED";
  rate: number;
  total_count: number;
  sent_count: number;
  delivered_count: number;
  read_count: number;
  failed_count: number;
  skipped_count: number;
  estimated_cost: string | number;
  error: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
  template_name?: string;
  category?: TemplateCategory;
}

export interface CampaignRecipient {
  id: string;
  campaign_id: string;
  row_number: number;
  phone: string;
  params: Record<string, string>;
  media_url: string | null;
  status: string;
  wamid: string | null;
  error_code: string | null;
  error_message: string | null;
  attempts: number;
  updated_at: string;
  conversation_id?: string | null;
  contact_id?: string | null;
  message_id?: string | null;
  sent_at?: string | null;
}

export interface LeadAttributionRecord {
  kind: "whatsapp" | "meta" | "email" | "none";
  channelLabel: string;
  campaignId: string | null;
  campaignName: string;
  adId: string | null;
  adName: string;
  templateId: string | null;
  templateName: string;
  subject: string;
  sentAt: string | null;
  matchedBy: string;
  messageId: string | null;
  wamid: string | null;
  conversationId: string | null;
  details?: Record<string, unknown>;
}

export type ConversationMode = "AUTO" | "HUMAN";
export type MessageDirection = "INBOUND" | "OUTBOUND";
export type MessageStatus = "RECEIVED" | "PENDING" | "SENT" | "DELIVERED" | "READ" | "FAILED";

export type Channel =
  | "WHATSAPP"
  | "EMAIL"
  | "INDIAMART"
  | "TRADEINDIA"
  | "ALIBABA"
  | "JUSTDIAL"
  | "META_ADS"
  | "WEB"
  | "MANUAL"
  | "OTHER";

export type LeadStatus = "NEW" | "CONTACTED" | "QUALIFIED" | "QUOTED" | "WON" | "LOST" | "SPAM";
export type LeadPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export interface ContactRecord {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContactIdentityRecord {
  id: string;
  contact_id: string;
  channel: Channel;
  identifier: string;
  display_name: string | null;
  created_at: string;
}

export interface LeadSourceRecord {
  id: string;
  channel: Channel;
  provider: string;
  name: string;
  enabled: boolean;
  config: Record<string, unknown>;
  last_synced_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadRecord {
  id: string;
  contact_id: string;
  source_id: string | null;
  conversation_id: string | null;
  external_id: string | null;
  title: string | null;
  description: string | null;
  status: LeadStatus;
  priority: LeadPriority;
  assignee: string | null;
  value: number | null;
  currency: string;
  tags: string[];
  payload: Record<string, unknown>;
  last_activity_at: string | null;
  created_at: string;
  updated_at: string;
  contact_name?: string | null;
  contact_company?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  source_name?: string | null;
  channel?: Channel | null;
  assignee_name?: string | null;
  attribution?: LeadAttributionRecord | null;
}

export interface LeadEventRecord {
  id: string;
  lead_id: string;
  contact_id: string | null;
  conversation_id: string | null;
  type: string;
  channel: Channel | null;
  actor: string | null;
  actor_name?: string | null;
  summary: string | null;
  detail: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface LeadTimelineItem {
  id: string;
  kind: "event" | "message";
  type: string;
  summary: string;
  detail: string | null;
  actor: string | null;
  channel: Channel | null;
  direction: MessageDirection | null;
  created_at: string;
}

export interface LeadDetail {
  lead: LeadRecord;
  contact: ContactRecord | null;
  identities: ContactIdentityRecord[];
  timeline: LeadTimelineItem[];
}

export interface ConversationRecord {
  id: string;
  phone: string;
  channel: Channel;
  contact_id?: string | null;
  lead_id?: string | null;
  thread_key?: string | null;
  name: string | null;
  profile_name: string | null;
  mode: ConversationMode;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_message_direction: MessageDirection | null;
  unread_count: number;
  last_inbound_at: string | null;
  service_window_expires_at: string | null;
  created_at: string;
  updated_at: string;
  window_open?: boolean;
  opted_out?: boolean;
  contact_company?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  lead_status?: LeadStatus | null;
  lead_priority?: LeadPriority | null;
  lead_assignee?: string | null;
  lead_title?: string | null;
  source_id?: string | null;
  source_name?: string | null;
  source_channel?: Channel | null;
  assignee_name?: string | null;
  attribution?: LeadAttributionRecord | null;
}

export interface MessageRecord {
  id: string;
  conversation_id: string;
  direction: MessageDirection;
  type: string;
  body: string | null;
  template_id: string | null;
  wamid: string | null;
  status: MessageStatus;
  error_code: string | null;
  error_message: string | null;
  media_id: string | null;
  media_mime: string | null;
  raw: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  campaign_id?: string | null;
  campaign_recipient_id?: string | null;
  campaign_name?: string | null;
  template_name?: string | null;
}

export type InboxFilter = "all" | "unread" | "open" | "needs_template";

export interface InboxQuery {
  filter?: InboxFilter;
  search?: string;
  channel?: Channel | "all";
  status?: LeadStatus | "all";
  source?: string | "all";
  assignee?: string | "all" | "unassigned";
  limit?: number;
  offset?: number;
}

export interface InboxCounts {
  all: number;
  unread: number;
  open: number;
  needs_template: number;
}

export interface ConnectionInfo {
  ok: boolean;
  wabaName: string;
  wabaId: string;
  phone: string;
  phoneNumberId: string;
  verifiedName: string;
  quality: string;
  tier: string;
  status: string;
}

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: string;
}
