"use client";

import { Badge } from "@/components/ui";
import type { CaptureStage } from "@/lead-engine/types";

/** The only three Lead Engine stages: New · Qualified · Unqualified. */
export default function LeadStageChip({ stage }: { stage: CaptureStage | "" | string }) {
  if (stage === "qualified") return <Badge tone="success">Qualified</Badge>;
  if (stage === "unqualified") return <Badge tone="neutral">Unqualified</Badge>;
  return <Badge tone="info">New</Badge>;
}
