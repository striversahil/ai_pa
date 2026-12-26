"use client";

// VisitSessionsCard — compact check-in / check-out ledger for the selected
// region. Clicking a row opens the full check-in drawer.
import { ChevronRight, Clock, MapPin } from "lucide-react";
import type { FieldVisitSession } from "@/field-logger/types";
import { fmtIstDateTime } from "@/lib/format";

export default function VisitSessionsCard({ sessions, region, selectedId, onSelect }: {
  sessions: FieldVisitSession[];
  region: string;
  selectedId?: string | null;
  onSelect?: (session: FieldVisitSession) => void;
}) {
  const rows = sessions.filter((s) => s.status !== "cancelled" && (s.memberRegion || s.region) === region).slice(0, 30);
  const active = rows.filter((s) => s.status === "active").length;
  return (
    <section className="flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
        <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
          {region} client check-ins
        </h3>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold">
          {active > 0 && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-400">{active} active</span>}
          <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-zinc-500">{rows.length} recent</span>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="p-4 text-center text-xs text-zinc-500">No client check-ins recorded in {region} yet.</p>
      ) : (
        <ul className="max-h-[22rem] divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">
          {rows.map((s) => {
            const selected = selectedId === s.id;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onSelect?.(s)}
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left transition ${
                    selected ? "bg-indigo-500/5" : "hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                  } ${onSelect ? "cursor-pointer" : ""}`}
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${s.status === "active" ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-700"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <strong className="truncate text-xs text-zinc-800 dark:text-zinc-100">{s.clientName}</strong>
                      <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${
                        s.status === "active"
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                          : "bg-zinc-500/10 text-zinc-500"
                      }`}>
                        {s.status === "active" ? "Checked in" : "Checked out"}
                      </span>
                      {s.visitId && (
                        <span className="rounded-full bg-indigo-500/10 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 dark:text-indigo-300">Visit filed</span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-zinc-500">
                      {[s.memberName || s.memberId, s.memberCity || s.city, fmtIstDateTime(s.checkinAt)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-[10px] text-zinc-500">
                    <Clock size={10} />
                    <MapPin size={10} />
                    <ChevronRight size={14} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
