"use client";

// DigitalLeadAlert — bottom-right toast when ap_flow Global Inbox or Digital
// Marketing → Lead Capture creates a new Quick Capture lead. Mounted by
// SalesWorkspace so it is live anywhere in the Sales view; persists until the
// user clicks the CTA (opens Quick Capture) or Dismiss. Reuses LiveToast.
import { useState } from "react";
import { useLiveEvent } from "@/hooks/useLiveData";
import LiveToast, { type LiveToastData } from "@/components/enquiry-tracker/LiveToast";
import type { DigitalLeadSummary } from "@/lead-engine/types";

function headline(lead: DigitalLeadSummary): string {
  const line = String(lead.rawText ?? "").split("\n").map((s) => s.trim()).find(Boolean) ?? "";
  return lead.clientCompany || lead.contactName || line.slice(0, 90) || "New lead";
}

function label(lead: DigitalLeadSummary): string {
  return [lead.leadNo, lead.sourceName].filter(Boolean).join(" · ") || "Digital lead";
}

export default function DigitalLeadAlert({ onOpen }: { onOpen: () => void }) {
  const [queue, setQueue] = useState<LiveToastData[]>([]);

  useLiveEvent((e: any) => {
    if (!e || e.type !== "leads") return;
    const lead = e.digitalLead as DigitalLeadSummary | undefined;
    if (!lead || !lead.id) return;
    const item: LiveToastData = { id: lead.id, label: label(lead), title: headline(lead), kind: "digital" };
    setQueue((q) => (q.some((t) => t.id === item.id) ? q : [...q, item]));
  });

  const toast = queue[0] ?? null;
  if (!toast) return null;
  return (
    <LiveToast
      toast={toast}
      onOpen={() => { setQueue((q) => q.slice(1)); onOpen(); }}
      onDismiss={() => setQueue((q) => q.slice(1))}
    />
  );
}
