// notifications/types.ts — the bell's wire types (frontend mirror of
// `founder-os_backend/src/modules/inbox/types.ts`).
//
// Everything the retired engine needed — rules, cadence, thresholds, settings,
// the AI schema — is gone with it (P3-8). What remains is the inbox item plus
// the 1..5 palette that colours it.
export interface NotificationLevelDef {
  level: number;
  colorName: string;
  hexColor: string;
  label: string;
  description: string;
}

export interface NotificationPanelItem {
  id: string;
  title: string;
  body: string;
  level: number;
  colorHex: string;
  colorName: string;
  levelLabel: string;
  /** Always "" now — the bell labels an empty rule as "system". */
  ruleKey: string;
  /** Always null now (the engine that wrote a metric value is retired). */
  value: number | null;
  createdAt: string;
  status: "QUEUED" | "READ";
  sentAt: string | null;
  entityType: string | null;
  entityId: string | null;
}

export interface NotificationsPayload {
  notifications: NotificationPanelItem[];
  unread: number;
  levels: NotificationLevelDef[];
  employeeKey?: string;
  canAuthor?: boolean;
  limit?: number;
  unlinked?: boolean;
}