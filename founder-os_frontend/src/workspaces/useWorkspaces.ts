"use client";

// The viewer's workspaces — ONE live query shared by the sidebar, the session
// grid and the page access guard (replaces two separate /api/automations reads).
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import { useAuth } from "@/auth/AuthContext";
import { fetchWorkspaces, type WorkspaceSummary } from "./api";

export function useWorkspaces(): { workspaces: WorkspaceSummary[]; loading: boolean } {
  const { me } = useAuth();
  // Keyed by identity so root "view as" cannot reuse the previous person's list;
  // every caller (sidebar, session grid, access guard) shares ONE request.
  const q = useSharedLiveQuery<WorkspaceSummary[]>(
    `workspaces:${me?.user?.id ?? ""}`,
    async () => (me ? fetchWorkspaces() : []),
    { events: ["automation", "automations", "human-resources", "telecalling"], staleMs: 30_000 },
  );
  return { workspaces: q.data ?? [], loading: q.loading };
}
