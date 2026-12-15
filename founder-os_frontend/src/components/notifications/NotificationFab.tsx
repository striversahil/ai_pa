"use client";

// NotificationFab — the always-on bottom-right entry to notifications + tasks
// (OPERATIONS_PLATFORM_PLAN.md §11.2). Presented on every screen, inside the
// ONE NotificationProvider tree. It never fetches: it reads the shared store
// (server-owned unread count) and opens the drawer. Critical (level ≥ 4) work
// pulses so it cannot be missed.
import React from "react";
import { Bell } from "lucide-react";
import { useNotifications } from "@/notifications/NotificationProvider";

export function NotificationFab() {
  const { unread, items, openPanel } = useNotifications();
  const critical = items.some((n) => n.status === "QUEUED" && Number(n.level) >= 4);
  const label = unread > 0 ? `Notifications — ${unread} unread` : "Notifications";
  return (
    <button
      type="button"
      onClick={openPanel}
      aria-label={label}
      title={label}
      className={`fixed bottom-5 right-5 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg transition hover:bg-indigo-500 ${critical ? "animate-pulse ring-2 ring-rose-400" : ""}`}
    >
      <Bell className="h-5 w-5" />
      {unread > 0 && (
        <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </button>
  );
}