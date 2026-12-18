"use client";

// components/work/TaskPanel.tsx — the My Work task list (§8.4, §11.2).
//
// Mounted lazily inside the notification drawer's Tasks tab, so it fetches only
// when the panel is actually opened. Reads `/api/work/queue?view=my`, drives the
// lifecycle through the transition route, and ticks once a minute so the
// deadline filler stays truthful while the panel stays open.
import React, { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { useTaskTransition, useWorkQueue } from "@/work/useWork";
import { TaskCard } from "./TaskCard";

export function TaskPanel() {
  const query = useWorkQueue("my");
  const { busyId, error: actionError, transition } = useTaskTransition();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const tasks = query.data?.actions ?? [];

  if (query.loading && !query.data) {
    return (
      <div className="space-y-2 p-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );
  }
  if (query.error && !query.data) {
    return (
      <div className="p-4">
        <ErrorState message="Could not load your work queue." onRetry={query.refresh} />
      </div>
    );
  }
  if (tasks.length === 0) {
    return (
      <div className="p-4">
        <EmptyState
          icon={<CheckCircle2 size={22} />}
          title="No open tasks"
          description="Work a cover rule assigns to you lands here — acknowledge it, start it, or mark it done. Nothing is waiting on you right now."
        />
      </div>
    );
  }

  return (
    <div>
      <p className="border-b border-[var(--border-card)] px-4 py-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
        {tasks.length === 1 ? "1 open task" : `${tasks.length} open tasks`}
      </p>
      {actionError ? (
        <p className="border-b border-[var(--border-card)] bg-[color-mix(in_srgb,var(--color-danger)_10%,transparent)] px-4 py-2 text-[11px] font-medium text-[var(--color-danger)]">
          {actionError}
        </p>
      ) : null}
      <ul className="divide-y divide-[var(--border-card)]">
        {tasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            now={now}
            busy={busyId === task.id}
            onTransition={(to) => transition(task.id, to, query.refresh)}
          />
        ))}
      </ul>
    </div>
  );
}
