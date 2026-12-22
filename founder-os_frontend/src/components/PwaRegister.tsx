"use client";

import { useEffect } from "react";

// Registers the PWA service worker (offline shell + hashed asset cache).
//
// Update UI and reload policy live in AppUpdateBanner / lib/app-update.ts:
// the generated worker no longer calls skipWaiting() on install, and nothing
// reloads a tab when a new worker takes control. The old worker can install the new one in
// the background (reg.update), which waits until the user approves or a clean
// hidden/idle tab applies the update.
export default function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const refresh = () => {
      navigator.serviceWorker.getRegistration()
        .then((reg) => reg?.update().catch(() => {}))
        .catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then(() => refresh())
      .catch((e) => {
        console.warn("SW registration skipped:", e);
      });
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  return null;
}
