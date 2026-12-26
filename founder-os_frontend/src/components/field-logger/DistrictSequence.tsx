"use client";

// DistrictSequence — the region's ordered district visit sequence as a
// readable timeline. Stops follow the region's saved visiting order; the
// current district and next stop are highlighted from the live staff pins.
import { useMemo } from "react";
import type { FieldStaffLocation } from "@/field-logger/types";
import { buildRouteStops, normDistrict } from "./route-stops";

export default function DistrictSequence({ region, districts, staffLocations = [] }: {
  region: string; districts: string[]; staffLocations?: FieldStaffLocation[];
}) {
  const { stops, missing } = useMemo(() => buildRouteStops(region, districts), [districts, region]);

  const currentNames = useMemo(() => {
    const set = new Set<string>();
    for (const loc of staffLocations) {
      if (loc.district) set.add(normDistrict(loc.district));
      if (loc.city) set.add(normDistrict(loc.city));
    }
    return set;
  }, [staffLocations]);

  const currentIndex = useMemo(
    () => stops.findIndex((s) => currentNames.has(normDistrict(s.district))),
    [stops, currentNames],
  );
  const nextIndex = currentIndex >= 0
    ? (currentIndex + 1 < stops.length ? currentIndex + 1 : -1)
    : (stops.length > 1 ? 1 : -1);

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
        <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
          {region} district visit sequence
        </h3>
        <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold text-zinc-600 dark:text-zinc-300">
          {stops.length} stops
        </span>
      </div>
      {stops.length === 0 ? (
        <p className="p-4 text-center text-xs text-zinc-500">No district stops mapped for {region} yet.</p>
      ) : (
        <ol className="max-h-[22rem] divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">
          {stops.map((s, i) => {
            const isCurrent = currentNames.has(normDistrict(s.district));
            const isNext = i === nextIndex && !isCurrent;
            const tone = isCurrent
              ? "bg-emerald-500 text-white"
              : i === 0
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : i === stops.length - 1
                  ? "bg-rose-500/10 text-rose-700 dark:text-rose-400"
                  : "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300";
            return (
              <li key={`${s.district}-${s.n}`} className={`flex items-center gap-3 px-3 py-2 ${isCurrent ? "bg-emerald-500/5" : ""}`}>
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ${tone}`}>
                  {s.n}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">{s.district}</p>
                  {s.repeat.length > 1 && (
                    <p className="text-[10px] text-zinc-500">Also stop {s.repeat.slice(1).join(", ")}</p>
                  )}
                </div>
                {isCurrent && (
                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    You are here
                  </span>
                )}
                {isNext && (
                  <span className="shrink-0 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                    Next
                  </span>
                )}
                {i === 0 && !isCurrent && !isNext && (
                  <span className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    Start
                  </span>
                )}
                {i === stops.length - 1 && !isCurrent && !isNext && (
                  <span className="shrink-0 rounded-full bg-rose-500/10 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-rose-700 dark:text-rose-400">
                    End
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {missing.length > 0 && (
        <p className="border-t border-zinc-100 px-3 py-2 text-[10px] text-zinc-500 dark:border-zinc-800">
          Off the geo index: {missing.join(", ")}
        </p>
      )}
    </section>
  );
}
