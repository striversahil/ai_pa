"use client";

// Utility → Contact details: name, purpose and a contact phone number.
import React, { useMemo, useState } from "react";
import Modal from "../Modal";
import ConfirmDialog from "../ui/ConfirmDialog";
import { useLiveDashboard } from "@/hooks/useLiveData";
import { deleteUtilityContact, listUtilityContacts, saveUtilityContact } from "@/hr/api";
import type { HrUtilityContact } from "@/hr/types";

const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950";
const label = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-zinc-500";

function ContactModal({ contact, onClose, onSaved }: {
  contact: HrUtilityContact | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = !!contact;
  const [name, setName] = useState(contact?.name ?? "");
  const [purpose, setPurpose] = useState(contact?.purpose ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setErr("Name is required."); return; }
    setBusy(true); setErr(null);
    try {
      await saveUtilityContact({ name: name.trim(), purpose: purpose.trim(), phone: phone.trim() }, contact?.id);
      onSaved();
      onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Save failed");
    } finally { setBusy(false); }
  };

  return (
    <Modal title={editing ? "Edit contact" : "Add contact"} subtitle="Who to call and what for" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div><label className={label}>Name</label><input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={120} placeholder="e.g. Building manager" className={field} /></div>
        <div><label className={label}>Purpose</label><input value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={200} placeholder="e.g. Lift / water / cleaning complaints" className={field} /></div>
        <div><label className={label}>Contact phone number</label><input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} placeholder="+91…" className={field} /></div>
        {err && <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs font-semibold text-rose-500">{err}</div>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-300">Cancel</button>
          <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-50">{busy ? "Saving…" : editing ? "Save contact" : "Add contact"}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function ContactDetailsPanel({ canManage }: { canManage: boolean }) {
  const dash = useLiveDashboard(async () => ({ contacts: await listUtilityContacts() }), { events: ["human-resources"], pollMs: 60000 });
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<{ contact: HrUtilityContact | null } | null>(null);
  const [pending, setPending] = useState<HrUtilityContact | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const contacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = dash.data?.contacts ?? [];
    if (!q) return rows;
    return rows.filter((c) => [c.name, c.purpose, c.phone].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [dash.data?.contacts, query]);

  const remove = async () => {
    if (!pending) return;
    setBusy(true); setErr(null);
    try {
      await deleteUtilityContact(pending.id);
      setPending(null);
      dash.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Delete failed");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, purpose or number…" className="w-64 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950" />
        {canManage && (
          <button onClick={() => { setErr(null); setModal({ contact: null }); }} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500">+ Add contact</button>
        )}
      </div>
      {canManage && (
        <p className="text-[11px] text-zinc-500">Office contacts HR keeps handy — nothing here is shown to employees outside the HR dashboard.</p>
      )}
      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">{err}</div>}
      {dash.loading && !dash.data && <div className="py-10 text-center text-sm text-zinc-500 animate-pulse">Loading contacts…</div>}
      {Boolean(dash.error) && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">Failed to load: {String(dash.error)}</div>}

      {dash.data && contacts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 px-3 py-10 text-center text-xs text-zinc-500 dark:border-zinc-800">
          {dash.data.contacts.length === 0 ? "No contacts yet. Add the first office contact." : "No contacts match this search."}
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {contacts.map((contact) => (
            <div key={contact.id} className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold">{contact.name}</div>
                  {contact.purpose && <div className="mt-0.5 text-[11px] text-zinc-500">{contact.purpose}</div>}
                </div>
                {canManage && (
                  <div className="flex shrink-0 gap-1">
                    <button onClick={() => { setErr(null); setModal({ contact }); }} className="rounded-md px-2 py-1 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">Edit</button>
                    <button onClick={() => { setErr(null); setPending(contact); }} className="rounded-md px-2 py-1 text-[10px] font-semibold text-rose-500 hover:bg-rose-500/10">Delete</button>
                  </div>
                )}
              </div>
              <div className="mt-2 flex items-center gap-2">
                {contact.phone ? (
                  <a href={`tel:${contact.phone.split(" / ")[0].replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400">
                    ☎ {contact.phone}
                  </a>
                ) : (
                  <span className="text-[11px] text-zinc-400">No phone number</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {modal && <ContactModal contact={modal.contact} onClose={() => setModal(null)} onSaved={() => dash.refresh()} />}
      <ConfirmDialog
        open={!!pending}
        title="Delete contact?"
        message={<>Delete <b>{pending?.name}</b> from the contact list?</>}
        confirmLabel="Delete"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
