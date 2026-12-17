import type { Channel } from "./types";

export type MarketplaceProvider = "indiamart" | "tradeindia" | "alibaba" | "justdial" | "generic";
export type ConnectorMode = "PUSH" | "PULL" | "EMAIL" | "IMPORT";

export interface ConnectorField {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  placeholder: string;
  help?: string;
}

export interface MarketplaceProviderInfo {
  id: MarketplaceProvider;
  sourceId: string;
  channel: Channel;
  name: string;
  description: string;
  modes: ConnectorMode[];
  approvalGated?: boolean;
  push?: { label: string };
  pull?: {
    fields: ConnectorField[];
    minMinutes: number;
    defaultEveryMinutes: number;
    maxWindowDays: number;
    historyDays?: number;
  };
  notes: string[];
}

export interface PublicConnectorField extends ConnectorField {
  hasValue: boolean;
  value: string;
}

export interface PublicConnector {
  id: string;
  provider: MarketplaceProvider;
  sourceId: string;
  channel: Channel;
  name: string;
  description: string;
  enabled: boolean;
  modes: ConnectorMode[];
  approvalGated: boolean;
  notes: string[];
  webhookUrl: string | null;
  allowedIps: string[];
  pull: {
    fields: PublicConnectorField[];
    pollEnabled: boolean;
    everyMinutes: number;
    minMinutes: number;
    backfillDays: number;
    historyDays: number;
    lastAttemptAt: string | null;
  } | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

export interface MarketplaceLead {
  externalId: string;
  title?: string | null;
  description?: string | null;
  contact: {
    name?: string | null;
    phone?: string | null;
    email?: string | null;
    company?: string | null;
  };
  occurredAt?: string | null;
  payload: Record<string, unknown>;
}
