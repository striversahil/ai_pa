export interface MetaConfig {
  wabaId: string;
  phoneNumberId: string;
  appId: string;
  graphVersion: string;
  accessToken: string;
  appSecret: string;
  verifyToken: string;
}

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
}

export type ConversationMode = "AUTO" | "HUMAN";
export type MessageDirection = "INBOUND" | "OUTBOUND";
export type MessageStatus = "RECEIVED" | "PENDING" | "SENT" | "DELIVERED" | "READ" | "FAILED";

export interface ConversationRecord {
  id: string;
  phone: string;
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
}

export type InboxFilter = "all" | "unread" | "open" | "needs_template";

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
