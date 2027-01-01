"use client";

import React, { useCallback, useEffect, useState } from "react";
import { api } from "@/api/client";

interface ManagedKey {
  id: string;
  kid: string;
  irp: string;
  validFrom: string;
  validTo: string;
  pem: string;
  enabled: boolean;
  addedBy: string;
  createdAt: string | null;
}

interface BundledKey {
  kid: string;
  irp: string;
  validFrom: string;
  validTo: string;
}

const EMPTY = { kid: "", irp: "", validFrom: "", validTo: "", pem: "" };

/** Root Settings → GST e-invoice IRP signing keys. Adding an official key here
 *  makes new invoice QR signatures verify immediately without a deploy. */
export default function IrpKeysSettings() {
  const [managed, setManaged] = useState<ManagedKey[]>([]);
  const [bundled, setBundled] = useState<BundledKey[]>([]);
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get<{ managed: ManagedKey[]; bundled: BundledKey[] }>("/settings/crm-irp-keys");
      setManaged(r.managed || []);
      setBundled(r.bundled || []);
    } catch (e: any) {
      setError(e?.message || "Could not load signing keys.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(ok);
      await load();
    } catch (e: any) {
      setError(e?.message || "Save failed.");
    } finally {
      setBusy(false);
    }
  };

  const save = () => run(async () => {
    await api.post("/settings/crm-irp-keys", draft);
    setDraft(EMPTY);
  }, "Signing key saved.");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-[var(--text-primary)]">GST e-invoice IRP signing keys</h3>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Add the next official IRP public key when the government rotates its signing key — no code change or deploy needed.
            Keys are matched by the QR token’s <code>kid</code> and checked against the invoice IRN date.
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()} className="rounded-lg border border-[var(--border-card)] px-3 py-1.5 text-[11px] font-bold text-[var(--text-secondary)] disabled:opacity-50">
          Refresh
        </button>
      </div>

      {error && <p className="text-xs font-bold text-red-500">{error}</p>}
      {notice && <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{notice}</p>}

      <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/20 p-3">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">Managed keys</p>
        {managed.length === 0 ? (
          <p className="text-[11px] text-[var(--text-tertiary)]">No owner-managed keys yet. Bundled keys below are active.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="text-[10px] uppercase tracking-wider text-[var(--text-tertiary)]">
                <tr><th className="py-1 pr-3">IRP</th><th className="py-1 pr-3">kid</th><th className="py-1 pr-3">Valid</th><th className="py-1 pr-3">State</th><th className="py-1" /></tr>
              </thead>
              <tbody>
                {managed.map((k) => (
                  <tr key={k.id} className="border-t border-[var(--border-card)]/60">
                    <td className="py-1.5 pr-3 font-bold text-[var(--text-primary)]">{k.irp}</td>
                    <td className="py-1.5 pr-3 font-mono text-[10px] text-[var(--text-secondary)]">{k.kid}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap text-[var(--text-secondary)]">{k.validFrom} → {k.validTo}</td>
                    <td className="py-1.5 pr-3">
                      <button type="button" disabled={busy} onClick={() => void run(() => api.patch(`/settings/crm-irp-keys/${encodeURIComponent(k.id)}`, { enabled: !k.enabled }), k.enabled ? "Key disabled." : "Key enabled.")}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${k.enabled ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-zinc-500/15 text-zinc-500"}`}>
                        {k.enabled ? "Enabled" : "Disabled"}
                      </button>
                    </td>
                    <td className="py-1.5 text-right">
                      <button type="button" disabled={busy} onClick={() => void run(() => api.del(`/settings/crm-irp-keys/${encodeURIComponent(k.id)}`), "Key deleted.")}
                        className="text-[11px] font-bold text-red-500 hover:underline disabled:opacity-50">
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/20 p-3">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">Add / replace official key</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="block text-[11px] font-bold text-[var(--text-primary)]">IRP name</span>
            <input value={draft.irp} onChange={(e) => setDraft((d) => ({ ...d, irp: e.target.value }))} placeholder="NIC IRP-1"
              className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[12px]" />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-bold text-[var(--text-primary)]">Key id (kid)</span>
            <input value={draft.kid} onChange={(e) => setDraft((d) => ({ ...d, kid: e.target.value }))} placeholder="40-character kid from the QR header"
              className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-[11px]" />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-bold text-[var(--text-primary)]">Valid from</span>
            <input type="date" value={draft.validFrom} onChange={(e) => setDraft((d) => ({ ...d, validFrom: e.target.value }))}
              className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[12px]" />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-bold text-[var(--text-primary)]">Valid to</span>
            <input type="date" value={draft.validTo} onChange={(e) => setDraft((d) => ({ ...d, validTo: e.target.value }))}
              className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[12px]" />
          </label>
        </div>
        <label className="mt-2 block space-y-1">
          <span className="block text-[11px] font-bold text-[var(--text-primary)]">Official public key PEM</span>
          <textarea value={draft.pem} onChange={(e) => setDraft((d) => ({ ...d, pem: e.target.value }))} rows={5}
            placeholder={"-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----"}
            className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-[10px]" />
        </label>
        <button type="button" disabled={busy || !draft.kid || !draft.irp || !draft.validFrom || !draft.validTo || !draft.pem} onClick={() => void save()}
          className="mt-2 rounded-lg bg-brand-indigo px-3.5 py-2 text-[12px] font-bold text-white disabled:opacity-50">
          {busy ? "Saving…" : "Save signing key"}
        </button>
        <p className="mt-2 text-[10px] text-[var(--text-tertiary)]">
          Copy the key and its validity from the official IRP public-keys page. The <code>kid</code> is in the invoice QR header.
          Saving an existing <code>kid</code> replaces that key.
        </p>
      </div>

      <details className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/20 p-3">
        <summary className="cursor-pointer text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">
          Bundled fallback keys ({bundled.length})
        </summary>
        <ul className="mt-2 space-y-1 text-[11px] text-[var(--text-secondary)]">
          {bundled.map((k) => (
            <li key={k.kid} className="flex flex-wrap gap-x-2">
              <b className="text-[var(--text-primary)]">{k.irp}</b>
              <span className="font-mono text-[10px]">{k.kid}</span>
              <span>{k.validFrom} → {k.validTo}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
