"use client";

// work/useWork.ts — the Work engine's data hooks.
//
// `useWorkQueue` reads one scoped view (My · Team · Department · Founder) and
// refreshes on the `tasks` live hint the transition route broadcasts plus a slow
// poll as the Pages safety net. `useTaskTransition` drives the lifecycle via
// `POST /api/work/actions/:id/transition` (illegal moves answer 409).
import { useCallback, useState } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { fetchWorkQueue, transitionTask } from "./api";
import type { TaskStatus, WorkView } from "./types";

const POLL_MS = 30_000;

export function useWorkQueue(view: WorkView = "my") {
  return useLiveQuery(() => fetchWorkQueue(view), {
    events: ["tasks", "data-changed"],
    deps: [view],
    pollMs: POLL_MS,
  });
}

export function useTaskTransition() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (id: string, to: TaskStatus, onDone?: () => void) => {
    setBusyId(id);
    setError(null);
    try {
      await transitionTask(id, to);
      onDone?.();
    } catch (e: any) {
      setError(String(e?.message ?? "Could not update the task."));
    } finally {
      setBusyId(null);
    }
  }, []);
  return { busyId, error, transition: run };
}
