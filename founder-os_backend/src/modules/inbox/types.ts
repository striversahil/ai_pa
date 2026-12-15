// modules/inbox/types.ts — the inbox's wire shape (what the bell renders).
//
// Moved out of the retired engine's `notifications/types.ts` (P3-8): only the
// panel item and the palette survived. `ruleKey` / `value` remain in the shape
// (always '' / null now) because the bell renders "system" for them, and a
// historical row must never break the panel.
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
  /** Always '' after the engine retirement — the bell labels it "system". */
  ruleKey: string;
  /** Always null after the engine retirement. */
  value: number | null;
  createdAt: string;
  status: 'QUEUED' | 'READ';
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