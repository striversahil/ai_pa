"use client";

// FieldStaffPanel — the Field Staff tab after the Field Logger rebuild.
//
// Region tabs (R1–R4 from the catalog, never hardcoded) → the region's tour
// map → one activity card per field staffer (current district/area + paired status +
// contribution counts, DraftInbox + expense queue on expand). The legacy
// visit/mill/follow-up book (old FieldVisit tables, FieldExpenseCalendar) is
// retired: visits file from the phone into FieldReportDraft and review in the
// shared DraftInbox; expenses review in the Controller's ExpenseReview.
import { useMemo, useState } from "react";
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import DraftInbox from "@/components/field-reporting/DraftInbox";
import { fetchFieldDevices, fetchFieldLocations, fetchFieldRegions, fetchFieldVisitSessions } from "@/field-logger/api";
import type { FieldStaffLocation } from "@/field-logger/types";
import StaffActivityCard from "@/components/field-logger/StaffActivityCard";
import VisitSessionsCard from "@/components/field-logger/VisitSessionsCard";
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
            onClick={() => setTab(r.code)}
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

      {routeDistricts.length > 0 && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
          <h2 className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
            {current} tour · {routeDistricts.length} stops
          </h2>
          <RouteMap region={current} districts={routeDistricts} staffLocations={staffLocations} />
        </section>
      )}

      <VisitSessionsCard sessions={visitSessions.data?.sessions ?? []} region={current} />

      {staff.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-zinc-300 py-8 text-center text-xs text-zinc-500 dark:border-zinc-700">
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

      <DraftInbox title={`All ${current} field reports`} />
    </div>
  );
}
