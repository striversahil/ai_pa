import type { Channel } from "./types";

export interface LeadSourceMapping {
  externalId?: string;
  name?: string;
  phone?: string;
  email?: string;
  company?: string;
  message?: string;
  title?: string;
  occurredAt?: string;
}

export interface CustomSourceConfig {
  secretEnc?: string | null;
  allowedIps?: string[];
  mapping?: LeadSourceMapping;
  preset?: string;
  description?: string;
  cors?: boolean;
  dedupeWindowMinutes?: number;
  lastPushAt?: string | null;
  pushFailures?: number;
  archivedAt?: string | null;
}

export interface PublicLeadSource {
  id: string;
  name: string;
  description: string;
  channel: Channel;
  provider: string;
  isCustom: boolean;
  enabled: boolean;
  archived: boolean;
  webhookUrl: string | null;
  preset: string;
  mapping: LeadSourceMapping;
  allowedIps: string[];
  cors: boolean;
  dedupeWindowMinutes: number;
  leadCount: number;
  lastReceivedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeadSourceInput {
  name?: string;
  description?: string;
  preset?: string;
  mapping?: LeadSourceMapping;
  allowedIps?: string | string[];
  cors?: boolean;
  dedupeWindowMinutes?: number;
  enabled?: boolean;
}

export interface CustomLeadPreview {
  ok: boolean;
  contact: {
    name: string;
    phone: string;
    email: string;
    company: string;
  };
  title: string;
  description: string;
  externalId: string | null;
  occurredAt: string | null;
  warnings: string[];
}

export interface NormalizedCustomPushItem {
  externalId: string | null;
  title: string;
  description: string;
  contact: {
    name: string | null;
    phone: string | null;
    email: string | null;
    company: string | null;
  };
  occurredAt: string | null;
  payload: Record<string, unknown>;
}
