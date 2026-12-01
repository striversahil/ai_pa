"use client";

// LocationsTab.tsx — warehouses/stores/transit points and what sits in them.
import React from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { field, ghostBtn, iconBtn, label, primaryBtn } from "@/components/ui/tokens";
import { stockApi } from "@/stock/api";
import { useStockLocations } from "@/stock/hooks";
import { money, fmtQty } from "@/stock/format";
import type { StockLocationSummary } from "@/stock/types";
import { Empty, ErrorLine, Pill } from "./shared";

const KINDS = ["warehouse", "store", "transit", "scrap"];

export function LocationsTab({ canEdit }: { canEdit: boolean }) {
  const { data, refresh, loading } = useStockLocations();
  const rows = data?.rows ?? [];
  const [draft, setDraft] = React.useState({ name: "", code: "", kind: "warehouse", notes: "" });
  const [editing, setEditing] = React.useState<StockLocationSummary | null>(null);
  const [retiring, setRetiring] = React.useState<StockLocationSummary | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");

  const create = async () => {
    setBusy(true); setErr("");
    try {
      await stockApi.createLocation(draft);
      setDraft({ name: "", code: "", kind: "warehouse", notes: "" });
      refresh();
    } catch (e: any) { setErr(String(e?.message ?? "create failed")); }
    finally { setBusy(false); }
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusy(true); setErr("");
    try {
      await stockApi.updateLocation(editing.id, {
        name: editing.name, code: editing.code, kind: editing.kind, notes: editing.notes, active: editing.active,
      });
      setEditing(null);
      refresh();
    } catch (e: any) { setErr(String(e?.message ?? "save failed")); }
    finally { setBusy(false); }
  };

  const retire = async () => {
    if (!retiring) return;
    setBusy(true); setErr("");
    try {
      await stockApi.updateLocation(retiring.id, { active: false });
      setRetiring(null);
      refresh();
    } catch (e: any) { setErr(String(e?.message ?? "deactivate failed")); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <ErrorLine>{err}</ErrorLine>
      {canEdit ? (
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3 lg:grid-cols-[1.4fr_0.8fr_0.8fr_1.4fr_auto]">
          <div><span className={label}>Name</span><input className={field} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Main warehouse" /></div>
          <div><span className={label}>Code</span><input className={field} value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} placeholder="MAIN" /></div>
          <div><span className={label}>Kind</span>
            <select className={field} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
              {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </div>
          <div><span className={label}>Notes</span><input className={field} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></div>
          <div className="flex items-end">
            <button type="button" className={primaryBtn} disabled={busy || !draft.name.trim()} onClick={create}><Plus size={13} /> Add</button>
          </div>
        </div>
      ) : null}

      {loading && !rows.length ? (
        <div className="space-y-1.5">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-[var(--bg-input)]" />)}</div>
      ) : !rows.length ? (
        <Empty title="No locations yet" hint="Add a warehouse so movements have somewhere to land." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border-card)]">
          <div className="grid min-w-[760px] grid-cols-[1.5fr_0.7fr_0.7fr_0.8fr_0.8fr_0.8fr_80px] items-center border-b border-[var(--border-card)] bg-[var(--surface-sunken)] px-2 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">
            <div>Location</div><div>Code</div><div>Kind</div><div className="text-right">Variants</div><div className="text-right">Units</div><div className="text-right">Value</div><div />
          </div>
          {rows.map((l) => (
            <div key={l.id} className="grid min-w-[760px] grid-cols-[1.5fr_0.7fr_0.7fr_0.8fr_0.8fr_0.8fr_80px] items-center border-b border-[var(--border-card)] px-2 py-1.5 last:border-0">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 truncate text-[11px] font-semibold text-[var(--text-primary)]">{l.name}{l.active ? null : <Pill>inactive</Pill>}</div>
                <div className="truncate text-[10px] text-[var(--text-tertiary)]">{l.notes || "—"}</div>
              </div>
              <div className="text-[10px] font-mono text-[var(--text-secondary)]">{l.code || "—"}</div>
              <div className="text-[10px] text-[var(--text-secondary)]"><Pill tone="info">{l.kind}</Pill></div>
              <div className="text-right text-[11px] tabular-nums">{fmtQty(l.skus)}</div>
              <div className="text-right text-[11px] tabular-nums">{fmtQty(l.units)}</div>
              <div className="text-right text-[11px] tabular-nums">{money(l.value)}</div>
              <div className="flex items-center justify-end gap-1">
                {canEdit ? (
                  <>
                    <button type="button" className={iconBtn} title="Edit" onClick={() => setEditing(l)}><Pencil size={12} /></button>
                    <button type="button" className={iconBtn} title="Deactivate" onClick={() => setRetiring(l)}><Trash2 size={12} /></button>
                  </>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing ? (
        <div className="space-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
          <div className="text-xs font-bold">Edit {editing.name}</div>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <div><span className={label}>Name</span><input className={field} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div><span className={label}>Code</span><input className={field} value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} /></div>
            <div><span className={label}>Kind</span><select className={field} value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value })}>{KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select></div>
            <div><span className={label}>Notes</span><input className={field} value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /></div>
          </div>
          <div className="flex gap-2">
            <button type="button" className={primaryBtn} disabled={busy} onClick={saveEdit}>Save</button>
            <button type="button" className={ghostBtn} onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={!!retiring}
        title={`Deactivate ${retiring?.name ?? "location"}?`}
        message="It stays in history but disappears from movement pickers. A location still holding stock cannot be deactivated."
        confirmLabel="Deactivate"
        busy={busy}
        onCancel={() => setRetiring(null)}
        onConfirm={retire}
      />
    </div>
  );
}
