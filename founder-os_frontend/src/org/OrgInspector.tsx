"use client";

// OrgInspector — the right rail for the selected chart position.
//
// Click a node to pin its people here: every active employee and their login
// state (relative last login). Position mapping lives in Users & Permissions
// (one chart position per role) — the inspector shows each login's
// role-derived positions so the chart reads cleanly. Edit opens the person
// drawer (position, sales fields, active only — never access).
import { orgEmployeeName, type OrgChartPosition, type OrgNameMode, type OrgPerson } from "@/org/api";
import { positionFromChart, responsibilityLine } from "@/hr/organization";
import { relActive } from "@/lib/format";
import { rosterTypeFor } from "@/org/access";

const WING_CHIP: Record<string, string> = {
  Sales: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-300",
  Marketing: "bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-300",
  Operations: "bg-amber-500/10 text-amber-600 dark:text-amber-300",
};

function SalesLine({ p }: { p: OrgPerson }) {
  const r = p.roster;
  const salesSeat = rosterTypeFor(String(p.employee.designation ?? ""), p.loginPosition);
  if (!r) {
    if (!p.employee.active || !salesSeat) return null;
    return (
      <div className="mt-1 flex flex-wrap gap-1">
        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">Unassigned — no seat/regions</span>
      </div>
    );
  }
  const bits: string[] = [];
  if (r.type) bits.push(r.type === "field_staff" ? "Field Staff" : r.type === "team_lead" ? "Team Lead" : "Telecaller");
  if (r.regions?.length) bits.push(r.regions.join(" + "));
  else if (r.region) bits.push(r.region);
  const unassigned = !(r.regions?.length || r.region);
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {bits.map((b) => (
        <span key={b} className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-300">{b}</span>
      ))}
      {unassigned && (
        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">Unassigned — pick regions</span>
      )}
      {r.whatsapp && (
        <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">WA {r.whatsapp}</span>
      )}
      {r.phone && (
        <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold text-zinc-500" title="Office phone">
          ☎ {r.phone}
        </span>
      )}
    </div>
  );
}

export default function OrgInspector({ position, positions, people, canManage, nameMode = "display", onEdit, onEditPosition, onDeletePosition, onClose }: {
  position: OrgChartPosition;
  positions: OrgChartPosition[];
  people: OrgPerson[];
  canManage: boolean;
  nameMode?: OrgNameMode;
  onEdit: (p: OrgPerson) => void;
  onEditPosition: (p: OrgChartPosition) => void;
  onDeletePosition: (p: OrgChartPosition) => void;
  onClose: () => void;
}) {
  const title = position.title;
  const pos = positionFromChart(position, positions);
  const wing = position.isTop ? null : position.wing;
  const active = people.filter((p) => p.employee.active);
  const inactive = people.filter((p) => !p.employee.active);
  const logins = active.filter((p) => p.login).length;
  return (
    <aside className="w-full shrink-0 space-y-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 lg:w-[340px]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
            {title}
            {wing && (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${WING_CHIP[wing]}`}>
                {wing}
              </span>
            )}
          </h3>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            {position.isTop ? "Top of the chart" : responsibilityLine(pos)}
            {pos.department ? ` · ${pos.department}` : ""}
          </p>
          {canManage && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <button onClick={() => onEditPosition(position)} className="rounded-lg bg-zinc-100 px-2 py-1 text-[10px] font-bold text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300">Edit position</button>
              {!position.isTop && <button onClick={() => onDeletePosition(position)} className="rounded-lg px-2 py-1 text-[10px] font-bold text-rose-500 hover:bg-rose-500/10">Delete</button>}
            </div>
          )}
        </div>
        <button onClick={onClose} className="rounded-lg px-2 py-1 text-xs font-bold text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800" title="Unpin">✕</button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-zinc-50 px-2.5 py-2 dark:bg-zinc-900">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">Active seats</div>
          <div className="text-base font-extrabold">{active.length}</div>
        </div>
        <div className="rounded-lg bg-zinc-50 px-2.5 py-2 dark:bg-zinc-900">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">Have logins</div>
          <div className="text-base font-extrabold">{logins}</div>
        </div>
      </div>

      {active.length === 0 && (
        <p className="rounded-lg border border-dashed border-zinc-300 px-3 py-2 text-[11px] text-zinc-500 dark:border-zinc-700">
          Vacant — add the person in the HR Employees tab, then set their position here.
        </p>
      )}

      <div className="space-y-2">
        {active.map((p) => (
          <div key={p.employee.id} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-[13px] font-bold text-zinc-900 dark:text-zinc-100">{orgEmployeeName(p.employee, nameMode)}</div>
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                  <span className={`h-1.5 w-1.5 rounded-full ${p.login ? "bg-emerald-500" : "bg-amber-400"}`} />
                  {p.login ? relActive(p.login.lastLoginAt) : "No login linked"}
                </div>
              </div>
              {p.canManage && (
                <button
                  onClick={() => onEdit(p)}
                  className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500"
                >
                  Edit
                </button>
              )}
            </div>
            {p.login && (p.login.positions?.length || p.login.roles.length) ? (
              <div className="mt-1.5 space-y-1">
                {(p.login.positions?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {p.login.positions!.map((pos) => (
                      <span key={pos} className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-300">⌖ {pos}</span>
                    ))}
                  </div>
                )}
                {p.login.roles.length > 0 && (
                  <div className="text-[10px] text-zinc-500">via {p.login.roles.join(", ")}</div>
                )}
              </div>
            ) : null}
            <SalesLine p={p} />
          </div>
        ))}
      </div>

      {inactive.length > 0 && (
        <details className="text-[11px] text-zinc-500">
          <summary className="cursor-pointer font-bold">Inactive ({inactive.length})</summary>
          <div className="mt-1 space-y-1">
            {inactive.map((p) => (
              <div key={p.employee.id} className="flex items-center justify-between gap-2 rounded-lg bg-zinc-50 px-2 py-1 dark:bg-zinc-900">
                <span className="truncate">{orgEmployeeName(p.employee, nameMode)}</span>
                {p.canManage && <button onClick={() => onEdit(p)} className="font-bold text-indigo-500 hover:underline">Edit</button>}
              </div>
            ))}
          </div>
        </details>
      )}
    </aside>
  );
}
