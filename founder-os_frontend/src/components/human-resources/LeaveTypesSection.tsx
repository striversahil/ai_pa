"use client";

// Controller → Leave types: the ONE place leave types are added/renamed/
// archived. Policy allowances and leave requests read this list.
import React, { useState } from "react";
import { useLiveDashboard } from "@/hooks/useLiveData";
import { archiveLeaveType, createLeaveType, listLeaveTypes, updateLeaveType } from "@/hr/api";
import type { HrLeaveType } from "@/hr/types";

const field = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500";

function LeaveTypeRow({ type, onSaved }: { type: HrLeaveType; onSaved: () => void }) {
  const [name, setName] = useState(type.name);
  const [paid, setPaid] = useState(type.paidDefault);
  const [order, setOrder] = useState(String(type.order));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dirty = name.trim() !== type.name || paid !== type.paidDefault || Number(order) !== type.order;

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await updateLeaveType(type.id, { name: name.trim(), paidDefault: paid, order: Number(order) || 0 });
      onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : "Save failed"); }
    finally { setBusy(false); }
  };

  const toggleActive = async () => {
    setBusy(true); setErr(null);
    try {
      if (type.active !== false) await archiveLeaveType(type.id);
      else await updateLeaveType(type.id, { active: true });
      onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : "Update failed"); }
    finally { setBusy(false); }
  };

  return (
    <div className="rounded-lg border border-zinc-100 px-2.5 py-2 dark:border-zinc-800">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-zinc-500/10 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500" title="Stable code stored on leave rows and policy allowances">{type.code}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} className={field + " min-w-[160px] flex-1"} aria-label="Leave type name" />
        <select value={paid ? "paid" : "unpaid"} onChange={(e) => setPaid(e.target.value === "paid")} className={field} aria-label="Default paid or unpaid">
          <option value="paid">Paid by default</option>
          <option value="unpaid">Unpaid by default</option>
        </select>
        <input type="number" min={0} max={9999} value={order} onChange={(e) => setOrder(e.target.value)} className={field + " w-20"} aria-label="Order" title="Display order" />
        {dirty && <button type="button" onClick={() => void save()} disabled={busy} className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500 disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>}
        <button type="button" onClick={() => void toggleActive()} disabled={busy} className={"rounded-lg px-2.5 py-1.5 text-[11px] font-bold " + (type.active !== false ? "bg-zinc-100 text-zinc-500 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300" : "bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400")}>
          {type.active !== false ? "Archive" : "Restore"}
        </button>
        {type.active === false && <span className="rounded bg-zinc-500/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-zinc-500">Archived</span>}
      </div>
      {err && <p className="mt-1 text-[10px] font-semibold text-rose-500">{err}</p>}
    </div>
  );
}

export default function LeaveTypesSection() {
  const dash = useLiveDashboard(listLeaveTypes, { events: ["human-resources"], pollMs: 60000 });
  const [name, setName] = useState("");
  const [paid, setPaid] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const types = dash.data ?? [];

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setErr("Enter a leave type name"); return; }
    setBusy(true); setErr(null);
    try {
      await createLeaveType({ name: name.trim(), paidDefault: paid });
      setName("");
      setPaid(true);
      dash.refresh();
    } catch (e2) { setErr(e2 instanceof Error ? e2.message : "Could not add the leave type"); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div>
        <h4 className="text-sm font-bold">Leave types</h4>
        <p className="mt-0.5 text-[11px] text-zinc-500">
          HR owns this list here only. Policy allowances, HR leave records and employee applications read it; renaming changes the
          display name everywhere while the stable code keeps old records intact. Archiving hides a type from new requests but keeps history.
        </p>
      </div>
      <form onSubmit={add} className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-zinc-300 p-2.5 dark:border-zinc-700">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New leave type name (e.g. Comp Off)" className={field + " min-w-[200px] flex-1"} />
        <select value={paid ? "paid" : "unpaid"} onChange={(e) => setPaid(e.target.value === "paid")} className={field}>
          <option value="paid">Paid by default</option>
          <option value="unpaid">Unpaid by default</option>
        </select>
        <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500 disabled:opacity-50">{busy ? "Adding…" : "+ Add leave type"}</button>
      </form>
      {err && <p className="text-[11px] font-semibold text-rose-500">{err}</p>}
      {dash.loading && !dash.data && <p className="py-4 text-center text-xs text-zinc-500 animate-pulse">Loading leave types…</p>}
      {Boolean(dash.error) && <p className="text-xs text-rose-500">Failed to load: {String(dash.error)}</p>}
      <div className="space-y-1.5">
        {types.map((type) => <LeaveTypeRow key={type.id} type={type} onSaved={() => dash.refresh()} />)}
      </div>
    </div>
  );
}
