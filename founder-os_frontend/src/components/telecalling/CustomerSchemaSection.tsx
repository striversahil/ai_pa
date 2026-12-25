"use client";

// CustomerSchemaSection — Sales Controller → client types & the additional
// information each type asks. The Controller OWNS the registry: create a type
// here (pickable in Customer Master and the Field Logger phone form on the
// next read) or delete one — a delete with live carriers forces a retype into
// a replacement type in the same call, so no client is ever stranded. ONE
// schema per type; a customer with several types records the UNION of their
// schemas in the drawer. Writes are sales-head/root only (the route
// re-checks); a schema-only delete is still refused (409) while a live client
// is of that type.

import { useCallback, useEffect, useState } from "react";
import { Layers } from "lucide-react";
import type { CustomerSectionDef } from "@/master-data/types";
import { getTypeSchemas, getTypeBases, saveTypeSchema, deleteTypeSchema, createCustomerType, deleteCustomerType } from "@/master-data/api";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { inputClass } from "./customer-schema/helpers";
import SchemaEditor from "./customer-schema/SchemaEditor";

interface Entry {
  base: string;
  label: string;
  hasSchema: boolean;
  sections: CustomerSectionDef[];
  count: number;
}

interface Draft {
  label: string;
  sections: CustomerSectionDef[];
}

const CARD = "rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950";
const BTN = "text-xs font-semibold rounded-lg px-3 py-1.5 disabled:opacity-50 bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-700";
const BTN_DARK = "text-xs font-bold rounded-lg px-3 py-1.5 disabled:opacity-50 bg-zinc-800 dark:bg-zinc-200 text-white dark:text-zinc-900 hover:bg-zinc-700 dark:hover:bg-zinc-300";

export default function CustomerSchemaSection() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pendingBase, setPendingBase] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newName, setNewName] = useState("");
  const [typeBusy, setTypeBusy] = useState(false);
  const [confirmTypeDelete, setConfirmTypeDelete] = useState(false);
  const [replacement, setReplacement] = useState("");

  const load = useCallback(async (keepBase?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [cfg, bases] = await Promise.all([getTypeSchemas(), getTypeBases()]);
      const counts = new Map(bases.map((b) => [b.base.toLowerCase(), b.count ?? 0]));
      const known = new Set(cfg.types.map((s) => s.typeKey.toLowerCase()));
      const next: Entry[] = cfg.types.map((s) => ({
        base: s.typeKey, label: s.label, hasSchema: true, sections: s.sections,
        count: counts.get(s.typeKey.toLowerCase()) ?? 0,
      }));
      for (const b of bases) {
        if (known.has(b.base.toLowerCase())) continue;
        next.push({ base: b.base, label: b.base, hasSchema: false, sections: [], count: b.count ?? 0 });
      }
      setEntries(next);
      const pick = next.find((e) => e.base === keepBase) ?? next[0] ?? null;
      setSelected(pick?.base ?? "");
      setDraft(pick ? { label: pick.label, sections: pick.sections } : null);
      setDirty(false);
    } catch (e: any) {
      setError(e?.message ?? "Could not load the schemas");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const entry = entries.find((e) => e.base === selected) ?? null;

  const switchTo = (base: string) => {
    if (base === selected) return;
    if (dirty) { setPendingBase(base); return; }
    const e = entries.find((x) => x.base === base);
    if (!e) return;
    setSelected(base);
    setDraft({ label: e.label, sections: e.sections });
    setDirty(false);
    setNote(null);
    setError(null);
  };

  const patchDraft = (next: Draft) => { setDraft(next); setDirty(true); setNote(null); };

  const save = async () => {
    if (!selected || !draft || !dirty) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const saved = await saveTypeSchema(selected, draft.label, draft.sections);
      setEntries((prev) => prev.map((e) => (e.base === selected
        ? { ...e, label: saved.label, sections: saved.sections, hasSchema: true } : e)));
      setDraft({ label: saved.label, sections: saved.sections });
      setDirty(false);
      setNote("Schema saved — the drawer now asks these fields for " + saved.typeKey + " clients.");
    } catch (e: any) {
      setError(e?.message ?? "Could not save the schema");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await deleteTypeSchema(selected);
      setConfirmDelete(false);
      await load(selected);
      setNote("Schema deleted — clients of this type are asked no extra fields.");
    } catch (e: any) {
      setError(e?.message ?? "Could not delete the schema");
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };

  const createType = async () => {
    const name = newName.trim();
    if (!name || typeBusy) return;
    setTypeBusy(true);
    setError(null);
    setNote(null);
    try {
      const created = await createCustomerType(name);
      setNewName("");
      await load(created.typeKey);
      setNote("Client type “" + created.typeKey + "” created — it is pickable in Customer Master and the field-staff form now. Author its extra fields below.");
    } catch (e: any) {
      setError(e?.message ?? "Could not create the client type");
    } finally {
      setTypeBusy(false);
    }
  };

  const removeType = async () => {
    if (!selected || typeBusy) return;
    if (entry && entry.count > 0 && !replacement) {
      setError("Choose the replacement type first — " + entry.count + " live client(s) must move somewhere.");
      return;
    }
    setTypeBusy(true);
    setError(null);
    setNote(null);
    try {
      const result = await deleteCustomerType(selected, entry && entry.count > 0 ? replacement : undefined);
      setConfirmTypeDelete(false);
      setReplacement("");
      await load(result.replacement ?? undefined);
      setNote(result.replacement
        ? "Client type “" + result.typeKey + "” deleted — " + result.clientsRetyped + " client(s) moved to " + result.replacement + "."
        : "Client type “" + result.typeKey + "” deleted.");
    } catch (e: any) {
      if (e?.requiresReplacement) {
        setError(e?.message ?? "This type still has clients — pick a replacement to move them to.");
        setConfirmTypeDelete(true);
      } else {
        setError(e?.message ?? "Could not delete the client type");
        setConfirmTypeDelete(false);
      }
    } finally {
      setTypeBusy(false);
    }
  };

  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-lg font-bold">
        <Layers className="h-4 w-4 text-indigo-500" />
        Client types &amp; additional information
      </h3>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        The Controller owns the client-type list: create a type above and it is pickable in Customer
        Master, the enquiry account picker and the field-staff phone form. One schema per type below —
        a client that is Flour Mill <em>and</em> Conveyor Belt records the union of both schemas in the
        drawer. Fields can be short/long text, number + unit with min/max, one/multi option, date,
        yes/no or repeatable rows (e.g. machines). Required means required in the field-staff visit form;
        Customer Master keeps the same fields optional under Industry Details. Deleting a type moves every
        client carrying it to a replacement you choose.
      </p>
      {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-600 dark:text-rose-300">{error}</p>}
      {note && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">{note}</p>}
      {loading && <p className="animate-pulse text-xs text-zinc-400 dark:text-zinc-500">Loading the schemas…</p>}
      {!loading && entries.length === 0 && (
        <p className="rounded-xl border border-dashed border-zinc-200 p-3 text-xs text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
          No client types exist yet — create the first one above.
        </p>
      )}
      {!loading && entries.length > 0 && (
        <div className={CARD + " flex flex-wrap items-end gap-2"}>
          <label className="block min-w-[12rem] flex-1">
            <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">New client type</span>
            <input className={inputClass} value={newName} maxLength={80}
              placeholder="e.g. Pouch Packer"
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void createType(); }} />
          </label>
          <button type="button" className={BTN_DARK} onClick={() => void createType()} disabled={typeBusy || !newName.trim()}>
            {typeBusy ? "Creating…" : "Create type"}
          </button>
          <p className="w-full text-[10px] text-zinc-400 dark:text-zinc-500">
            The new type is pickable in Customer Master and the field-staff form immediately — even with zero clients.
          </p>
        </div>
      )}
      {!loading && entry && draft && (
        <div className={CARD + " space-y-3"}>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block min-w-[12rem] flex-1">
              <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Client type</span>
              <select className={inputClass} value={selected} onChange={(e) => switchTo(e.target.value)}>
                {entries.map((e) => (
                  <option key={e.base} value={e.base}>{e.base}{e.hasSchema ? "" : " · no schema yet"} · {e.count} client{e.count === 1 ? "" : "s"}</option>
                ))}
              </select>
            </label>
            <label className="block min-w-[12rem] flex-1">
              <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Display label</span>
              <input className={inputClass} value={draft.label} maxLength={80}
                onChange={(e) => patchDraft({ ...draft, label: e.target.value })} />
            </label>
            <div className="flex items-center gap-2 pb-0.5">
              <button type="button" className={BTN} onClick={() => void load(selected)} disabled={busy}>Reload</button>
              <button type="button" className={BTN_DARK} onClick={() => void save()} disabled={busy || !dirty}>
                {busy ? "Saving…" : "Save schema"}
              </button>
            </div>
          </div>
          {dirty && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              Unsaved changes to {selected} — saving asks these fields on the next drawer open.
            </p>
          )}
          <SchemaEditor sections={draft.sections} onChange={(sections) => patchDraft({ ...draft, sections })} />
          {entry.hasSchema && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-2 dark:border-zinc-800">
              <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
                Deleting is refused while a live client is of this type — their recorded answers need this schema.
              </p>
              <button type="button" onClick={() => setConfirmDelete(true)} disabled={busy}
                className="text-[11px] font-semibold text-rose-600 hover:underline disabled:opacity-50 dark:text-rose-400">Delete schema</button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-2 dark:border-zinc-800">
            <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
              {entry.count > 0
                ? entry.count + " live client(s) carry this type — deleting moves every one of them to the replacement you choose."
                : "No live client carries this type — deleting removes it from every picker."}
            </p>
            <button type="button" disabled={typeBusy}
              onClick={() => { setReplacement(""); setError(null); setConfirmTypeDelete(true); }}
              className="text-[11px] font-semibold text-rose-600 hover:underline disabled:opacity-50 dark:text-rose-400">Delete client type…</button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!pendingBase}
        title="Discard unsaved schema changes?"
        message={<span>Your edits to <strong className="text-zinc-900 dark:text-white">{selected}</strong> have not been saved.</span>}
        confirmLabel="Discard and switch"
        onConfirm={() => {
          const base = pendingBase;
          setPendingBase(null);
          if (!base) return;
          const e = entries.find((x) => x.base === base);
          if (!e) return;
          setSelected(base);
          setDraft({ label: e.label, sections: e.sections });
          setDirty(false);
          setNote(null);
          setError(null);
        }}
        onCancel={() => setPendingBase(null)}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this schema?"
        message={<span>The additional-information fields for <strong className="text-zinc-900 dark:text-white">{selected}</strong> will be removed. Recorded customer answers stay in the book but stop being asked or shown until the schema is authored again.</span>}
        confirmLabel="Delete schema"
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => { if (!busy) setConfirmDelete(false); }}
      />
      <ConfirmDialog
        open={confirmTypeDelete}
        title="Delete this client type?"
        message={entry && entry.count > 0 ? (
          <span>
            <strong className="text-zinc-900 dark:text-white">{entry.count} live client(s)</strong> are of type{" "}
            <strong className="text-zinc-900 dark:text-white">{selected}</strong> — every one of them moves to the
            replacement below (clients, pending field reports and campaign filters). The old type&apos;s extra
            answers stay in the book but stop being asked or shown.
            <label className="mt-2 block">
              <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Move clients to</span>
              <select className={inputClass} value={replacement} onChange={(e) => setReplacement(e.target.value)}>
                <option value="">Choose the replacement…</option>
                {entries.filter((e) => e.base !== selected).map((e) => (
                  <option key={e.base} value={e.base}>{e.base} · {e.count} client{e.count === 1 ? "" : "s"}</option>
                ))}
              </select>
            </label>
          </span>
        ) : (
          <span>No live client carries <strong className="text-zinc-900 dark:text-white">{selected}</strong> — the type, its additional-information fields and its segment rule are removed from every picker.</span>
        )}
        confirmLabel={entry && entry.count > 0 ? "Move clients & delete type" : "Delete client type"}
        busy={typeBusy}
        onConfirm={() => void removeType()}
        onCancel={() => { if (!typeBusy) setConfirmTypeDelete(false); }}
      />
    </section>
  );
}
