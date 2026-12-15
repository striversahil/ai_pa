// notifications/levels.ts — the bell's fallback palette (PURE).
//
// The server owns the live palette (Setting `notifications:levels`, returned in
// `GET /api/notifications`). This is only the first-paint fallback so the bell
// and the toasts can render colours before the first payload arrives.
//
// mirror: founder-os_backend/src/modules/inbox/levels.ts (DEFAULT_LEVELS).
// Guarded by scripts/guards/notifications.test.mjs — change both together.
import type { NotificationLevelDef } from "./types";

export const DEFAULT_LEVELS: readonly NotificationLevelDef[] = [
  { level: 1, colorName: "Green", hexColor: "#2E7D32", label: "Normal / Resolved", description: "Everything is operating normally, or a previous issue has been fixed." },
  { level: 2, colorName: "Light Green", hexColor: "#689F38", label: "Info / Low", description: "A minor update or routine event occurred." },
  { level: 3, colorName: "Yellow", hexColor: "#FBC02D", label: "Warning / Moderate", description: "An unusual spike or minor issue is detected." },
  { level: 4, colorName: "Orange", hexColor: "#F57C00", label: "High / Major", description: "A significant problem is affecting users or operations." },
  { level: 5, colorName: "Dark Red", hexColor: "#B71C1C", label: "Critical / Severe", description: "Total outage, security breach, or emergency." },
];