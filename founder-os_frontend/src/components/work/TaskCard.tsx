"use client";

// components/work/TaskCard.tsx — one task card (§11.2).
//
// Shows, at minimum: the task id, title + entity, the deadline with a
// time-based filler ("2h 14m left" / "1h 40m overdue"), the current status
// chip and the assignee. The owner gets the legal next moves from the same
// backend state machine; the card never guesses a transition.
import React from "react";
import { Badge, Button } from "@/components/ui";
import { nextStatuses, timeLeft } from "@/work/format";
import type { TaskStatus, WorkAction } from "@/work/types";
import { TaskStatusBadge } from "./TaskStatusBadge";

function entityLabel(task: WorkAction): string | null {
  if (!task.entityType && !task.entityId) return null;
  return [task.entityType, task.entityId].filter(Boolean).join(" · ");
}

export function TaskCard({
  task,
  now,
  busy,
  onTransition,
}: {
  task: WorkAction;
  now: number;
  busy: boolean;
  onTransition: (to: TaskStatus) => void;
}) {
  const deadline = timeLeft(task.dueAt, now);
  const moves = nextStatuses(task.status);
  const entity = entityLabel(task);

  return (
    <li className="px-4 py-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-label font-semibold text-[var(--text-primary)]" title={task.title}>
            {task.title || "(untitled task)"}
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--text-tertiary)]">
            <span className="font-mono" title={task.id}>
              {task.id.slice(0, 8)}
            </span>
            {entity ? <span className="truncate">{entity}</span> : null}
            {task.assigneeName ? <span>{task.assigneeName}</span> : null}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <TaskStatusBadge status={task.status} />
            {task.priority && task.priority !== "MEDIUM" ? (
              <Badge tone={task.priority === "HIGH" || task.priority === "CRITICAL" ? "danger" : "neutral"}>
                {task.priority}
              </Badge>
            ) : null}
            {deadline ? (
              <span
                className={`text-[10px] font-semibold tabular-nums ${
                  deadline.overdue ? "text-[var(--color-danger)]" : "text-[var(--text-tertiary)]"
                }`}
              >
                {deadline.text}
              </span>
            ) : null}
          </div>
        </div>
      </div>
      {moves.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {moves.map((m) => (
            <Button
              key={m.to}
              size="sm"
              variant={m.to === "DONE" ? "primary" : "ghost"}
              disabled={busy}
              onClick={() => onTransition(m.to)}
            >
              {m.label}
            </Button>
          ))}
        </div>
      ) : null}
    </li>
  );
}
