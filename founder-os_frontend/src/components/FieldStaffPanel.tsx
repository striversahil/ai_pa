"use client";

// FieldStaffPanel — the Field Staff tab after the Field Logger rebuild.
//
// Region tabs → a 2×2 working grid: tour map (top-left), check-in ledger
// (top-right, opens a detail Drawer), district visit sequence (bottom-left),
// and day-wise field expenses with proofs (bottom-right). Staff status cards
// and the shared DraftInbox stay below in collapsible sections.
import { useMemo, useState } from "react";
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import DraftInbox from "@/components/field-reporting/DraftInbox";
import DraftDialog from "@/components/field-reporting/DraftDialog";
import { fetchFieldDevices, fetchFieldLocations, fetchFieldRegions, fetchFieldVisitSessions } from "@/field-logger/api";
import type { FieldStaffLocation, FieldVisitSession } from "@/field-logger/types";
import StaffActivityCard from "@/components/field-logger/StaffActivityCard";
import VisitSessionsCard from "@/components/field-logger/VisitSessionsCard";
import CheckInDrawer from "@/components/field-logger/CheckInDrawer";
import DistrictSequence from "@/components/field-logger/DistrictSequence";
import FieldExpenseDays from "@/components/field-logger/FieldExpenseDays";
import RouteMap from "@/components/field-logger/RouteMap";

export default function FieldStaffPanel() {
  const regions = useSharedLiveQuery("field:regions", fetchFieldRegions, { events: ["telecalling", "human-resources"], pollMs: 60000, staleMs: 300_000 });
  const [tab, setTab] = useState("");
  const currentRegion = regions.data?.regions.find((r) => r.code === (tab || regions.data?.regions.find((r) => r.active)?.code || regions.data?.regions[0]?.code || ""));
  const current = currentRegion?.code || "";
  const routeDistricts = currentRegion?.districts ?? [];

  const devices = useSharedLiveQuery("field:devices", fetchFieldDevices, { events: ["human-resources", "telecalling"], pollMs: 60000, staleMs: 30_000 });
  const locations = useSharedLiveQuery("field:locations", fetchFieldLocations, { events: ["human-resources", "telecalling"], pollMs: 30000, staleMs: 30_000 });
  const visitSessions = useSharedLiveQuery("field:visit-sessions", fetchFieldVisitSessions, { events: ["human-resources", "telecalling"], pollMs: 30000, staleMs: 30_000 });

  const [selectedSession, setSelectedSession] = useState<FieldVisitSession | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ lat: number; lon: number; zoom?: number } | null>(null);

  const deviceByMember = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of devices.data?.devices ?? []) {
      if (!map.has(d.memberId)) map.set(d.memberId, d.label || d.platform || "Phone");
    }
    return map;
  }, [devices.data]);
  const locationByMember = useMemo(() => {
    const map = new Map<string, FieldStaffLocation>();
    for (const loc of locations.data?.locations ?? []) map.set(loc.memberId, loc);
    return map;
  }, [locations.data]);

  const staff = useMemo(() => {
    const region = regions.data?.regions.find((r) => r.code === current);
    return (region?.staff.members ?? []).filter((m) => m.type === "field_staff");
  }, [regions.data, current]);

  const staffLocations = useMemo(() => {
    const ids = new Set(staff.map((m) => m.id));
    return (locations.data?.locations ?? []).filter((l) =>
      (l.region === current || !l.region) && ids.has(l.memberId) && typeof l.lat === "number" && typeof l.lon === "number");
  }, [locations.data, staff, current]);

  if (regions.loading && !regions.data) {
    return <p className="py-8 text-center text-xs text-zinc-500">Loading field staff…</p>;
  }
  if (!regions.data || regions.data.regions.length === 0) {
    return <p className="py-8 text-center text-xs text-zinc-500">No sales regions configured yet.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800">
        {regions.data.regions.map((r) => (
          <button
            key={r.code}
            onClick={() => { setTab(r.code); setSelectedSession(null); setFocusPoint(null); }}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-xs font-bold transition ${
              current === r.code
                ? "border-indigo-500 text-indigo-600 dark:text-indigo-400"
                : "border-transparent text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
            }`}
          >
            {r.code} · {r.name}{r.active ? "" : " · off"}
          </button>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
              {current} tour map
            </h3>
            <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold text-zinc-600 dark:text-zinc-300">
              {staffLocations.length} live pin{staffLocations.length === 1 ? "" : "s"}
            </span>
          </div>
          <RouteMap region={current} districts={routeDistricts} staffLocations={staffLocations} focus={focusPoint} />
        </section>

        <VisitSessionsCard
          sessions={visitSessions.data?.sessions ?? []}
          region={current}
          selectedId={selectedSession?.id ?? null}
          onSelect={setSelectedSession}
        />

        <DistrictSequence region={current} districts={routeDistricts} staffLocations={staffLocations} />

        <FieldExpenseDays region={current} title={`${current} daily field expenses`} defaultStatus="all" />
      </div>

      <details className="rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <summary className="cursor-pointer px-3 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
          Field staff status · {staff.length}
        </summary>
        <div className="border-t border-zinc-200 p-3 dark:border-zinc-800">
          {staff.length === 0 ? (
            <p className="py-4 text-center text-xs text-zinc-500">
              No field staff seated in {current}. Seat them on the Sales team chart in the Controller first.
            </p>
          ) : (
            <ul className="space-y-2">
              {staff.map((m) => (
                <StaffActivityCard
                  key={m.id}
                  staffId={m.id}
                  name={m.name}
                  location={locationByMember.get(m.id) ?? null}
                  pairedLabel={deviceByMember.get(m.id) ?? null}
                />
              ))}
            </ul>
          )}
        </div>
      </details>

      <details className="rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <summary className="cursor-pointer px-3 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
          All {current} field reports
        </summary>
        <div className="border-t border-zinc-200 p-3 dark:border-zinc-800">
          <DraftInbox title={`All ${current} field reports`} region={current} />
        </div>
      </details>

      {selectedSession && (
        <CheckInDrawer
          session={selectedSession}
          onClose={() => setSelectedSession(null)}
          onLocate={(lat, lon) => setFocusPoint({ lat, lon, zoom: 14 })}
          onOpenReport={(id) => { setSelectedSession(null); setDraftId(id); }}
        />
      )}
      {draftId && (
        <DraftDialog
          draftId={draftId}
          onClose={() => setDraftId(null)}
          onChanged={() => { visitSessions.refresh(); }}
        />
      )}
    </div>
  );
}
