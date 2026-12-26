"use client";

// CheckInDrawer — full check-in / check-out detail in the shared right-side
// Drawer, with actions for the linked visit report and map pin.
import { useEffect, useState } from "react";
import { Button, Drawer } from "@/components/ui";
import { fetchFieldVisitSession } from "@/field-logger/api";
import type { FieldCheckInDetail, FieldVisitSession } from "@/field-logger/types";
import { fmtIstDateTime } from "@/lib/format";

const DRAFT_STATUS: Record<string, string> = {
  draft: "Pending review",
  needs_review: "Needs review",
  confirmed: "Confirmed",
  discarded: "Discarded",
};

function point(lat: number | null | undefined, lon: number | null | undefined): string {
  if (typeof lat !== "number" || typeof lon !== "number") return "No GPS";
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

function mapsHref(lat: number | null | undefined, lon: number | null | undefined): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
}

export default function CheckInDrawer({ session, onClose, onLocate, onOpenReport }: {
  session: FieldVisitSession;
  onClose: () => void;
  onLocate?: (lat: number, lon: number) => void;
  onOpenReport: (draftId: string) => void;
}) {
  const [detail, setDetail] = useState<FieldCheckInDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true); setError(null); setDetail(null);
    fetchFieldVisitSession(session.id).then(
      (out) => { if (alive) setDetail(out); },
      (e) => { if (alive) setError(e instanceof Error ? e.message : "Could not load check-in"); },
    ).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [session.id]);

  const row = detail?.session ?? session;
  const draft = detail?.draft ?? null;
  const hasInPin = Number.isFinite(row.checkinLat) && Number.isFinite(row.checkinLon);
  const hasOutPin = typeof row.checkoutLat === "number" && typeof row.checkoutLon === "number";
  const memberName = row.memberName || session.memberName || row.memberId;

  return (
    <Drawer
      title={row.clientName || "Client check-in"}
      subtitle={[memberName, row.memberCity || row.city, row.region].filter(Boolean).join(" · ")}
      onClose={onClose}
      width="max-w-xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
            row.status === "active"
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              : row.status === "cancelled"
                ? "bg-rose-500/10 text-rose-700 dark:text-rose-400"
                : "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300"
          }`}>
            {row.status === "active" ? "Checked in" : row.status === "completed" ? "Checked out" : "Cancelled"}
          </span>
          {row.clientType && (
            <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
              {row.clientType}
            </span>
          )}
          {row.visitId && (
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
              Visit report filed
            </span>
          )}
        </div>

        {error && (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-2.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-200 p-3 text-[11px] dark:border-zinc-800">
          <div>
            <span className="block text-[9px] font-extrabold uppercase tracking-wider text-zinc-500">Checked in</span>
            <strong className="mt-0.5 block text-xs text-zinc-800 dark:text-zinc-100">{fmtIstDateTime(row.checkinAt)}</strong>
            <span className="text-[10px] text-zinc-500">Received {fmtIstDateTime(row.checkinReceivedAt)}</span>
          </div>
          <div>
            <span className="block text-[9px] font-extrabold uppercase tracking-wider text-zinc-500">Checked out</span>
            <strong className="mt-0.5 block text-xs text-zinc-800 dark:text-zinc-100">
              {row.status === "completed" ? fmtIstDateTime(row.checkoutAt) : row.status === "active" ? "Not checked out yet" : "—"}
            </strong>
            {row.status === "completed" && (
              <span className="text-[10px] text-zinc-500">Received {fmtIstDateTime(row.checkoutReceivedAt)}</span>
            )}
          </div>
          <div>
            <span className="block text-[9px] font-extrabold uppercase tracking-wider text-zinc-500">Check-in point</span>
            {hasInPin ? (
              <a href={mapsHref(row.checkinLat, row.checkinLon)} target="_blank" rel="noreferrer"
                className="mt-0.5 block font-semibold text-indigo-600 underline decoration-dotted dark:text-indigo-400">
                {point(row.checkinLat, row.checkinLon)}
              </a>
            ) : <span className="text-zinc-500">No GPS</span>}
            {row.checkinAccuracy > 0 && <span className="text-[10px] text-zinc-500">±{Math.round(row.checkinAccuracy)} m accuracy</span>}
          </div>
          <div>
            <span className="block text-[9px] font-extrabold uppercase tracking-wider text-zinc-500">Check-out point</span>
            {hasOutPin ? (
              <a href={mapsHref(row.checkoutLat, row.checkoutLon)} target="_blank" rel="noreferrer"
                className="mt-0.5 block font-semibold text-indigo-600 underline decoration-dotted dark:text-indigo-400">
                {point(row.checkoutLat, row.checkoutLon)}
              </a>
            ) : <span className="text-zinc-500">{row.status === "active" ? "Pending" : "No GPS"}</span>}
            {typeof row.checkoutAccuracy === "number" && row.checkoutAccuracy > 0 && (
              <span className="text-[10px] text-zinc-500">±{Math.round(row.checkoutAccuracy)} m accuracy</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {hasInPin && onLocate && (
            <Button size="sm" variant="secondary" onClick={() => onLocate(row.checkinLat, row.checkinLon)}>
              Locate on map
            </Button>
          )}
          {hasInPin && (
            <a href={mapsHref(row.checkinLat, row.checkinLon)} target="_blank" rel="noreferrer"
              className="inline-flex items-center rounded-lg border border-zinc-300 px-2.5 py-1.5 text-[11px] font-bold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-900">
              Open in Google Maps
            </a>
          )}
        </div>

        <section className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">Linked visit report</h4>
          {loading ? (
            <p className="mt-2 text-[11px] text-zinc-500">Loading report…</p>
          ) : draft ? (
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold text-zinc-600 dark:text-zinc-300">
                  {DRAFT_STATUS[draft.status] ?? draft.status}
                </span>
                {draft.matchName && <span className="text-zinc-600 dark:text-zinc-300">Matched: <b>{draft.matchName}</b></span>}
                {draft.day && <span className="text-zinc-500">Visit {draft.day}</span>}
              </div>
              {draft.reviewReasons.length > 0 && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400">{draft.reviewReasons.join(" · ")}</p>
              )}
              <Button size="sm" onClick={() => onOpenReport(draft.id)}>Open visit report</Button>
            </div>
          ) : (
            <p className="mt-2 text-[11px] text-zinc-500">
              {row.visitId ? "The visit report could not be located." : "No visit report has been filed for this check-in yet."}
            </p>
          )}
        </section>
      </div>
    </Drawer>
  );
}
