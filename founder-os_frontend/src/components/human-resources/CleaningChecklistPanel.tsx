"use client";

// Utility → Cleaning checklist. One recurring task list; every tick is stored
// per date, so today's list starts fresh every morning and past days stay
// readable by picking another date.
import React, { useState } from "react";
import Modal from "../Modal";
import ConfirmDialog from "../ui/ConfirmDialog";
import { useLiveDashboard } from "@/hooks/useLiveData";
import {
  deleteCleaningTask, fetchCleaningBoard, saveCleaningTask, setCleaningMark,
} from "@/hr/api";
import { dateLabel, isSunday, shiftDate, todayIST } from "@/hr/format";
import type { HrCleaningTask } from "@/hr/types";

const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950";
const label = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500";

function TaskModal({ task, onClose, onSaved }: {
  task: HrCleaningTask | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = !!task;
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [active, setActive] = useState(task?.active !== false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setErr("Task title is required."); return; }
    setBusy(true); setErr(null);
    try {
      await saveCleaningTask({ title: title.trim(), description: description.trim(), active }, task?.id);
      onSaved();
      onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Save failed");
    } finally { setBusy(false); }
  };

  return (
    <Modal title={editing ? "Edit cleaning task" : "Add cleaning task"} subtitle="Repeats every day on the checklist" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div><label className={label}>Task</label><input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={160} placeholder="e.g. Sweep the reception area" className={field} /></div>
        <div><label className={label}>Note (optional)</label><input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="Any extra instruction" className={field} /></div>
        <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Active on the daily checklist
        </label>
        {err && <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs font-semibold text-rose-500">{err}</div>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-300">Cancel</button>
          <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-50">{busy ? "Saving…" : editing ? "Save task" : "Add task"}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function CleaningChecklistPanel({ canManage }: { canManage: boolean }) {
  const [date, setDate] = useState(todayIST());
  const dash = useLiveDashboard(() => fetchCleaningBoard(date), { events: ["human-resources"], deps: [date], pollMs: 60000 });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modal, setModal] = useState<{ task: HrCleaningTask | null } | null>(null);
  const [pending, setPending] = useState<HrCleaningTask | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const board = dash.data;
  const tasks = board?.tasks ?? [];
  const total = board?.summary.total ?? 0;
  const done = board?.summary.done ?? 0;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const isToday = date === todayIST();

  const toggle = async (task: HrCleaningTask) => {
    setBusyId(task.id); setErr(null);
    try {
      await setCleaningMark(task.id, date, !task.done);
      dash.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Update failed");
    } finally { setBusyId(null); }
  };

  const remove = async () => {
    if (!pending) return;
    setBusy(true); setErr(null);
    try {
      await deleteCleaningTask(pending.id);
      setPending(null);
      dash.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Delete failed");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button onClick={() => setDate(shiftDate(date, -1))} title="Previous day" className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-bold text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">←</button>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950" />
          <button onClick={() => setDate(shiftDate(date, 1))} title="Next day" className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-bold text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">→</button>
          {!isToday && <button onClick={() => setDate(todayIST())} className="rounded-lg bg-zinc-100 px-2.5 py-1.5 text-xs font-bold text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700">Today</button>}
          <span className="ml-1 text-xs font-semibold text-zinc-500">{dateLabel(date)}{isSunday(date) ? " · Sunday" : ""}{isToday ? " · Today" : ""}</span>
        </div>
        {canManage && (
          <button onClick={() => { setErr(null); setModal({ task: null }); }} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500">+ Add task</button>
        )}
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold">Daily progress</span>
          <span className="font-extrabold">{done} / {total} done</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
          <div className={"h-full rounded-full transition-all " + (total > 0 && pct === 100 ? "bg-emerald-500" : "bg-indigo-500")} style={{ width: pct + "%" }} />
        </div>
        <p className="mt-1.5 text-[10px] text-zinc-500">The checklist repeats every day — ticks are saved for the selected date only.</p>
      </div>

      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">{err}</div>}
      {dash.loading && !board && <div className="py-10 text-center text-sm text-zinc-500 animate-pulse">Loading checklist…</div>}
      {Boolean(dash.error) && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">Failed to load: {String(dash.error)}</div>}

      {board && tasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 px-3 py-10 text-center text-xs text-zinc-500 dark:border-zinc-800">
          {canManage ? "No cleaning tasks yet. Add the first task." : "No cleaning tasks yet."}
        </div>
      ) : (
        <ul className="space-y-1.5">
          {tasks.map((task) => (
            <li key={task.id} className={"flex items-start gap-3 rounded-xl border p-3 transition " + (task.done ? "border-emerald-500/30 bg-emerald-500/5" : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950") + (task.active ? "" : " opacity-60")}>
              <button
                type="button"
                role="switch"
                aria-checked={task.done}
                aria-label={(task.done ? "Mark not done: " : "Mark done: ") + task.title}
                disabled={busyId === task.id || !task.active}
                onClick={() => toggle(task)}
                className={"mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 " + (task.done ? "border-emerald-500 bg-emerald-500" : "border-zinc-300 bg-zinc-200 dark:border-zinc-600 dark:bg-zinc-700")}
              >
                <span className={"mx-0.5 h-4.5 w-4.5 rounded-full bg-white shadow transition-transform " + (task.done ? "translate-x-[20px]" : "translate-x-0")} style={{ height: 18, width: 18 }} />
              </button>
              <div className="min-w-0 flex-1">
                <div className={"text-sm font-bold " + (task.done ? "text-emerald-700 line-through dark:text-emerald-400" : "")}>{task.title}</div>
                {task.description && <div className="mt-0.5 text-[11px] text-zinc-500">{task.description}</div>}
                <div className="mt-0.5 text-[10px] text-zinc-400">
                  {!task.active ? "Inactive · " : ""}{task.done ? `Done${task.markedBy ? " by " + task.markedBy : ""}` : "Not done yet"}
                </div>
              </div>
              {canManage && (
                <div className="flex shrink-0 gap-1">
                  <button onClick={() => { setErr(null); setModal({ task }); }} className="rounded-md px-2 py-1 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">Edit</button>
                  <button onClick={() => { setErr(null); setPending(task); }} className="rounded-md px-2 py-1 text-[10px] font-semibold text-rose-500 hover:bg-rose-500/10">Delete</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {modal && <TaskModal task={modal.task} onClose={() => setModal(null)} onSaved={() => dash.refresh()} />}
      <ConfirmDialog
        open={!!pending}
        title="Delete cleaning task?"
        message={<>Delete <b>{pending?.title}</b> from the daily checklist? Past tick history for it is removed too.</>}
        confirmLabel="Delete"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
