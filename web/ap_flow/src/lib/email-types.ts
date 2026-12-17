export type EmailCampaignStatus =
  | "DRAFT"
  | "QUEUED"
  | "RUNNING"
  | "PAUSED"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type EmailRecipientStatus =
  | "PENDING"
  | "SENDING"
  | "SENT"
  | "DELIVERED"
  | "BOUNCED"
  | "COMPLAINED"
  | "UNSUBSCRIBED"
  | "FAILED"
  | "SKIPPED";

export interface EmailConfig {
  fromName: string;
  fromEmail: string;
  replyTo: string;
  domain: string;
  dkimSelector: string;
  footerAddress: string;
  minuteLimit: number;
  dailyLimit: number;
  warmupEnabled: boolean;
  warmupStartAt: string;
  warmupStartLimit: number;
  warmupIncrement: number;
  webhookSecret: string;
}

export interface PublicEmailSettings {
  fromName: string;
  fromEmail: string;
  replyTo: string;
  domain: string;
  dkimSelector: string;
  footerAddress: string;
  minuteLimit: number;
  dailyLimit: number;
  warmupEnabled: boolean;
  warmupStartAt: string;
  warmupStartLimit: number;
  warmupIncrement: number;
  hasWebhookSecret: boolean;
}

export interface EmailSettingsInput {
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
  domain?: string;
  dkimSelector?: string;
  footerAddress?: string;
  minuteLimit?: number;
  dailyLimit?: number;
  warmupEnabled?: boolean;
  warmupStartAt?: string;
  warmupStartLimit?: number;
  warmupIncrement?: number;
}

export interface EmailLintWarning {
  level: "warning" | "info";
  code: string;
  message: string;
}

export interface EmailCampaignRecord {
  id: string;
  name: string;
  subject: string;
  preheader: string | null;
  from_name: string | null;
  from_email: string | null;
  reply_to: string | null;
  html_body: string;
  text_body: string;
  status: EmailCampaignStatus;
  total_count: number;
  sent_count: number;
  delivered_count: number;
  bounced_count: number;
  complained_count: number;
  unsubscribed_count: number;
  failed_count: number;
  skipped_count: number;
  linter: EmailLintWarning[];
  error: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

export interface EmailRecipientRecord {
  id: string;
  campaign_id: string;
  email: string;
  name: string | null;
  contact_id: string | null;
  lead_id: string | null;
  status: EmailRecipientStatus;
  attempts: number;
  message_id: string | null;
  error_code: string | null;
  error_message: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmailSuppressionRecord {
  id: string;
  email: string;
  reason: string;
  source: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface EmailEventRecord {
  id: string;
  campaign_id: string | null;
  recipient_id: string | null;
  email: string | null;
  type: string;
  detail: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface EmailAudienceContact {
  contact_id: string;
  name: string;
  email: string;
  company: string | null;
  lead_id: string | null;
  suppressed: boolean;
  suppression_reason: string | null;
}

export interface EmailAudienceStats {
  total: number;
  eligible: number;
  suppressed: number;
}

export interface EmailSendStats {
  campaigns: number;
  active: number;
  completed: number;
  sent: number;
  delivered: number;
  bounced: number;
  complained: number;
  unsubscribed: number;
  failed: number;
  skipped: number;
  pending: number;
}

export interface EmailWarmupState {
  enabled: boolean;
  day: number;
  startAt: string;
  todayLimit: number;
  sentToday: number;
  remainingToday: number;
  minuteLimit: number;
  dailyLimit: number;
  startLimit: number;
  increment: number;
}

export interface EmailDeliverabilityCheck {
  key: "spf" | "dkim" | "dmarc";
  label: string;
  status: "pass" | "warn" | "fail" | "missing";
  message: string;
  records: string[];
  advice?: string;
}

export interface EmailDeliverabilityReport {
  checkedAt: string;
  domain: string;
  dkimSelector: string;
  checks: EmailDeliverabilityCheck[];
  warmup: EmailWarmupState;
  webhookUrl: string;
  activeSubscription: string;
}

export interface EmailOverview {
  settings: PublicEmailSettings;
  stats: EmailSendStats;
  audience: EmailAudienceStats;
  warmup: EmailWarmupState;
  campaigns: EmailCampaignRecord[];
  suppressions: EmailSuppressionRecord[];
  events: EmailEventRecord[];
}

export type EmailWebhookEventType = "BOUNCE" | "COMPLAINT" | "UNSUBSCRIBE" | "DELIVERED";

export interface NormalizedEmailEvent {
  email: string;
  type: EmailWebhookEventType;
  campaignId: string | null;
  recipientId: string | null;
  messageId: string | null;
  reason: string | null;
}
