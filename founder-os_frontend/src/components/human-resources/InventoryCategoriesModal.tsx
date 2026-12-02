"use client";

// Manage the inventory board columns: add, rename, pin as a board column and
// remove. A category that still holds items is never orphaned — removal asks
// which category the items move to first (server re-homes them atomically).
import React, { useState } from "react";
import Modal from "../Modal";
import type { HrInventoryCategory } from "@/hr/types";
import {
  createInventoryCategory, removeInventoryCategory, renameInventoryCategory,
  setInventoryCategoryBoard,
} from "@/hr/api";

export default function InventoryCategoriesModal({ categories, onClose, onChanged }: {
  categories: readonly HrInventoryCategory[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string; count: number; moveTo: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, close?: boolean) => {
    setBusy(true); setErr(null);
    try {
      await fn();
      onChanged();
      if (close) onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong");
    } finally { setBusy(false); }
  };

  const add = () => {
    const value = name.trim();
    if (!value) { setErr("Give the category a name"); return; }
    run(async () => { await createInventoryCategory(value); setName(""); });
  };

  const saveRename = () => {
    if (!editing) return;
    const target = editing;
    const value = target.name.trim();
    if (!value) { setErr("Give the category a name"); return; }
    run(async () => { await renameInventoryCategory(target.id, value); setEditing(null); });
  };

  const confirmRemove = () => {
    if (!removing) return;
    const target = removing;
    if (target.count > 0 && !target.moveTo) { setErr("Pick the category to move these items to"); return; }
    run(async () => {
      await removeInventoryCategory(target.id, target.count > 0 ? target.moveTo : null);
      setRemoving(null);
    });
  };

  const field = "w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-indigo-500";
  const moves = categories.filter((c) => c.id !== removing?.id && c.active);

  return (
    <Modal title="Inventory categories" subtitle="Each category is one column on the inventory board. Renaming updates every item under it." onClose={onClose}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500">New category</label>
          <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
            placeholder="e.g. Pantry, Housekeeping supplies" className={field} />
        </div>
        <button onClick={add} disabled={busy || !name.trim()} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50">Add category</button>
      </div>

      {err && <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">{err}</div>}

      <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        {categories.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-zinc-500">No categories yet — add the first one above.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {categories.map((c) => (
              <li key={c.id} className="space-y-2 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  {editing?.id === c.id ? (
                    <input value={editing.name} onChange={(e) => setEditing({ id: c.id, name: e.target.value })}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveRename(); } }} className={`${field} max-w-[240px] flex-1`} autoFocus />
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-sm font-bold text-zinc-800 dark:text-zinc-100">{c.name}</span>
                  )}
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-500 dark:bg-zinc-800">
                    {c.itemCount} {c.itemCount === 1 ? "item" : "items"}
                  </span>
                  <label className="flex items-center gap-1 text-[10px] font-semibold text-zinc-500">
                    <input type="checkbox" checked={c.isBoard} disabled={busy}
                      onChange={(e) => run(() => setInventoryCategoryBoard(c.id, e.target.checked))} className="accent-indigo-600" />
                    Board
                  </label>
                  {editing?.id === c.id ? (
                    <>
                      <button onClick={saveRename} disabled={busy} className="rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50">Save</button>
                      <button onClick={() => setEditing(null)} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">Cancel</button>
                    </>
                  ) : (
                    <>
                      <button onClick={() => setEditing({ id: c.id, name: c.name })} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">Rename</button>
                      <button onClick={() => setRemoving({ id: c.id, name: c.name, count: c.itemCount, moveTo: "" })} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10">Remove</button>
                    </>
                  )}
                </div>
                {removing?.id === c.id && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-2 space-y-2">
                    <p className="text-[11px] text-rose-600 dark:text-rose-400">
                      {c.itemCount === 0
                        ? <>Remove <b>{c.name}</b>? No items use it.</>
                        : <>{c.itemCount} {c.itemCount === 1 ? "item is" : "items are"} filed under <b>{c.name}</b>. Pick where they should go:</>}
                    </p>
                    {c.itemCount > 0 && (
                      <select value={removing?.moveTo ?? ""} onChange={(e) => setRemoving({ ...removing!, moveTo: e.target.value })} className={field}>
                        <option value="">Move items to…</option>
                        {moves.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </select>
                    )}
                    <div className="flex justify-end gap-2">
                      <button onClick={() => setRemoving(null)} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">Cancel</button>
                      <button onClick={confirmRemove} disabled={busy || (c.itemCount > 0 && !removing?.moveTo)} className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50">
                        {c.itemCount > 0 ? "Move items & remove" : "Remove"}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex justify-end">
        <button onClick={onClose} className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">Done</button>
      </div>
    </Modal>
  );
}
