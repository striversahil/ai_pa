"use client";

// One live source for the main Quotes tab count and the Escalated to me lane.
import { useCallback } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { QUOTE_EVENTS, fetchDelegatedToMeCount } from "./api";

export function useDelegatedToMeCount(enabled = true): number {
  const q = useLiveQuery(
    useCallback(() => (enabled ? fetchDelegatedToMeCount() : Promise.resolve({ count: 0 })), [enabled]),
    { events: QUOTE_EVENTS, deps: [enabled] },
  );
  return q.data?.count ?? 0;
}
