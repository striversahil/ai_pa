"use client";

// Employee master — a dense table (the standard for HR lists) with the
// active/inactive filter row and the same edit / activate / documents actions.
// Salary is hidden while payroll is inactive; clicking a person opens their
// performance + delegation view.
import React, { useMemo, useState } from "react";
import ConfirmDialog from "../ui/ConfirmDialog";
import { DataTable } from "../ui/DataTable";
import type { DataColumn } from "../ui/DataTable";
import EmployeeFormModal from "./EmployeeFormModal";
import DeactivateEmployeeDialog from "./DeactivateEmployeeDialog";
import EmployeeDocumentsModal from "./EmployeeDocumentsModal";
import EmployeePerformanceModal from "./EmployeePerformanceModal";
import { useLiveDashboard } from "@/hooks/useLiveData";
import type { HrEmployee } from "@/hr/types";
import { jsonRequest, listMembers, readError } from "@/hr/api";
import { initials, shortDate } from "@/hr/format";
import { employeeLegalName } from "@/hr/display";

function Avatar({ employee }: { employee: HrEmployee }) {
  if (employee.photoUrl) {
    return <img src={employee.photoUrl} alt="" className="h-8 w-8 shrink-0 rounded-lg border border-zinc-200 object-cover dark:border-zinc-700" loading="lazy" decoding="async" />;
  }
  return (
    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-extrabold ${employee.active ? "bg-indigo-500/10 text-indigo-500" : "bg-zinc-200 text-zinc-500 dark:bg-zinc-800"}`}>
      {initials(employeeLegalName(employee))}
    </div>
  );
}

export default function EmployeesTab() {
  const dash = useLiveDashboard<{ members: HrEmployee[] }>(async () => {
    return { members: await listMembers() };
  }, { events: ["human-resources"], pollMs: 60000 });
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"active" | "inactive" | "all">("active");
  const [form, setForm] = useState<{ open: boolean; employee: HrEmployee | null }>({ open: false, employee: null });
  const [docsFor, setDocsFor] = useState<HrEmployee | null>(null);
  const [perfFor, setPerfFor] = useState<HrEmployee | null>(null);
  const [deleting, setDeleting] = useState<HrEmployee | null>(null);
  const [deactivating, setDeactivating] = useState<HrEmployee | null>(null);
  const [busy, setBusy] = useState(false);
  const [deactivateBusy, setDeactivateBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const employees = dash.data?.members ?? [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return employees.filter((e) => {
      if (view === "active" && !e.active) return false;
      if (view === "inactive" && e.active) return false;
      if (!q) return true;
      return [e.name, e.displayName, e.characterName, e.employeeCode, e.designation, e.department, e.phone, e.email, e.personalPhone, e.emergencyContactName, e.emergencyContactPhone]
        .some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [employees, query, view]);

  const setEmployeeActive = async (employee: HrEmployee, active: boolean) => {
    setErr(null);
    try {
      const res = await jsonRequest(`/api/human-resources/members/${employee.id}`, "PATCH", { active });
      if (!res.ok) throw new Error(await readError(res));
      dash.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : "Update failed"); throw e; }
  };

  const toggle = (employee: HrEmployee) => {
    if (employee.active) { setDeactivating(employee); return; }
    void setEmployeeActive(employee, true).catch(() => {});
  };

  const confirmDeactivate = async () => {
    if (!deactivating) return;
    setDeactivateBusy(true);
    try {
      await setEmployeeActive(deactivating, false);
      setDeactivating(null);
    } catch { /* err already surfaced */ }
    finally { setDeactivateBusy(false); }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true); setErr(null);
    try {
      const res = await jsonRequest(`/api/human-resources/members/${deleting.id}`, "DELETE");
      if (!res.ok) throw new Error(await readError(res));
      setDeleting(null);
      dash.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : "Remove failed"); }
    finally { setBusy(false); }
  };

  const activeCount = employees.filter((e) => e.active).length;
  const inactiveCount = employees.filter((e) => !e.active).length;

  const columns: DataColumn<HrEmployee>[] = [
    {
      key: "name", label: "Employee", sortValue: (r) => employeeLegalName(r),
      render: (r) => (
        <button type="button" onClick={() => setPerfFor(r)} className="flex items-center gap-2 text-left" title="Open performance and delegation view">
          <Avatar employee={r} />
          <div className="min-w-0">
            <div className="truncate font-semibold text-[var(--text-primary)] hover:underline">{employeeLegalName(r)}</div>
            <div className="text-[10px] text-zinc-500">{r.employeeCode || "No code"}</div>
          </div>
        </button>
      ),
    },
    {
      key: "role", label: "Designation", sortValue: (r) => r.designation ?? "",
      render: (r) => (
        <div>
          <div className="text-zinc-700 dark:text-zinc-200">{r.designation || "—"}</div>
          <div className="text-[10px] text-zinc-500">{r.department || "No department"}</div>
        </div>
      ),
    },
    { key: "phone", label: "Phone", sortValue: (r) => r.phone ?? "", render: (r) => <span className="text-zinc-500">{r.phone || "—"}</span> },
    { key: "email", label: "Email", sortValue: (r) => r.email ?? "", render: (r) => <span className="max-w-[200px] truncate text-zinc-500">{r.email || "—"}</span> },
    { key: "joined", label: "Joined", sortValue: (r) => r.joiningDate ?? "", render: (r) => <span className="text-zinc-500">{r.joiningDate ? shortDate(r.joiningDate) : "—"}</span> },
    {
      key: "status", label: "Status", sortValue: (r) => (r.active ? 0 : 1),
      render: (r) => <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.active ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-zinc-500/10 text-zinc-500"}`}>{r.active ? "Active" : "Inactive"}</span>,
    },
    {
      key: "actions", label: "", align: "right",
      render: (r) => (
        <div className="flex justify-end gap-1">
          <button onClick={() => setPerfFor(r)} className="rounded-md px-2 py-1 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-500/10 dark:text-indigo-400">Performance</button>
          <button onClick={() => setDocsFor(r)} className="rounded-md px-2 py-1 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-500/10 dark:text-indigo-400">Docs</button>
          <button onClick={() => setForm({ open: true, employee: r })} className="rounded-md px-2 py-1 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">Edit</button>
          <button onClick={() => toggle(r)} className={`rounded-md px-2 py-1 text-[10px] font-semibold ${r.active ? "text-amber-600 hover:bg-amber-500/10 dark:text-amber-400" : "text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"}`}>{r.active ? "Deactivate" : "Activate"}</button>
          <button onClick={() => setDeleting(r)} className="rounded-md px-2 py-1 text-[10px] font-semibold text-rose-500 hover:bg-rose-500/10">Remove</button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950"><div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">Active</div><div className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400">{activeCount}</div></div>
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950"><div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">Inactive</div><div className="text-lg font-extrabold text-zinc-500">{inactiveCount}</div></div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, code, department…" className="w-56 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950" />
          {(["active", "inactive", "all"] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={`rounded-full border px-3 py-1.5 text-xs font-bold ${view === v ? "border-transparent bg-indigo-600 text-white" : "border-zinc-300 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"}`}>{v === "active" ? `Active (${activeCount})` : v === "inactive" ? `Inactive (${inactiveCount})` : `All (${employees.length})`}</button>
          ))}
        </div>
        <button onClick={() => setForm({ open: true, employee: null })} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500">Add employee</button>
      </div>

      <p className="text-[11px] text-zinc-500">
        Click a person to see their performance and who delegated what to whom. Login → sales-roster mapping lives in the <b>Organization</b> tab.
      </p>

      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">{err}</div>}
      {dash.loading && !dash.data && <div className="py-12 text-center text-sm text-zinc-500 animate-pulse">Loading employees…</div>}
      {Boolean(dash.error) && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">Failed to load: {String(dash.error)}</div>}

      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        storeKey="hr.employees.columns"
        minWidth={950}
        pageSize={50}
        empty={employees.length === 0 ? "No employees yet. Add the first active employee." : "No employees match this filter."}
      />

      {form.open && <EmployeeFormModal employee={form.employee} onClose={() => setForm({ open: false, employee: null })} onSaved={() => dash.refresh()} />}
      {docsFor && <EmployeeDocumentsModal employee={docsFor} onClose={() => setDocsFor(null)} />}
      {perfFor && <EmployeePerformanceModal employeeId={perfFor.id} initialName={employeeLegalName(perfFor)} nameMode="legal" onClose={() => setPerfFor(null)} />}

      <DeactivateEmployeeDialog
        employeeName={deactivating ? employeeLegalName(deactivating) : null}
        busy={deactivateBusy}
        onCancel={() => setDeactivating(null)}
        onConfirm={() => { void confirmDeactivate(); }}
      />

      <ConfirmDialog
        open={!!deleting}
        title="Remove employee?"
        message={<>Remove <b>{deleting ? employeeLegalName(deleting) : ""}</b> permanently? Tasks and attendance history stay in the database but the employee disappears from the master.</>}
        confirmLabel="Remove"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
