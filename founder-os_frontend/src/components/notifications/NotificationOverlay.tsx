"use client";

// NotificationOverlay — mounts the toast stack, the always-on FAB and the bell
// panel ONCE for the whole app (inside NotificationProvider, after the login
// gate). Keeping it a separate component means page.tsx only ever wraps
// children; the bell itself lives in the Sidebar/header and reads the same
// context, and the FAB gives every screen a bottom-right entry (§11.2).
import React from "react";
import { NotificationToasts } from "./NotificationToasts";
import { NotificationDrawer } from "./NotificationDrawer";
import { NotificationFab } from "./NotificationFab";

export function NotificationOverlay() {
  return (
    <>
      <NotificationToasts />
      <NotificationFab />
      <NotificationDrawer />
    </>
  );
}