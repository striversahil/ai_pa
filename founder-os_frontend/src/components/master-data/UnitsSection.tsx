"use client";

// UnitsSection — physical units/locations inside a Customer Master record.
// Shows unit-owned geography/region; full override editor opens in a modal.
import { useState } from "react";
import { Building2, Pencil, Plus, Trash2 } from "lucide-react";
import type { CustomerSectionDef, CustomerUnit, MasterCustomerDetail } from "@/master-data/types";
import { deleteCustomerUnit } from "@/master-data/api";
import SectionCard from "./customer-drawer/SectionCard";
import { GhostButton, PrimaryButton } from "./ui";
import UnitEditorModal from "./UnitEditorModal";

export default function UnitsSection({
  customer, canEdit, canManage, canDelete, extraSections, onChanged,
}: {
  customer: MasterCustomerDetail;
  canEdit: boolean;
  canManage: boolean;
  canDelete: boolean;
  extraSections: CustomerSectionDef[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerUnit | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const units = customer.units ?? [];

  const add = () => { setEditing(null); setOpen(true); };
  const edit = (unit: CustomerUnit) => { setEditing(unit); setOpen(true); };
  const remove = async (unit: CustomerUnit) => {
    if (busyId) return;
    if (!window.confirm(`Delete unit "${unit.name}"? Referenced units cannot be deleted.`)) return;
    setBusyId(unit.id); setError(null);
    try {
      await deleteCustomerUnit(customer.id, unit.id);
      onChanged();
    } catch (e: any) {
      setError(e?.message || "Could not delete the unit");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SectionCard icon={Building2} tone="indigo" title="Units / locations" hint="Each unit has its own geography and sales region; contacts/addresses inherit company defaults unless overridden">
      <div className="space-y-2">
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>}
        {units.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-200 px-3 py-2 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            No separate units — this client uses its company location and details.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {units.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{u.name}</p>
                  <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    {[u.district, u.state, u.pincode, u.region, u.zone].filter(Boolean).join(" · ") || "Location not set"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {canEdit && (
                    <button type="button" onClick={() => edit(u)} title="Edit unit" aria-label={`Edit ${u.name}`}
                      className="grid h-7 w-7 place-items-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {canDelete && (
                    <button type="button" disabled={busyId === u.id} onClick={() => void remove(u)} title="Delete unit" aria-label={`Delete ${u.name}`}
                      className="grid h-7 w-7 place-items-center rounded-lg border border-rose-200 text-rose-500 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:hover:bg-rose-950/30">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <PrimaryButton onClick={add}>
            <span className="inline-flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" />Add unit / location</span>
          </PrimaryButton>
        )}
        {!canEdit && canManage && (
          <GhostButton onClick={add}><span className="inline-flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" />Add unit / location</span></GhostButton>
        )}
      </div>
      {open && (
        <UnitEditorModal
          open
          customer={customer}
          unit={editing}
          extraSections={extraSections}
          onClose={() => setOpen(false)}
          onSaved={onChanged}
        />
      )}
    </SectionCard>
  );
}
