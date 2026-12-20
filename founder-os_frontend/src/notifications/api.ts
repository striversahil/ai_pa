// ─────────────────────────────────────────────────────────────────────────────
// notifications/api.ts — the INBOX fetches (the only notification fetches left).
//
// The rule console's API is retired (P3-8): coverage is authored through
// `@/ops/api` against `/api/ops/*`. Components never call fetch directly — the
// provider hook calls these, and these call the shared `api` client.
// ─────────────────────────────────────────────────────────────────────────────
import { api } from "@/api/client";
import type { NotificationsPayload } from "./types";

const PANEL_LIMIT = 200;

export async function fetchNotifications(employeeKey?: string): Promise<NotificationsPayload> {
  const pre = !employeeKey && typeof window !== "undefined"
    ? ((window as any).__fosPreload?.notifications as Promise<NotificationsPayload | null> | undefined)
    : undefined;
  if (pre) {
    delete (window as any).__fosPreload.notifications;
    const data = await pre;
    if (data) return data;
  }
  return api.get<NotificationsPayload>(
    `/notifications?status=all&limit=${PANEL_LIMIT}${employeeKey ? `&employeeKey=${encodeURIComponent(employeeKey)}` : ""}`,
  );
}

export const markNotificationRead = (id: string) => api.post<{ ok: boolean }>(`/notifications/${id}/read`);
export const markAllNotificationsRead = () => api.post<{ ok: boolean; read: number }>(`/notifications/read-all`);