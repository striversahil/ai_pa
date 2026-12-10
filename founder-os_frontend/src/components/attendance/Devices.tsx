"use client";

// components/attendance/Devices.tsx — HR hands a phone its pairing code.
//
// Same idea as the dialer, minus a second app: HR issues the code here against
// the employee, and the employee opens this SAME dashboard URL on their phone,
// taps "Check in / check out on this phone", and types the code there (numbers
// only). The phone then opens straight into the punch screen — same URL, device
// mode — until HR unpairs it (or the employee does).
import { useMemo, useState } from "react";
import { Badge, Button, Card, CardHeader, ConfirmDialog } from "@/components/ui";
import { fmtIstTime, relAgo } from "@/lib/format";
import { useAttendanceScanner } from "@/attendance/useAttendanceScanner";
import type { AttendanceDeviceRow, NewPairingCode } from "@/attendance/types";

export interface EmployeeOption { id: string; name: string; employeeCode?: string | null; designation?: string | null }

export function Devices({ employees }: { employees: EmployeeOption[] }) {
  const scanner = useAttendanceScanner();
  const [memberId, setMemberId] = useState("");
  const [issued, setIssued] = useState<NewPairingCode | null>(null);
  const [revoking, setRevoking] = useState<AttendanceDeviceRow | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);

  const label = useMemo(() => {
    const byId = new Map(employees.map((e) => [e.id, e]));
    return (id: string) => byId.get(id)?.name ?? "Employee";
  }, [employees]);

  const issue = async () => {
    if (!memberId) return;
    setCodeBusy(true);
    try {
      const out = await scanner.createCode(memberId);
      setIssued(out);
    } catch { /* scanner.error shows the reason */ }
    finally { setCodeBusy(false); }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Pair a phone"
          subtitle="Generate a 6-digit code here, then type it on the employee's phone (numbers only)."
        />
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[240px] flex-1 text-xs font-semibold text-zinc-500">
            Employee
            <select
              value={memberId}
              onChange={(e) => { setMemberId(e.target.value); setIssued(null); }}
              className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="">Select an employee…</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.name}{e.designation ? ` · ${e.designation}` : ""}</option>
              ))}
            </select>
          </label>
          <Button onClick={() => void issue()} disabled={!memberId || codeBusy}>{codeBusy ? "Generating…" : "Pairing code"}</Button>
        </div>
        {issued && (
          <div className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              Give this code to {issued.member?.name ?? label(issued.memberId)}
            </p>
            <p className="font-mono text-3xl font-bold tracking-[0.3em] text-zinc-900 dark:text-white">{issued.code}</p>
            <p className="mt-1 text-[11px] text-zinc-500">Digits only · works once · 10 minutes. Type it on the phone right now.</p>
          </div>
        )}
        {scanner.error && <p className="mt-2 text-xs font-semibold text-rose-600 dark:text-rose-400">{scanner.error}</p>}
      </Card>

      <Card>
        <CardHeader title="Paired phones" subtitle="Up to 2 per employee. Revoking cuts that phone off at once." />
        {scanner.devices.length === 0 ? (
          <p className="text-xs text-zinc-500">No phone is paired yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {scanner.devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <b className="text-zinc-900 dark:text-zinc-100">{d.member?.name ?? label(d.memberId)}</b>
                  <span className="block text-[11px] text-zinc-500">
                    {d.label || d.platform || "Phone"}
                    {d.lastSeenAt ? ` · last used ${relAgo(d.lastSeenAt)}` : " · never used"}
                  </span>
                </span>
                <Badge tone={d.online ? "success" : "neutral"}>{d.online ? "Active" : "Idle"}</Badge>
                <Button variant="danger" size="sm" onClick={() => setRevoking(d)}>Unpair</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {scanner.codes.length > 0 && (
        <Card>
          <CardHeader title="Codes waiting" subtitle="Issued but not yet used by a phone." />
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {scanner.codes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <b>{c.member?.name ?? label(c.memberId)}</b>
                  <span className="block text-[11px] text-zinc-500">expires {fmtIstTime(c.expiresAt)} IST</span>
                </span>
                <Button variant="ghost" size="sm" onClick={() => void scanner.cancelCode(c.id)}>Cancel</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <ConfirmDialog
        open={!!revoking}
        danger
        busy={scanner.busy}
        title="Unpair this phone?"
        confirmLabel="Unpair"
        onCancel={() => setRevoking(null)}
        onConfirm={() => { const d = revoking; setRevoking(null); if (d) void scanner.revokeDevice(d.id); }}
        message={`${revoking?.member?.name ?? "This employee"} will have to pair a phone again with a new code.`}
      />
    </div>
  );
}
