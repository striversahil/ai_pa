"use client";

// SegmentChip — the ONE Consumer / Reseller / Unclassified chip, using the
// same palette as the leaderboard (`telecalling/segment-pill.ts`). Used on
// quote cards, quote drawer header and coloured filter chips.
import React from "react";
import { segPill } from "@/telecalling/segment-pill";
import type { QuoteSegment } from "@/core-quote/types";

export function segmentLabel(segment?: string | null): string {
  if (segment === "consumer") return "Consumer";
  if (segment === "reseller") return "Reseller";
  return "Unclassified";
}

export function segmentPillClass(segment?: string | null): string {
  return segPill(segment === "consumer" || segment === "reseller" ? segment : "");
}

export default function SegmentChip({ segment, className = "" }: { segment?: QuoteSegment | string | null; className?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${segmentPillClass(segment)} ${className}`}>
      {segmentLabel(segment)}
    </span>
  );
}
