"use client";

// useLeadFollowups — one capture lead's follow-up thread with optimistic add.
import { useCallback } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { LEAD_EVENTS, addLeadFollowup, fetchLeadFollowups } from "./api";
import type { AddFollowupInput } from "./api";
import type { CaptureFollowup } from "./types";

export function useLeadFollowups(leadId: string) {
  const query = useLiveQuery<{ followups: CaptureFollowup[] }>(
    useCallback(() => fetchLeadFollowups(leadId), [leadId]),
    { events: LEAD_EVENTS, deps: [leadId] },
  );
  const { setData, refresh } = query;
  const followups = query.data?.followups ?? [];

  const add = useCallback(async (input: AddFollowupInput) => {
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const temp: CaptureFollowup = {
      id: tempId, leadId, authorId: "", authorName: "You",
      text: String(input.text ?? "").trim(),
      nextFollowUpAt: String(input.nextFollowUpAt ?? ""),
      attachments: input.attachments ?? [],
      enquiryCommentId: "", createdAt: new Date().toISOString(),
    };
    setData((prev) => ({ followups: [...(prev?.followups ?? []), temp] }));
    try {
      const r = await addLeadFollowup(leadId, input);
      setData((prev) => ({
        followups: (prev?.followups ?? []).map((f) => (f.id === tempId ? r.followup : f)),
      }));
      refresh();
      return r;
    } catch (e) {
      setData((prev) => ({ followups: (prev?.followups ?? []).filter((f) => f.id !== tempId) }));
      throw e;
    }
  }, [leadId, setData, refresh]);

  return { followups, loading: query.loading, error: query.error, add, refresh };
}
