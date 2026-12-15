"use client";

// components/ops-console/ClassifyDrawer.tsx — decide once, for a category (§12.2).
//
// The admin picks the OUTCOME (ignore, or notify explicit recipients) and the
// SCOPE (the whole event type, or a condition over the fields the preview shows).
// "Apply & backfill" resolves the rows already in the queue, idempotently, and
// the rule covers every future matching row. Backfill is silent: history is
// resolved, never re-notified.
//
// Outcomes offered: ignore, notify, and (Phase 4) create a real task. SLA,
// escalation and channel actions stay refused by the backend until their engines
// exist, so this form cannot promise work the system cannot do.
import React, { useEffect, useMemo, useState } from "react";
import { Button, Drawer, SearchMultiSelect, SearchSelect, type SearchOption } from "@/components/ui";
import { previewCondition, saveRule } from "@/ops/api";
import { useRecipients } from "@/ops/useOps";
import type { ClassifyTarget, CondOp, Condition, PreviewResult } from "@/ops/types";

const OPS: { value: CondOp; label: string; needsValue: boolean }[] = [
  { value: "eq", label: "equals", needsValue: true },
  { value: "neq", label: "not equal", needsValue: true },
  { value: "in", label: "is one of (comma list)", needsValue: true },
  { value: "contains", label: "contains", needsValue: true },
  { value: "gte", label: "≥", needsValue: true },
  { value: "lte", label: "≤", needsValue: true },
  { value: "exists", label: "is present", needsValue: false },
  { value: "changed", label: "changed", needsValue: false },
];

function parseValue(op: CondOp, raw: string): unknown {
  const t = raw.trim();
  if (op === "in") return t.split(",").map((s) => s.trim()).filter(Boolean).map((s) => (s !== "" && Number.isFinite(Number(s)) ? Number(s) : s));
  if (["gt", "gte", "lt", "lte"].includes(op)) return t !== "" && Number.isFinite(Number(t)) ? Number(t) : t;
  if (t !== "" && Number.isFinite(Number(t))) return Number(t);
  return t;
}

/** Field candidates: the presence strip first (stable fields), then changed fields. */
function fieldPaths(target: ClassifyTarget): string[] {
  const fromStrip = target.fields.map((f) => f.path);
  const fromChanged = target.changed.map((c) => `changes.${c.field}`);
  return [...new Set([...fromStrip, ...fromChanged])].sort();
}

export function ClassifyDrawer({ target, onClose, onSaved }: { target: ClassifyTarget; onClose: () => void; onSaved: () => void }) {
  const recipients = useRecipients();
  const paths = useMemo(() => fieldPaths(target), [target]);
  const [scope, setScope] = useState<"group" | "field">(paths.length ? "field" : "group");
  const [path, setPath] = useState(paths[0] ?? "");
  const [op, setOp] = useState<CondOp>("eq");
  const [raw, setRaw] = useState("");
  const [outcome, setOutcome] = useState<"ignore" | "notify" | "task">("notify");
  const [employeeIds, setEmployeeIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskHours, setTaskHours] = useState(24);
  const [taskPriority, setTaskPriority] = useState("MEDIUM");
  const [applyBackfill, setApplyBackfill] = useState(true);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const condition: Condition = useMemo(() => {
    if (scope === "group" || !path) return {};
    const needs = OPS.find((o) => o.value === op)?.needsValue ?? true;
    return { all: [needs ? { path, op, value: parseValue(op, raw) } : { path, op }] };
  }, [scope, path, op, raw]);

  // Live "applies to N now" preview (debounced, stale-safe).
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      previewCondition(target.eventType, condition)
        .then((r) => !cancelled && setPreview(r))
        .catch(() => !cancelled && setPreview(null));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [target.eventType, condition]);

  const options: SearchOption[] = useMemo(
    () =>
      (recipients.data?.people ?? []).map((p) => ({
        value: p.employee.id,
        label: p.employee.displayName || p.employee.name || p.employee.id,
        hint: p.employee.department ?? undefined,
      })),
    [recipients.data],
  );

  const canSave =
    !busy &&
    (outcome === "ignore" ||
      (outcome === "notify" && employeeIds.length > 0) ||
      (outcome === "task" && !!taskAssignee)) &&
    (scope === "group" || !!path);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const actions =
        outcome === "ignore"
          ? [{ kind: "ignore" as const }]
          : outcome === "task"
            ? [{
                kind: "task" as const,
                params: {
                  assigneeId: taskAssignee,
                  title: taskTitle.trim() || undefined,
                  dueInHours: Number.isFinite(taskHours) && taskHours > 0 ? taskHours : undefined,
                  priority: taskPriority,
                },
              }]
            : [{ kind: "notify" as const, params: { employeeIds, title: title.trim() || undefined, body: body.trim() || undefined } }];
      const label = scope === "group" ? target.eventType : `${target.eventType} · ${path} ${op}${raw ? ` ${raw}` : ""}`;
      await saveRule({ eventType: target.eventType, name: label.slice(0, 120), condition, actions, applyBackfill });
      onSaved();
      onClose();
    } catch (e: any) {
      setError(String(e?.message ?? "could not save the rule"));
    } finally {
      setBusy(false);
    }
  }

  const count = preview?.matched ?? target.count;

  return (
    <Drawer
      title={<span className="font-mono text-[13px]">{target.eventType}</span>}
      subtitle={`${target.entityType || "—"} · ${target.count.toLocaleString("en-IN")} rows waiting`}
      onClose={onClose}
      width="max-w-xl"
    >
      <div className="space-y-4 px-5 py-4">
        <section className="space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">Scope</p>
          <div className="flex gap-2">
            <Button size="sm" variant={scope === "group" ? "primary" : "secondary"} onClick={() => setScope("group")}>
              Whole event type
            </Button>
            <Button size="sm" variant={scope === "field" ? "primary" : "secondary"} onClick={() => setScope("field")} disabled={!paths.length}>
              By condition
            </Button>
          </div>
          {paths.length === 0 ? (
            <p className="text-[11px] text-[var(--color-warning)]">No fields were sampled for this group — a whole-type rule is the only option.</p>
          ) : null}
          {scope === "group" ? (
            <p className="text-[11px] text-[var(--text-tertiary)]">
              A broad rule for every <span className="font-mono">{target.eventType}</span> row, including payload shapes nobody has seen yet.
            </p>
          ) : (
            <div className="space-y-2 rounded-lg border border-[var(--border-card)] p-2.5">
              <select
                value={path}
                onChange={(e) => setPath(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-[11px]"
                aria-label="Field"
              >
                {paths.map((p) => {
                  const f = target.fields.find((x) => x.path === p);
                  const stable = f ? f.present >= f.total : true;
                  return (
                    <option key={p} value={p}>
                      {p}{f ? ` (${f.present}/${f.total})` : ""}{stable ? "" : " ⚠ unstable"}
                    </option>
                  );
                })}
              </select>
              <div className="flex gap-2">
                <select
                  value={op}
                  onChange={(e) => setOp(e.target.value as CondOp)}
                  className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-[11px]"
                  aria-label="Operator"
                >
                  {OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {OPS.find((o) => o.value === op)?.needsValue ? (
                  <input
                    value={raw}
                    onChange={(e) => setRaw(e.target.value)}
                    placeholder="value"
                    className="flex-1 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-[11px]"
                    aria-label="Value"
                  />
                ) : null}
              </div>
              <code className="block break-all text-[10px] text-[var(--text-secondary)]">{JSON.stringify(condition)}</code>
            </div>
          )}
        </section>

        <section className="space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">Outcome</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={outcome === "task" ? "primary" : "secondary"} onClick={() => setOutcome("task")}>Create task</Button>
            <Button size="sm" variant={outcome === "notify" ? "primary" : "secondary"} onClick={() => setOutcome("notify")}>Notify</Button>
            <Button size="sm" variant={outcome === "ignore" ? "primary" : "secondary"} onClick={() => setOutcome("ignore")}>No resolution</Button>
          </div>
          {outcome === "task" ? (
            <div className="space-y-2">
              <SearchSelect
                value={taskAssignee}
                options={options}
                onChange={setTaskAssignee}
                placeholder="Assign to…"
                clearLabel={null}
              />
              <input
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Task title (optional — defaults to the event)"
                className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-[11px]"
              />
              <div className="flex gap-2">
                <label className="flex flex-1 items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  Due in
                  <input
                    type="number"
                    min={1}
                    value={taskHours}
                    onChange={(e) => setTaskHours(Number(e.target.value))}
                    className="w-20 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-[11px]"
                  />
                  hours
                </label>
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value)}
                  className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-[11px]"
                  aria-label="Task priority"
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </select>
              </div>
              <p className="text-[11px] text-[var(--text-tertiary)]">
                Opens a real task in the assignee's My Work queue and tells them. One open task per
                event type + record, so repeats converge instead of piling up.
              </p>
            </div>
          ) : outcome === "notify" ? (
            <div className="space-y-2">
              <SearchMultiSelect
                values={employeeIds}
                options={options}
                onChange={setEmployeeIds}
                placeholder="Add recipients…"
                emptyText="Pick at least one person"
              />
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Notification title (optional)"
                className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-[11px]"
              />
              <input
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Message (optional)"
                className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-[11px]"
              />
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-tertiary)]">The category needs no resolution. It is recorded as a reversible decision you can revisit.</p>
          )}
        </section>

        <section className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface-sunken)] px-3 py-2">
          <span className="text-[11px] text-[var(--text-secondary)]">
            Applies to <strong className="tabular-nums">{count.toLocaleString("en-IN")}</strong> now, and future matching rows
            {preview ? <span className="text-[var(--text-tertiary)]"> · {preview.scanned} sampled</span> : null}.
          </span>
          <span className="flex-1" />
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <input type="checkbox" checked={applyBackfill} onChange={(e) => setApplyBackfill(e.target.checked)} />
            Apply &amp; backfill existing rows
          </label>
        </section>

        {error ? <p className="text-[11px] font-semibold text-[var(--color-danger)]">{error}</p> : null}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={!canSave}>{busy ? "Saving…" : "Save decision"}</Button>
        </div>
      </div>
    </Drawer>
  );
}