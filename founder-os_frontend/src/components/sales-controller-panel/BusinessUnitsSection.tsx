"use client";

// BusinessUnitsSection — the Sales Controller's business-unit catalog.
//
// A business unit is a legal entity / brand: every enquiry is filed under one,
// it owns its own quotation template (the template section right below), and it
// filters the Quotes board, the Analyzer and both dispatch views. The `code` is
// the key the segmented rows already store, so it never changes; the head edits
// the label, the order, active and the single default that pre-selects the
// enquiry form.
import { useState } from "react";
import { SalesOrganization, SalesOrganizationsData, updateOrganization } from "@/sales/organizations";
import BusinessUnitModal from "./BusinessUnitModal";

export default function BusinessUnitsSection({ data, onChanged }: {
  data: SalesOrganizationsData;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<SalesOrganization | null>(null);
  const [creating, setCreating] = useState(false);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const makeDefault = async (code: string) => {
    setBusyCode(code); setErr(null);
    try { await updateOrganization(code, { isDefault: true }); onChanged(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Could not set the default"); }
    finally { setBusyCode(null); }
  };

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold">Business units</h4>
          <p className="mt-0.5 max-w-2xl text-[11px] text-zinc-500">
            The organizations you sell under. Every enquiry is filed under one; each can carry its own quotation
            letterhead (below) and gets its own view on the Quotes board, the Analyzer and both dispatch views.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500"
        >
          + Add business unit
        </button>
      </div>

      {err && <p className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs font-semibold text-rose-500">{err}</p>}

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {data.organizations.map((o) => (
          <div key={o.code} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-500">{o.shortName || o.code}</span>
                  <span className="truncate text-xs font-bold">{o.name || o.code}</span>
                  {o.isDefault && <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-emerald-600 dark:text-emerald-400">Default</span>}
                  {!o.active && <span className="rounded bg-zinc-500/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-zinc-500">Inactive</span>}
                </div>
                <p className="mt-1 font-mono text-[10px] text-zinc-400">code {o.code} · order {o.sortOrder}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <button onClick={() => setEditing(o)} className="rounded px-1.5 py-0.5 text-[10px] font-bold text-indigo-500 hover:bg-indigo-500/10">Edit</button>
                {!o.isDefault && o.active && (
                  <button
                    onClick={() => makeDefault(o.code)}
                    disabled={busyCode === o.code}
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 hover:bg-emerald-500/10 disabled:opacity-50 dark:text-emerald-400"
                  >
                    {busyCode === o.code ? "…" : "Make default"}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
        {data.organizations.length === 0 && (
          <p className="text-xs text-zinc-500">No business units yet — add one so enquiries can be filed.</p>
        )}
      </div>

      {editing && <BusinessUnitModal organization={editing} canBeDefault onClose={() => setEditing(null)} onSaved={onChanged} />}
      {creating && <BusinessUnitModal organization={null} canBeDefault onClose={() => setCreating(false)} onSaved={onChanged} />}
    </section>
  );
}
