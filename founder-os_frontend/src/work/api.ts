// work/api.ts — the Work engine's fetches (`/api/work/*`).
//
// Components never call `fetch` directly (house rule): they go through the
// hooks in useWork.ts, which call these functions, which call the shared `api`
// client. Backend mirror: `founder-os_backend/src/worker/routes/work.ts`.
import { api } from "@/api/client";
import type { TaskStatus, TransitionResult, WorkQueue, WorkView } from "./types";

export const fetchWorkQueue = (view: WorkView = "my") =>
  api.get<WorkQueue>(`/work/queue?view=${encodeURIComponent(view)}`);

export const transitionTask = (id: string, to: TaskStatus, note?: string) =>
  api.post<TransitionResult>(`/work/actions/${encodeURIComponent(id)}/transition`, { to, note });
