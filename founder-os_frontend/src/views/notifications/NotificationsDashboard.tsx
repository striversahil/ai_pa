"use client";

// ─────────────────────────────────────────────────────────────────────────────
// views/notifications/NotificationsDashboard.tsx — the management console
// (/notifications), its own top-level surface.
//
// Phase 3 replaced the old SQL rule authoring console with the coverage console
// (OPERATIONS_PLATFORM_PLAN.md §12): a grouped unclassified queue, the coverage
// ledger + KPI, and the rules the dispatcher actually reads. The URL is unchanged
// because it is a stable bookmark (founder decision 2026-11-24).
// ─────────────────────────────────────────────────────────────────────────────
import React from "react";
import { OpsConsole } from "@/components/ops-console/OpsConsole";

export default function NotificationsDashboard() {
  return (
    <div className="mx-auto w-full max-w-[1400px] pb-12">
      <OpsConsole />
    </div>
  );
}