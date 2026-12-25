"use client";

// PairingConsole — Field Logger pairing inside the Sales Controller.
//
// One region tab per sales region (R1–R4, from the catalog — never hardcoded).
// Per field staffer: current live detected district/area and one action that
// issues the 6-digit phone code (staffer-scoped pairing, no city posting).
// Waiting codes and paired phones live below with cancel/unpair.
import { useMemo, useState } from "react";
import { Button, ConfirmDialog } from "@/components/ui";
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import type { SalesRegionsData } from "@/sales/regions";
import {
  cancelFieldCode, fetchFieldCodes, fetchFieldDevices, fetchFieldLocations,
  issueFieldCode, revokeFieldDevice,
} from "@/field-logger/api";
import type { FieldDeviceRow, FieldPairingCode, FieldPairingIssued, FieldStaffLocation } from "@/field-logger/types";

export default function PairingConsole({ regions }: { regions: SalesRegionsData }) {
  const [tab, setTab] = useState("");
  const activeRegions = useMemo(() => regions.regions.filter((r) => r.active), [regions]);
  const current = tab || activeRegions[0]?.code || regions.regions[0]?.code || "";
  const [issued, setIssued] = useState<FieldPairingIssued | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<FieldDeviceRow | null>(null);

  const devices = useSharedLiveQuery("field:devices", fetchFieldDevices, { events: ["human-resources", "telecalling"], pollMs: 60000, staleMs: 30_000 });
  const codes = useSharedLiveQuery("field:codes", fetchFieldCodes, { events: ["human-resources", "telecalling"], pollMs: 60000, staleMs: 30_000 });
  const locations = useSharedLiveQuery("field:locations", fetchFieldLocations, { events: ["human-resources", "telecalling"], pollMs: 30000, staleMs: 30_000 });
  const locationByMember = useMemo(() => {
    const map = new Map<string, FieldStaffLocation>();
    for (const loc of locations.data?.locations ?? []) map.set(loc.memberId, loc);
    return map;
  }, [locations.data]);

  const staff = useMemo(() => {
    const region = regions.regions.find((r) => r.code === current);
    return (region?.staff.members ?? []).filter((m) => m.type === "field_staff");
  }, [regions, current]);

  const pair = async (memberId: string) => {
    setBusy(true); setError(null); setIssued(null);
    try {
      const out = await issueFieldCode(memberId);
      setIssued(out);
      codes.refresh();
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
            Pair each field staffer once and hand them the 6-digit phone code. The phone detects the
            staffer&apos;s current district from GPS and shows that district&apos;s customers.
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
            const loc = locationByMember.get(m.id);
            const place = loc ? [loc.district || loc.city, loc.area, loc.state].filter(Boolean).join(" · ") : "";
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <span className="min-w-0 flex-1">
                  <b className="text-sm text-zinc-900 dark:text-zinc-100">{m.name}</b>
                  <span className="block text-[11px] text-zinc-500">
                    {place ? `Current · ${place}` : "Location not shared yet"}
                  </span>
                </span>
                <Button size="sm" disabled={busy} onClick={() => void pair(m.id)}>
                  {busy ? "…" : "Pair phone"}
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
