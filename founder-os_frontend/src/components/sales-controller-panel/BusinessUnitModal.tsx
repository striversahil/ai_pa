"use client";

// BusinessUnitModal — add or edit one Sales business unit (legal entity/brand).
// The `code` is the key every segmented row stores (enquiry / quote / SO), so it
// is fixed at creation and never editable afterwards; everything else the sales
// head owns, including the single default that pre-selects the enquiry form.
import React, { useState } from "react";
import Modal from "../Modal";
import { createOrganization, updateOrganization, type SalesOrganization } from "@/sales/organizations";

const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950";
const label = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500";

export default function BusinessUnitModal({ organization, canBeDefault, onClose, onSaved }: {
  organization: SalesOrganization | null;
  /** False when another unit already holds the default (the server enforces it). */
  canBeDefault: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = !!organization;
  const [code, setCode] = useState(organization?.code ?? "");
  const [name, setName] = useState(organization?.name ?? "");
  const [shortName, setShortName] = useState(organization?.shortName ?? "");
  const [order, setOrder] = useState(String(organization?.sortOrder ?? 0));
  const [active, setActive] = useState(organization?.active ?? true);
  const [isDefault, setIsDefault] = useState(organization?.isDefault ?? false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setErr("Enter a name."); return; }
    if (!editing && !code.trim()) { setErr("Enter a code."); return; }
    setBusy(true); setErr(null);
    try {
      const body = { name: name.trim(), shortName: shortName.trim(), sortOrder: Number(order) || 0, active, isDefault };
      if (editing) await updateOrganization(organization!.code, body);
      else await createOrganization({ ...body, code: code.trim() });
      onSaved(); onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Save failed");
    } finally { setBusy(false); }
  };

  return (
    <Modal
      title={editing ? `Business unit ${organization!.shortName || organization!.name}` : "New business unit"}
      subtitle="A business unit is a legal entity / brand: it carries its own quotation letterhead and filters the Quotes board, the Analyzer and both dispatch views."
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-3">
        {!editing && (
          <div>
            <label className={label}>Code</label>
            <input value={code} onChange={(e) => setCode(e.target.value)} autoFocus maxLength={64} placeholder="e.g. BUI" className={field} />
            <p className="mt-1 text-[10px] text-zinc-500">Letters, digits, dashes or underscores. Stored on every enquiry/quote/SO it segments — it can never be changed later.</p>
          </div>
        )}
        <div>
          <label className={label}>Name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={field} />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <label className={label}>Short name</label>
            <input value={shortName} onChange={(e) => setShortName(e.target.value)} maxLength={40} placeholder="chip label" className={field} />
            <p className="mt-1 text-[10px] text-zinc-500">Shown on the filter chips when the full name is long.</p>
          </div>
          <div>
            <label className={label}>Order</label>
            <input type="number" min={0} max={9999} value={order} onChange={(e) => setOrder(e.target.value)} className={field} />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={isDefault} disabled={isDefault && !canBeDefault} onChange={(e) => setIsDefault(e.target.checked)} />
          Default business unit <span className="font-normal text-zinc-500">· pre-selects the enquiry form</span>
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Active {active ? "" : "· hidden from the pickers"}
        </label>
        {err && <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs font-semibold text-rose-500">{err}</div>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-700 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-300">Cancel</button>
          <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-50">{busy ? "Saving…" : editing ? "Save business unit" : "Create business unit"}</button>
        </div>
      </form>
    </Modal>
  );
}
