"use client";

// VisitSessionsCard — check-in / check-out ledger for the selected region.
// Active visits show "Checked in"; completed ones show both times and points.
import { Clock, MapPin } from "lucide-react";
import type { FieldVisitSession } from "@/field-logger/types";

function fmt(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function point(lat: number | null | undefined, lon: number | null | undefined): string {
  if (typeof lat !== "number" || typeof lon !== "number") return "No GPS";
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

export default function VisitSessionsCard({ sessions, region }: { sessions: FieldVisitSession[]; region: string }) {
  const rows = sessions.filter((s) => s.status !== "cancelled" && (s.memberRegion || s.region) === region).slice(0, 15);
  const active = rows.filter((s) => s.status === "active").length;
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
          {region} client check-ins
        </h2>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold">
          {active > 0 && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-400">{active} active</span>}
          <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-zinc-500">{rows.length} recent</span>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="py-4 text-center text-xs text-zinc-500">No client check-ins recorded in {region} yet.</p>
      ) : (
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {rows.map((s) => (
            <li key={s.id} className="flex flex-col gap-1 py-2 text-[11px] sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <strong className="truncate text-zinc-800 dark:text-zinc-100">{s.clientName}</strong>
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
                </div>
                <div className="mt-0.5 text-[10px] text-zinc-500">
                  {s.memberName || s.memberId} · {s.memberCity || s.city}
                </div>
              </div>
              <div className="text-[10px] leading-4 text-zinc-500 sm:text-right">
                <div className="flex items-center gap-1 sm:justify-end"><Clock size={10} /> In {fmt(s.checkinAt)}</div>
                <div>{s.status === "completed" ? `Out ${fmt(s.checkoutAt)}` : "Not checked out yet"}</div>
                <div className="flex flex-wrap items-center gap-1 sm:justify-end">
                  <MapPin size={10} />
                  <a
                    className="underline decoration-dotted hover:text-indigo-600"
                    href={`https://www.google.com/maps/search/?api=1&query=${s.checkinLat},${s.checkinLon}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {point(s.checkinLat, s.checkinLon)}
                  </a>
                  {s.status === "completed" && s.checkoutLat !== null && s.checkoutLon !== null && (
                    <a
                      className="underline decoration-dotted hover:text-indigo-600"
                      href={`https://www.google.com/maps/search/?api=1&query=${s.checkoutLat},${s.checkoutLon}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      → {point(s.checkoutLat, s.checkoutLon)}
                    </a>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
