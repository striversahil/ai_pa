"use client";

// PairingConsole — Field Logger pairing inside the Sales Controller.
//
// One region tab per sales region (R1–R4, from the catalog — never hardcoded).
// Per field staffer: current city posting, a city picker fed by that region's
// route sequence, and one action that saves the posting AND issues the 6-digit
// phone code. Waiting codes and paired phones live below with cancel/unpair.
import { useEffect, useMemo, useState } from "react";
import { Button, ConfirmDialog } from "@/components/ui";
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import type { SalesRegionsData } from "@/sales/regions";
import {
  cancelFieldCode, fetchFieldCodes, fetchFieldDevices, fetchFieldPostings,
  fetchFieldRoute, issueFieldCode, revokeFieldDevice, saveFieldPosting,
} from "@/field-logger/api";
import type { FieldDeviceRow, FieldPairingCode, FieldPairingIssued, FieldPosting } from "@/field-logger/types";

export default function PairingConsole({ regions }: { regions: SalesRegionsData }) {
  const [tab, setTab] = useState("");
  const activeRegions = useMemo(() => regions.regions.filter((r) => r.active), [regions]);
  const current = tab || activeRegions[0]?.code || regions.regions[0]?.code || "";
  const [districts, setDistricts] = useState<Record<string, string[]>>({});
  const [cityDraft, setCityDraft] = useState<Record<string, string>>({});
  const [issued, setIssued] = useState<FieldPairingIssued | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<FieldDeviceRow | null>(null);

  const postings = useSharedLiveQuery("field:postings", fetchFieldPostings, { events: ["human-resources", "telecalling"], pollMs: 60000, staleMs: 30_000 });
  const devices = useSharedLiveQuery("field:devices", fetchFieldDevices, { events: ["human-resources", "telecalling"], pollMs: 60000, staleMs: 30_000 });
  const codes = useSharedLiveQuery("field:codes", fetchFieldCodes, { events: ["human-resources", "telecalling"], pollMs: 60000, staleMs: 30_000 });

  const postingByMember = useMemo(() => {
    const map = new Map<string, FieldPosting>();
    for (const p of postings.data?.postings ?? []) map.set(p.memberId, p);
    return map;
  }, [postings.data]);

  const sequenceKey = useMemo(
    () => (regions.regions.find((r) => r.code === current)?.districts ?? []).join("|"),
    [regions, current],
  );
  useEffect(() => {
    if (!current) return;
    let alive = true;
    fetchFieldRoute(current).then(
      (out) => alive && setDistricts((prev) => ({ ...prev, [current]: out.districts ?? [] })),
      () => alive && setDistricts((prev) => ({ ...prev, [current]: [] })),
    );
    return () => { alive = false; };
  }, [current, sequenceKey]);

  const staff = useMemo(() => {
    const region = regions.regions.find((r) => r.code === current);
    return (region?.staff.members ?? []).filter((m) => m.type === "field_staff");
  }, [regions, current]);

  const pair = async (memberId: string) => {
    const city = cityDraft[memberId] || postingByMember.get(memberId)?.city || "";
    if (!city) { setError("Pick the staffer city first — the phone only sees that city."); return; }
    setBusy(true); setError(null); setIssued(null);
    try {
      await saveFieldPosting(memberId, current, city);
      const out = await issueFieldCode(memberId);
      setIssued(out);
      postings.refresh(); codes.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Pairing failed"); }
    finally { setBusy(false); }
  };

  const unpair = async () => {
    const d = revoking; setRevoking(null);
    if (!d) return;
    setBusy(true);
    try { await revokeFieldDevice(d.id); devices.refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Unpair failed"); }
    finally { setBusy(false); }
  };

  const regionDevices = (devices.data?.devices ?? []).filter((d) =>
    staff.some((m) => m.id === d.memberId));
  const regionCodes = (codes.data?.codes ?? []).filter((c) =>
    staff.some((m) => m.id === c.memberId));

  return (
    <section className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold">Field Logger pairing</h4>
          <p className="mt-0.5 max-w-2xl text-[11px] text-zinc-500">
            Post each field staffer to one region + city, then hand them the 6-digit phone code.
            The phone only ever sees that city's customers.
          </p>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800">
        {regions.regions.map((r) => (
          <button
            key={r.code}
            onClick={() => { setTab(r.code); setIssued(null); setError(null); }}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-xs font-bold transition ${current === r.code ? "border-indigo-500 text-indigo-600 dark:text-indigo-400" : "border-transparent text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"}`}
          >
            {r.code}{r.active ? "" : " · off"}
          </button>
        ))}
      </div>

      {error && <p className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-2 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">{error}</p>}

      {staff.length === 0 ? (
        <p className="py-6 text-center text-xs text-zinc-500">No field staff seated in {current}. Seat them on the Sales team chart above first.</p>
      ) : (
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {staff.map((m) => {
            const posting = postingByMember.get(m.id);
            const draft = cityDraft[m.id] ?? posting?.city ?? "";
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <span className="min-w-0 flex-1">
                  <b className="text-sm text-zinc-900 dark:text-zinc-100">{m.name}</b>
                  <span className="block text-[11px] text-zinc-500">
                    {posting ? `Posted · ${posting.city}` : "Not posted yet"}
                  </span>
                </span>
                <select
                  value={draft}
                  onChange={(e) => setCityDraft((prev) => ({ ...prev, [m.id]: e.target.value }))}
                  className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs font-semibold outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
                  aria-label={`City for ${m.name}`}
                >
                  <option value="">Pick city…</option>
                  {(districts[current] ?? []).map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                <Button size="sm" disabled={busy || !draft} onClick={() => void pair(m.id)}>
                  {busy ? "…" : "Save + Pair"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {issued && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
            Give this code to {issued.member?.name ?? "the staffer"}
          </p>
          <p className="font-mono text-3xl font-bold tracking-[0.3em] text-zinc-900 dark:text-white">{issued.code}</p>
          <p className="mt-1 text-[11px] text-zinc-500">Digits only · works once · 10 minutes. Type it on the phone right now.</p>
        </div>
      )}

      {regionCodes.length > 0 && (
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-zinc-500">Codes waiting</p>
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {regionCodes.map((c: FieldPairingCode) => (
              <li key={c.id} className="flex items-center gap-2 py-1.5 text-xs">
                <span className="flex-1"><b>{c.member?.name ?? c.memberId}</b> <span className="text-zinc-500">· expires {c.expiresAt}</span></span>
                <Button variant="ghost" size="sm" onClick={() => { cancelFieldCode(c.id).then(() => codes.refresh()).catch(() => undefined); }}>Cancel</Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <p className="text-[11px] font-extrabold uppercase tracking-wide text-zinc-500">Paired phones · {current} (max 2 each)</p>
        {regionDevices.length === 0 ? (
          <p className="py-2 text-xs text-zinc-500">No phone paired in this region yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {regionDevices.map((d: FieldDeviceRow) => (
              <li key={d.id} className="flex items-center gap-2 py-1.5 text-xs">
                <span className="flex-1"><b>{d.member?.name ?? d.memberId}</b> <span className="text-zinc-500">· {d.label || d.platform || "Phone"}</span></span>
                <Button variant="danger" size="sm" onClick={() => setRevoking(d)}>Unpair</Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={!!revoking}
        title="Unpair this phone?"
        confirmLabel="Unpair"
        onCancel={() => setRevoking(null)}
        onConfirm={() => void unpair()}
        message={`${revoking?.member?.name ?? "This staffer"} will need a new code to use the Field Logger again.`}
      />
    </section>
  );
}
