"use client";

// components/work/TaskStatusBadge.tsx — one chip per task status, shared by
// every work surface (the FAB My Work panel and the admin Work tab) so a status
// never means two different colours.
import React from "react";
import { Badge, type Tone } from "@/components/ui";

const STATUS_LABEL: Record<string, string> = {
  OPEN: "Open",
  ACKNOWLEDGED: "Acknowledged",
  IN_PROGRESS: "In progress",
  BLOCKED: "Blocked",
  DONE: "Done",
  CANCELLED: "Cancelled",
};

const STATUS_TONE: Record<string, Tone> = {
  OPEN: "brand",
  ACKNOWLEDGED: "info",
  IN_PROGRESS: "sky",
  BLOCKED: "danger",
  DONE: "success",
  CANCELLED: "neutral",
};

export function TaskStatusBadge({ status }: { status: string }) {
  const key = String(status ?? "").toUpperCase();
  return (
    <Badge tone={STATUS_TONE[key] ?? "neutral"} dot>
      {STATUS_LABEL[key] ?? key ?? "unknown"}
    </Badge>
  );
}

export function taskStatusLabel(status: string): string {
  const key = String(status ?? "").toUpperCase();
  return STATUS_LABEL[key] ?? key;
}
